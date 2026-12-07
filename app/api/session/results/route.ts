// ============================================================
// app/api/session/results/route.ts
// ============================================================
// Saves a finished (or ended early) session's results for patients who are
// not signed in (v0.23.0). Like app/api/session/progress, the session id in
// the link is the key and this runs with the service role; the patient and
// clinic come from the session row, never from the browser, and only known
// fields are written (lib/session/resultsPayload.ts). Each exercise's
// template is looked up from its slug, so a patient's history can follow an
// exercise across sessions.
//
// POST { sessionId, session: {...}, exercises: [{ slug, ... }] }  ->  { id, achieved: [goal titles] }
// ============================================================

import { NextResponse } from "next/server";
import { getServiceClient } from "@/lib/supabase/serviceClient";
import { cleanSession, cleanExercises } from "@/lib/session/resultsPayload";
import { autoAchieve } from "@/lib/server/goals";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(req: Request) {
  const text = await req.text();
  if (text.length > 3_000_000) return NextResponse.json({ error: "Too large" }, { status: 413 });
  let body: any;
  try { body = JSON.parse(text); } catch { return NextResponse.json({ error: "Invalid JSON" }, { status: 400 }); }
  const sessionId = body?.sessionId;
  if (typeof sessionId !== "string" || !UUID.test(sessionId)) return NextResponse.json({ error: "Invalid session id" }, { status: 400 });
  const result = cleanSession(body?.session);
  if (!result) return NextResponse.json({ error: "Invalid session result" }, { status: 400 });
  const exercises = cleanExercises(body?.exercises);

  const supabase = getServiceClient();
  const { data: session, error: sErr } = await supabase.from("sessions").select("id, clinic_id, patient_id").eq("id", sessionId).maybeSingle();
  if (sErr) return NextResponse.json({ error: sErr.message }, { status: 500 });
  if (!session) return NextResponse.json({ error: "Session not found" }, { status: 404 });

  const { data: row, error: rErr } = await supabase.from("session_results").insert({
    ...result,
    prescription_id: session.id,
    patient_id: session.patient_id,
    clinic_id: session.clinic_id,
    physio_reviewed: false,
  }).select("id").single();
  if (rErr || !row) return NextResponse.json({ error: rErr?.message ?? "Insert failed" }, { status: 500 });

  if (exercises.length) {
    const slugs = Array.from(new Set(exercises.map((e) => e.slug).filter((s): s is string => !!s)));
    const templateBySlug = new Map<string, string>();
    if (slugs.length) {
      const { data: tmpl } = await supabase.from("exercise_templates").select("id, slug, clinic_id").in("slug", slugs);
      // The clinic's own template wins over the system one with the same slug.
      for (const t of tmpl ?? []) {
        if (!templateBySlug.has(t.slug) || t.clinic_id === session.clinic_id) templateBySlug.set(t.slug, t.id);
      }
    }
    const rows = exercises.map(({ slug, ...e }) => ({
      ...e,
      session_result_id: row.id,
      template_id: slug ? templateBySlug.get(slug) ?? null : null,
      prescription_exercise_id: null,
    }));
    const { error: eErr } = await supabase.from("exercise_results").insert(rows);
    if (eErr) return NextResponse.json({ id: row.id, error: `exercise_results: ${eErr.message}` }, { status: 207 });
  }
  // v0.66.0: goals reached by the numbers become trophies (the database notifies the patient).
  const achieved = session.patient_id ? await autoAchieve(supabase, session.patient_id) : [];
  return NextResponse.json({ id: row.id, exercises: exercises.length, achieved });
}
