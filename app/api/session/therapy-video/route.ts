// ============================================================
// POST /api/session/therapy-video — a video of one exercise of a therapy session (v0.69.0, lib/video/therapyVideo.ts)
// ============================================================
// Patients aren't signed in, so like the other session routes this runs with the service role and the session id is
// the key. Checked on every call: a therapy session (it has a patient, not a Record new capture), the clinic's
// "Film therapy sessions" on, and the patient's session video consent active.
//   { action: "start", sessionId, index, bytes, type } -> a signed upload link for
//     therapy-videos/<clinic>/<session>/<index>-<t>.<ext>; the browser uploads straight to Storage (no size limit
//     on the request).
//   { action: "done", sessionId, index, slug, title, path, bytes, meta } -> the session_videos row, with the
//     retention date from the clinic's setting. Also sweeps expired videos.
// ============================================================

import { NextResponse } from "next/server";
import { getServiceClient } from "@/lib/supabase/serviceClient";
import { cleanMeta, expiresAt, MAX_VIDEO_BYTES } from "@/lib/library/captureVideo";
import { resolveCoachSettings } from "@/lib/coach/coachSettings";
import { THERAPY_BUCKET, pathPrefix, therapyVideoPath } from "@/lib/video/therapyVideo";
import { sweepTherapyVideos, videoConsentActive } from "@/lib/server/sessionVideo";

export const dynamic = "force-dynamic";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(req: Request) {
  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return NextResponse.json({ error: "Invalid JSON" }, { status: 400 }); }
  const sessionId = typeof body.sessionId === "string" ? body.sessionId : "";
  if (!UUID.test(sessionId)) return NextResponse.json({ error: "Invalid session id" }, { status: 400 });
  const bytes = Number(body.bytes);
  if (!Number.isFinite(bytes) || bytes <= 0 || bytes > MAX_VIDEO_BYTES) return NextResponse.json({ error: "Video too large or empty" }, { status: 413 });
  const index = Number(body.index);
  if (!Number.isInteger(index) || index < 0 || index > 200) return NextResponse.json({ error: "Bad exercise index" }, { status: 400 });

  const db = getServiceClient();
  const { data: s } = await db.from("sessions").select("id, clinic_id, patient_id, capture_subject_id").eq("id", sessionId).maybeSingle();
  if (!s?.patient_id || !s.clinic_id || s.capture_subject_id) return NextResponse.json({ error: "Not a therapy session" }, { status: 403 });
  const { data: cs } = await db.from("coach_settings").select("settings").eq("clinic_id", s.clinic_id).maybeSingle();
  const lab = resolveCoachSettings((cs as { settings?: unknown } | null)?.settings);
  if (!lab.therapyVideo) return NextResponse.json({ error: "The clinic doesn't film sessions" }, { status: 403 });
  if (!(await videoConsentActive(db, s.patient_id))) return NextResponse.json({ error: "No session video consent" }, { status: 403 });

  if (body.action === "start") {
    const type = typeof body.type === "string" ? body.type : "";
    const ext = type.startsWith("video/mp4") ? "mp4" : type.startsWith("video/webm") ? "webm" : null;
    if (!ext) return NextResponse.json({ error: "Not a video" }, { status: 400 });
    const path = therapyVideoPath(s.clinic_id, sessionId, index, Date.now(), ext);
    const { data, error } = await db.storage.from(THERAPY_BUCKET).createSignedUploadUrl(path);
    if (error || !data) return NextResponse.json({ error: error?.message ?? "No upload link" }, { status: 500 });
    return NextResponse.json({ path: data.path, token: data.token });
  }

  if (body.action === "done") {
    const path = typeof body.path === "string" ? body.path : "";
    if (!path.startsWith(pathPrefix(s.clinic_id, sessionId)) || path.includes("..")) return NextResponse.json({ error: "Wrong video path" }, { status: 400 });
    const meta = cleanMeta(body.meta);
    if (!meta) return NextResponse.json({ error: "Missing video details" }, { status: 400 });
    const text = (v: unknown, n: number) => (typeof v === "string" ? v.slice(0, n) : null);
    const { error } = await db.from("session_videos").insert({
      clinic_id: s.clinic_id, session_id: sessionId, patient_id: s.patient_id, exercise_index: index,
      slug: text(body.slug, 80), title: text(body.title, 120), path, bytes: Math.round(bytes), meta,
      started_at: new Date(meta.segments[0].a).toISOString(), expires_at: expiresAt(lab.therapyVideoRetention, new Date()),
    });
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    const swept = await sweepTherapyVideos(db).catch(() => 0);
    return NextResponse.json({ ok: true, swept });
  }
  return NextResponse.json({ error: "Unknown action" }, { status: 400 });
}
