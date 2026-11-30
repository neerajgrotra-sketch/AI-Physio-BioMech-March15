// ============================================================
// app/api/session/feedback/route.ts
// ============================================================
// The patient's answer to "How was today's session?" (v0.24.2), when it comes
// after the results were saved. Service role; the session id is the key, and
// the result must belong to that session. Only patient_feedback changes.
//
// POST { sessionId, resultId, feedback: "great" | "okay" | "hard" }
// ============================================================

import { NextResponse } from "next/server";
import { getServiceClient } from "@/lib/supabase/serviceClient";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FEEDBACK = new Set(["great", "okay", "hard"]);

export async function POST(req: Request) {
  let body: any;
  try { body = await req.json(); } catch { return NextResponse.json({ error: "Invalid JSON" }, { status: 400 }); }
  const { sessionId, resultId, feedback } = body ?? {};
  if (!UUID.test(String(sessionId)) || !UUID.test(String(resultId))) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  if (!FEEDBACK.has(feedback)) return NextResponse.json({ error: "Invalid feedback" }, { status: 400 });
  const supabase = getServiceClient();
  const { data, error } = await supabase.from("session_results").update({ patient_feedback: feedback })
    .eq("id", resultId).eq("prescription_id", sessionId).select("id").maybeSingle();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!data) return NextResponse.json({ error: "Result not found" }, { status: 404 });
  return NextResponse.json({ ok: true });
}
