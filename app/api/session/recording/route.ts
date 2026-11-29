// ============================================================
// app/api/session/recording/route.ts
// ============================================================
// Saves one exercise's recording (lib/testing/recording.ts) for replay tests.
// Like app/api/session/progress, patients are not signed in, so this runs
// with the service role and the session id is the key: it only inserts a row
// for a session that exists, with that session's clinic.
//
// POST /api/session/recording?session=<uuid>&index=<n>&slug=<slug>&frames=<n>&app=<label>
//   body: the recording's JSON, gzipped (Content-Encoding-ish header
//   x-recording-encoding: gzip | json)
// ============================================================

import { NextResponse } from "next/server";
import { getServiceClient } from "@/lib/supabase/serviceClient";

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

  const supabase = getServiceClient();
  const { data: session, error: sErr } = await supabase.from("sessions").select("id, clinic_id").eq("id", sessionId).maybeSingle();
  if (sErr) return NextResponse.json({ error: sErr.message }, { status: 500 });
  if (!session) return NextResponse.json({ error: "Session not found" }, { status: 404 });

  const { error } = await supabase.from("session_recordings").insert({
    session_id: sessionId,
    clinic_id: session.clinic_id,
    exercise_index: index,
    slug,
    app_version: app || null,
    frame_count: frames,
    byte_size: body.length,
    encoding,
    data: `\\x${body.toString("hex")}`,
  });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true, bytes: body.length });
}
