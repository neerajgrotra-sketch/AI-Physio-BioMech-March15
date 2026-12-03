// ============================================================
// app/api/session/labels/route.ts
// ============================================================
// "Record new" (docs/ARCHITECTURE.md D4, step 0b PR 3): saves a capture's labels, the script's attempts as the operator
// checked them at the end (lib/library/captureScripts.ts labelRows), into public.recording_labels (source "script"), and
// moves the recording to the "labelled" stage. Like the recording, it runs with the service role and the session id is
// the key: only a capture session's newest recording of that exercise is labelled, and never once a physio has
// reviewed it. Saving again replaces the script labels (the operator corrected something).
//
// POST { sessionId, index, rows: LabelRow[] }
//   409 "not_yet" while the recording is still uploading: the page tries again.
// ============================================================

import { NextResponse } from "next/server";
import { getServiceClient } from "@/lib/supabase/serviceClient";
import { parseLabelRows } from "@/lib/library/captureScripts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(req: Request) {
  let body: any;
  try { body = await req.json(); } catch { return NextResponse.json({ error: "Invalid JSON" }, { status: 400 }); }
  const sessionId = String(body?.sessionId ?? "");
  const index = Number(body?.index);
  if (!UUID.test(sessionId) || !Number.isInteger(index) || index < 0 || index > 200) return NextResponse.json({ error: "Invalid session" }, { status: 400 });
  const rows = parseLabelRows(body?.rows);
  if (!rows) return NextResponse.json({ error: "Invalid labels" }, { status: 400 });

  const supabase = getServiceClient();
  const { data: session, error: sErr } = await supabase.from("sessions").select("id, capture_subject_id").eq("id", sessionId).maybeSingle();
  if (sErr) return NextResponse.json({ error: sErr.message }, { status: 500 });
  if (!session) return NextResponse.json({ error: "Session not found" }, { status: 404 });
  if (!session.capture_subject_id) return NextResponse.json({ error: "Not a capture session" }, { status: 400 });

  const { data: rec, error: rErr } = await supabase.from("session_recordings").select("id, clinic_id, stage")
    .eq("session_id", sessionId).eq("exercise_index", index).eq("source", "capture")
    .order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (rErr) return NextResponse.json({ error: rErr.message }, { status: 500 });
  if (!rec) return NextResponse.json({ error: "not_yet" }, { status: 409 });
  if (rec.stage !== "captured" && rec.stage !== "labelled") return NextResponse.json({ error: "Already reviewed by a physio" }, { status: 409 });

  const { error: dErr } = await supabase.from("recording_labels").delete().eq("recording_id", rec.id).eq("source", "script");
  if (dErr) return NextResponse.json({ error: dErr.message }, { status: 500 });
  const { error: iErr } = await supabase.from("recording_labels").insert(rows.map((r) => ({
    recording_id: rec.id, clinic_id: rec.clinic_id, source: "script", attempt: r.attempt, reached: r.reached, held: r.held,
    faults: r.faults, note: r.note, as_planned: r.as_planned,
  })));
  if (iErr) return NextResponse.json({ error: iErr.message }, { status: 500 });
  const { error: uErr } = await supabase.from("session_recordings").update({ stage: "labelled" }).eq("id", rec.id);
  if (uErr) return NextResponse.json({ error: uErr.message }, { status: 500 });
  return NextResponse.json({ ok: true, recording: rec.id, attempts: rows.length });
}
