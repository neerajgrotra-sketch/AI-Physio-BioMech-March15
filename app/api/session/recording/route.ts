// ============================================================
// app/api/session/recording/route.ts
// ============================================================
// Saves one exercise's recording (lib/testing/recording.ts) for replay tests and the Movement Library
// (docs/ARCHITECTURE.md D4). Like app/api/session/progress, patients are not signed in, so this runs with the
// service role and the session id is the key: it only saves a recording for a session that exists, with that
// session's clinic.
//
// The file goes to Supabase Storage (bucket "recordings", <clinic_id>/<recording_id>.json.gz) and one row to
// public.session_recordings with its template and version, the patient's subject (made on first use), source
// "therapy" and its context (lib/library/recordingContext.ts). If Storage fails, the bytes go in the row's `data`
// as before, so nothing is lost. Whether a therapy recording enters the Library is decided by consent
// (public.library_recordings), not here.
// A capture session ("Record new", migration 20261204000000_capture_mode.sql) is saved as source "capture" with its
// subject and script, and only while that person's recordings consent is active.
//
// POST /api/session/recording?session=<uuid>&index=<n>&slug=<slug>&frames=<n>&app=<label>
//   body: the recording's JSON, gzipped (header x-recording-encoding: gzip | json)
// ============================================================

import { NextResponse } from "next/server";
import { gunzipSync } from "node:zlib";
import { randomUUID } from "node:crypto";
import { getServiceClient } from "@/lib/supabase/serviceClient";
import { contextOf, storagePathFor, RECORDINGS_BUCKET } from "@/lib/library/recordingContext";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_BYTES = 4_000_000; // under Vercel's 4.5 MB request limit

export async function POST(req: Request) {
  const q = new URL(req.url).searchParams;
  const sessionId = q.get("session") ?? "";
  const index = Number(q.get("index"));
  const slug = (q.get("slug") ?? "").slice(0, 80);
  const frames = Number(q.get("frames"));
  const app = (q.get("app") ?? "").slice(0, 80);
  const encoding = req.headers.get("x-recording-encoding") === "json" ? "json" : "gzip";
  if (!UUID.test(sessionId)) return NextResponse.json({ error: "Invalid session id" }, { status: 400 });
  if (!Number.isInteger(index) || index < 0 || index > 200 || !Number.isInteger(frames) || frames < 1 || !/^[a-z0-9_]+$/.test(slug)) {
    return NextResponse.json({ error: "Invalid recording" }, { status: 400 });
  }
  const body = Buffer.from(await req.arrayBuffer());
  if (!body.length || body.length > MAX_BYTES) return NextResponse.json({ error: "Recording too large or empty" }, { status: 413 });

  // The recording must be what it says it is; its context comes from inside it.
  let rec: Record<string, unknown>;
  try {
    rec = JSON.parse((encoding === "gzip" ? gunzipSync(body) : body).toString("utf8"));
  } catch {
    return NextResponse.json({ error: "Recording could not be read" }, { status: 400 });
  }
  const context = contextOf(rec, req.headers.get("user-agent"));

  const supabase = getServiceClient();
  const { data: session, error: sErr } = await supabase
    .from("sessions").select("id, clinic_id, patient_id, capture_subject_id, capture_script").eq("id", sessionId).maybeSingle();
  if (sErr) return NextResponse.json({ error: sErr.message }, { status: 500 });
  if (!session) return NextResponse.json({ error: "Session not found" }, { status: 404 });

  // The template and its version (the clinic's own wins over the system one with the same slug).
  const { data: tmpl } = await supabase.from("exercise_templates").select("id, clinic_id, version").eq("slug", slug);
  const template = (tmpl ?? []).find((t) => t.clinic_id === session.clinic_id) ?? (tmpl ?? [])[0] ?? null;

  let subjectId: string | null = null;
  const capture = !!session.capture_subject_id;
  if (capture) {
    // A capture is only kept with the person's consent to recordings, checked now (it may have been withdrawn since).
    const { data: c } = await supabase.from("subject_consent_now").select("active")
      .eq("subject_id", session.capture_subject_id).eq("kind", "recordings").maybeSingle();
    if (!c?.active) return NextResponse.json({ error: "No active consent to recordings for this person" }, { status: 403 });
    subjectId = session.capture_subject_id;
  } else if (session.patient_id) {
    const { data } = await supabase.rpc("ensure_patient_subject", { p_patient: session.patient_id });
    subjectId = (data as string | null) ?? null;
  }

  const id = randomUUID();
  let storagePath: string | null = null;
  let storageNote: string | null = null;
  if (session.clinic_id) {
    const path = storagePathFor(session.clinic_id, id, encoding);
    const { error: upErr } = await supabase.storage.from(RECORDINGS_BUCKET).upload(path, body, {
      contentType: encoding === "gzip" ? "application/gzip" : "application/json",
      upsert: false,
    });
    if (upErr) storageNote = upErr.message;
    else storagePath = path;
  }

  const { error } = await supabase.from("session_recordings").insert({
    id,
    session_id: sessionId,
    clinic_id: session.clinic_id,
    exercise_index: index,
    slug,
    app_version: app || null,
    frame_count: frames,
    byte_size: body.length,
    encoding,
    data: storagePath ? null : `\\x${body.toString("hex")}`,
    storage_path: storagePath,
    template_id: template?.id ?? null,
    template_version: template?.version ?? null,
    subject_id: subjectId,
    source: capture ? "capture" : "therapy",
    script: capture ? session.capture_script ?? null : null,
    context,
  });
  if (error) {
    if (storagePath) await supabase.storage.from(RECORDINGS_BUCKET).remove([storagePath]);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ ok: true, bytes: body.length, stored: storagePath ? "storage" : "row", ...(storageNote ? { storageNote } : {}) });
}
