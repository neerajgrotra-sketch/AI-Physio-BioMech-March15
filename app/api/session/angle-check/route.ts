// ============================================================
// app/api/session/angle-check/route.ts: save a check against an instrument (v0.76.0)
// ============================================================
// The session screen's 📏 Check (components/session/AngleCheck.tsx) sends the app's readings at that moment and the
// physio's instrument reading. Service role; the session id is the key; only while the session's clinic has Coach
// Lab "Show the measured angles (for checking)" on (the screen offers it only then); at most RATE_LIMIT an hour per
// session. Checked by lib/review/angleChecks.ts `cleanCheck`; saved in angle_checks (migration
// 20261224000000_angle_checks.sql). Body points only, never a picture.
//
// POST { sessionId, check: { slug, takenAt, joint, instrument, instrumentDeg, note?, readings, counted, view, posture,
//        phase, points } }  ->  { id }
// ============================================================

import { NextResponse } from "next/server";
import { getServiceClient } from "@/lib/supabase/serviceClient";
import { underLimit } from "@/lib/server/callerGate";
import { cleanCheck } from "@/lib/review/angleChecks";
import { resolveCoachSettings } from "@/lib/coach/coachSettings";
import { versionLabel } from "@/lib/app/version";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RATE_LIMIT = 200;

export async function POST(req: Request) {
  let body: any;
  try { body = await req.json(); } catch { return NextResponse.json({ error: "Invalid JSON" }, { status: 400 }); }
  const sessionId = String(body?.sessionId ?? "");
  if (!UUID.test(sessionId)) return NextResponse.json({ error: "Invalid session" }, { status: 400 });
  const check = cleanCheck(body?.check, Date.now());
  if (!check) return NextResponse.json({ error: "Invalid check" }, { status: 400 });
  if (!underLimit("angle-check", `s:${sessionId}`, RATE_LIMIT)) return NextResponse.json({ error: "Too many checks" }, { status: 429 });

  const supabase = getServiceClient();
  const { data: session } = await supabase.from("sessions").select("id, clinic_id").eq("id", sessionId).maybeSingle();
  if (!session?.clinic_id) return NextResponse.json({ error: "Session not found" }, { status: 404 });
  const { data: cs } = await supabase.from("coach_settings").select("settings").eq("clinic_id", session.clinic_id).maybeSingle();
  if (!resolveCoachSettings((cs as { settings?: unknown } | null)?.settings ?? null).showAnglesLive) {
    return NextResponse.json({ error: "Angle checking is off for this clinic" }, { status: 403 });
  }
  // The clinic's own template wins over the system one with the same slug (as in app/api/session/results).
  const { data: tmpl } = await supabase.from("exercise_templates").select("id, clinic_id").eq("slug", check.slug);
  const template = (tmpl ?? []).find((t) => t.clinic_id === session.clinic_id) ?? (tmpl ?? [])[0] ?? null;

  const { data, error } = await supabase.from("angle_checks").insert({
    clinic_id: session.clinic_id, session_id: sessionId, template_id: template?.id ?? null, exercise_slug: check.slug,
    taken_at: new Date(check.takenAt).toISOString(), joint: check.joint, label: check.label, app_deg: check.appDeg,
    counted_deg: check.counted, readings: check.readings, instrument: check.instrument, instrument_deg: check.instrumentDeg,
    view: check.view, posture: check.posture, phase: check.phase, points: check.points, note: check.note, app_version: versionLabel(),
  }).select("id").single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ id: data.id });
}
