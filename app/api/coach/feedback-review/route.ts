// ============================================================
// app/api/coach/feedback-review/route.ts — the review after a thumbs down (v0.93.0, lib/review/feedbackReview.ts)
// ============================================================
// Called by the session page once the patient's thumbs down has been saved, or by a signed-in staff member of the
// clinic from the run's result ("Analyse with Claude", any run with answers or a comment). Reads the run with the
// service role: the patient's answers and comment, the flags (runSummary, the same the physio sees), each exercise, the
// plan's review, what Leena decided, the clinical summary, and the newest debug log of the session (condensed). Claude
// answers with one `write_feedback_review` call; saved as session_results.feedback_review. ai_usage "feedback_review".
//
// POST { sessionId?, resultId, force? } -> { review }
// ============================================================

import Anthropic from "@anthropic-ai/sdk";
import { NextResponse } from "next/server";
import { callerOf, underLimit } from "@/lib/server/callerGate";
import { staffCaller } from "@/lib/server/portalAuth";
import { getServiceClient } from "@/lib/supabase/serviceClient";
import { logUsage } from "@/lib/server/usageLog";
import { runSummary } from "@/lib/review/runs";
import { cleanQuestionnaire, QUESTIONS, answerWords } from "@/lib/session/questionnaire";
import { readCycle } from "@/lib/coach/planCycle";
import { adaptationLine, type Adaptation } from "@/lib/brain/gate";
import { clinicalName } from "@/lib/library/clinicalNames";
import { FEEDBACK_SYSTEM, FEEDBACK_TOOL, cleanFeedbackReview, condenseLog, feedbackRequestText, readFeedbackReview } from "@/lib/review/feedbackReview";

export const maxDuration = 60;

const MODEL = process.env.COACH_FEEDBACK_MODEL || process.env.COACH_REVIEW_MODEL || process.env.COACH_MODEL || "claude-opus-5-5";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

let client: Anthropic | null = null;
const getClient = () => (client ??= new Anthropic());

export async function POST(req: Request) {
  let body: any;
  try { body = await req.json(); } catch { return NextResponse.json({ error: "Invalid JSON" }, { status: 400 }); }
  const resultId = body?.resultId;
  if (typeof resultId !== "string" || !UUID.test(resultId)) return NextResponse.json({ error: "Invalid result id" }, { status: 400 });

  const db = getServiceClient();
  const { data: row, error } = await db.from("session_results")
    .select("id, prescription_id, patient_id, clinic_id, started_at, duration_ms, mobility_score, patient_feedback, physio_reviewed, " +
      "claude_summary, adaptations, plan_cycle, calibration_checks, scan_quality, looks, questionnaire, feedback_review, " +
      "exercise_results(template_id, sequence_order, reps_prescribed, reps_successful, reps_attempted, reps_failed, avg_metric_degrees, " +
      "target_metric_degrees, failed_hold_count, failed_height_count, failed_balance_count, failed_isolation_count, movement_timeline)")
    .eq("id", resultId).maybeSingle();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!row) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const r = row as any;

  // Who may ask: the session's own page (its id, and only for a thumbs down), or the clinic's staff (any run).
  let caller: string | null = null, trigger: "thumbs_down" | "physio" = "thumbs_down";
  const q = cleanQuestionnaire(r.questionnaire);
  if (typeof body?.sessionId === "string" && body.sessionId === r.prescription_id) {
    caller = await callerOf(body.sessionId);
    if (caller && q?.overall !== "down") return NextResponse.json({ error: "Only after a thumbs down" }, { status: 409 });
  }
  if (!caller) {
    const staff = await staffCaller();
    if (staff && staff.clinicId === r.clinic_id) { caller = `u:${staff.userId}`; trigger = q?.overall === "down" ? "thumbs_down" : "physio"; }
  }
  if (!caller) return NextResponse.json({ error: "Not allowed" }, { status: 401 });
  const saved = readFeedbackReview(r.feedback_review);
  if (saved && !body?.force) return NextResponse.json({ review: saved });
  if (!process.env.ANTHROPIC_API_KEY) return NextResponse.json({ error: "The AI is not set up" }, { status: 503 });
  if (!underLimit("feedback_review", caller, 20)) return NextResponse.json({ error: "Too many reviews this hour" }, { status: 429 });

  // The run as the physio sees it.
  const exRows: any[] = (r.exercise_results ?? []).sort((a: any, b: any) => a.sequence_order - b.sequence_order);
  const ids = Array.from(new Set(exRows.map((e) => e.template_id).filter(Boolean)));
  const slugById = new Map<string, string>();
  if (ids.length) for (const t of (await db.from("exercise_templates").select("id, slug").in("id", ids)).data ?? []) slugById.set(t.id, t.slug);
  const exercises = exRows.map((e) => ({ ...e, slug: slugById.get(e.template_id) ?? null }));
  const summary = runSummary({ ...r, exercises }, null);
  const { data: sess } = await db.from("sessions").select("status, pause_reason").eq("id", r.prescription_id).maybeSingle();
  const ended = sess?.pause_reason === "finished_early" ? "finished early by the patient" : sess?.status === "paused"
    ? `stopped (${String(sess?.pause_reason ?? "saved to finish later").replace(/_/g, " ")})` : `${summary.exercisesDone} of ${summary.exercisesTotal} exercises done in full`;
  const cycle = readCycle(r.plan_cycle);

  // The newest log of this session written after the run started.
  const { data: logs } = await db.from("session_debug_logs").select("log_entries, captured_at")
    .eq("session_id", r.prescription_id).gte("captured_at", r.started_at).order("captured_at", { ascending: false }).limit(1);
  const log = condenseLog(logs?.[0]?.log_entries ?? null, r.started_at);

  const text = feedbackRequestText({
    overall: q?.overall ?? null,
    comment: q?.comment ?? null,
    answers: q ? QUESTIONS.map((x) => `${x.physio}: ${answerWords(x.id, q.answers[x.id]) ?? (q.skipped.includes(x.id) ? "skipped" : "not answered")}`) : [],
    ended,
    exercises: exercises.map((e) => `${(e.slug && clinicalName(e.slug)) ?? e.slug ?? "Exercise"}: counted ${e.reps_successful ?? 0} of ${e.reps_prescribed ?? 0}, tried ${e.reps_attempted ?? 0}`),
    flags: summary.alerts.map((a) => `${a.label}: ${a.detail}${a.more?.length ? ` (${a.more.join(" ")})` : ""}`),
    planReview: cycle?.review ? `${cycle.review.outcome}: ${cycle.review.summary} Next time: ${cycle.review.nextTime}` : null,
    decisions: (Array.isArray(r.adaptations) ? r.adaptations : []).slice(0, 40).map((a: Adaptation) => { try { return adaptationLine(a); } catch { return ""; } }).filter(Boolean),
    summary: typeof r.claude_summary === "string" ? r.claude_summary.slice(0, 4000) : null,
    log,
  });

  const at = new Date().toISOString();
  const started = Date.now();
  let review = null;
  try {
    const response = await getClient().beta.messages.create(
      {
        model: MODEL, max_tokens: 4000, output_config: { effort: "low" },
        system: FEEDBACK_SYSTEM,
        tools: [FEEDBACK_TOOL as unknown as Anthropic.Beta.BetaTool],
        tool_choice: { type: "auto", disable_parallel_tool_use: true },
        messages: [{ role: "user", content: text }],
      } as any,
      { timeout: 50000, maxRetries: 0 },
    );
    await logUsage({ caller, route: "feedback_review", model: response.model, usage: response.usage as any, ms: Date.now() - started });
    const use = (response.content as any[]).find((b) => b.type === "tool_use");
    review = use ? cleanFeedbackReview(use.input, trigger, response.model, at) : null;
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message.slice(0, 200) : "AI error" }, { status: 502 });
  }
  if (!review) return NextResponse.json({ error: "No review written" }, { status: 502 });

  const { error: uErr } = await db.from("session_results").update({ feedback_review: review }).eq("id", r.id);
  if (uErr) return NextResponse.json({ review, error: uErr.message }, { status: 207 });
  return NextResponse.json({ review });
}
