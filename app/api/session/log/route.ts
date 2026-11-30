// ============================================================
// app/api/session/log/route.ts
// ============================================================
// Saves the session's debug log (v0.23.0). It was written from the browser
// with the anon client, which row level security only lets clinic staff do,
// so real patients' sessions left no log. Service role; the session id is the
// key and the patient and clinic come from the session row.
//
// POST { sessionId, flushReason, logEntries: [], framingEntries: [], exerciseCount }
// ============================================================

import { NextResponse } from "next/server";
import { getServiceClient } from "@/lib/supabase/serviceClient";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REASONS = new Set(["session_end", "pause", "error", "manual", "page_hidden", "periodic"]);
const MAX_CHARS = 4_000_000; // under Vercel's 4.5 MB request limit

export async function POST(req: Request) {
  const text = await req.text();
  if (text.length > MAX_CHARS) return NextResponse.json({ error: "Too large" }, { status: 413 });
  let body: any;
  try { body = JSON.parse(text); } catch { return NextResponse.json({ error: "Invalid JSON" }, { status: 400 }); }
  const { sessionId, flushReason } = body ?? {};
  if (typeof sessionId !== "string" || !UUID.test(sessionId)) return NextResponse.json({ error: "Invalid session id" }, { status: 400 });
  if (!REASONS.has(flushReason)) return NextResponse.json({ error: "Invalid reason" }, { status: 400 });
  const logEntries = Array.isArray(body.logEntries) ? body.logEntries.slice(0, 5000) : [];
  const framingEntries = Array.isArray(body.framingEntries) ? body.framingEntries.slice(0, 5000) : [];

  const supabase = getServiceClient();
  const { data: session, error: sErr } = await supabase.from("sessions").select("id, clinic_id, patient_id").eq("id", sessionId).maybeSingle();
  if (sErr) return NextResponse.json({ error: sErr.message }, { status: 500 });
  if (!session) return NextResponse.json({ error: "Session not found" }, { status: 404 });

  const { error } = await supabase.from("session_debug_logs").insert({
    session_id: session.id,
    patient_id: session.patient_id,
    clinic_id: session.clinic_id,
    flush_reason: flushReason,
    log_entries: logEntries,
    framing_entries: framingEntries,
    exercise_count: Number.isInteger(body.exerciseCount) ? body.exerciseCount : null,
    total_entries: logEntries.length,
  });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
