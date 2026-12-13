// ============================================================
// app/api/session/feedback/route.ts
// ============================================================
// The patient's answers at the end, when they come after the results were saved: "How was today's session?"
// (v0.24.2) and, since v0.92.0, the after-session questions (lib/session/questionnaire.ts). Service role; the session
// id is the key, and the result must belong to that session. Only patient_feedback and questionnaire change.
//
// POST { sessionId, resultId, feedback?: "great" | "okay" | "hard", questionnaire?: {...} }
// ============================================================

import { NextResponse } from "next/server";
import { getServiceClient } from "@/lib/supabase/serviceClient";
import { cleanQuestionnaire } from "@/lib/session/questionnaire";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FEEDBACK = new Set(["great", "okay", "hard"]);

export async function POST(req: Request) {
  let body: any;
  try { body = await req.json(); } catch { return NextResponse.json({ error: "Invalid JSON" }, { status: 400 }); }
  const { sessionId, resultId, feedback } = body ?? {};
  if (!UUID.test(String(sessionId)) || !UUID.test(String(resultId))) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const update: Record<string, unknown> = {};
  if (FEEDBACK.has(feedback)) update.patient_feedback = feedback;
  const q = cleanQuestionnaire(body?.questionnaire);
  if (q) update.questionnaire = q;
  if (!Object.keys(update).length) return NextResponse.json({ error: "Invalid feedback" }, { status: 400 });
  const supabase = getServiceClient();
  const { data, error } = await supabase.from("session_results").update(update)
    .eq("id", resultId).eq("prescription_id", sessionId).select("id").maybeSingle();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!data) return NextResponse.json({ error: "Result not found" }, { status: 404 });
  return NextResponse.json({ ok: true });
}
