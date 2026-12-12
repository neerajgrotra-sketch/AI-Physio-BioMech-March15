// ============================================================
// app/api/coach/plan/review/route.ts
// ============================================================
// The review of the plans after a session (docs/COACH_PLAN.md C4, v0.86.0, lib/coach/planReview.ts). Called by the
// session page once its results are saved (finished, ended early or walked away from), or by a signed-in staff member
// of the clinic from the run's result ("Review now"). Reads the run with the service role: its plans (coach_plans), how
// each went live (plan_cycle.track), the exercise results and how the session ended; Claude writes the review with one
// `write_review` call, else `fallbackReview` from the numbers. Saved in plan_cycle.review. ai_usage "plan_review".
//
// POST { sessionId?, resultId, force? } -> { review }
// ============================================================

import Anthropic from "@anthropic-ai/sdk";
import { NextResponse } from "next/server";
import { callerOf, underLimit } from "@/lib/server/callerGate";
import { staffCaller } from "@/lib/server/portalAuth";
import { getServiceClient } from "@/lib/supabase/serviceClient";
import { logUsage } from "@/lib/server/usageLog";
import { cleanSavedPlans } from "@/lib/coach/exercisePlan";
import { readCycle } from "@/lib/coach/planCycle";
import { REVIEW_SYSTEM, REVIEW_TOOL, cleanReview, fallbackReview, reviewRequestText, type RunNumbers } from "@/lib/coach/planReview";

export const maxDuration = 40;

const MODEL = process.env.COACH_REVIEW_MODEL || process.env.COACH_MODEL || "claude-opus-5-5";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

let client: Anthropic | null = null;
const getClient = () => (client ??= new Anthropic());

function endedWords(status: string | null, reason: string | null, allDone: boolean): string {
  if (status === "completed" && reason === "finished_early") return "finished early by the patient, with exercises left";
  if (status === "paused") return reason === "walked_away" ? "stopped: the patient walked away" : reason === "stop_signal" ? "stopped: the patient crossed their arms to stop"
    : reason === "camera_lost" ? "stopped: the camera was lost" : "saved to finish later, with exercises left";
  return allDone ? "completed, every exercise done" : "completed";
}

export async function POST(req: Request) {
  let body: any;
  try { body = await req.json(); } catch { return NextResponse.json({ error: "Invalid JSON" }, { status: 400 }); }
  const resultId = body?.resultId;
  if (typeof resultId !== "string" || !UUID.test(resultId)) return NextResponse.json({ error: "Invalid result id" }, { status: 400 });

  const db = getServiceClient();
  const { data: row, error } = await db.from("session_results")
    .select("id, prescription_id, clinic_id, coach_plans, plan_cycle, exercise_results(template_id, sequence_order, reps_successful, reps_prescribed, reps_attempted)")
    .eq("id", resultId).maybeSingle();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!row) return NextResponse.json({ error: "Not found" }, { status: 404 });

  // Who may ask: the session's own page (its id), or the clinic's staff.
  let caller: string | null = null;
  if (typeof body?.sessionId === "string" && body.sessionId === row.prescription_id) caller = await callerOf(body.sessionId);
  if (!caller) {
    const staff = await staffCaller();
    if (staff && staff.clinicId === row.clinic_id) caller = `u:${staff.userId}`;
  }
  if (!caller) return NextResponse.json({ error: "Not allowed" }, { status: 401 });

  const plans = cleanSavedPlans(row.coach_plans);
  if (!plans) return NextResponse.json({ error: "No plans in this run" }, { status: 409 });
  const cycle = readCycle(row.plan_cycle) ?? { built: null, track: [], review: null };
  if (cycle.review && !body?.force) return NextResponse.json({ review: cycle.review });
  if (!underLimit("plan_review", caller, 30)) return NextResponse.json({ error: "Too many reviews this hour" }, { status: 429 });

  const { data: sess } = await db.from("sessions").select("status, pause_reason").eq("id", row.prescription_id).maybeSingle();
  const ids = Array.from(new Set(((row as any).exercise_results ?? []).map((e: any) => e.template_id).filter(Boolean)));
  const slugById = new Map<string, string>();
  if (ids.length) for (const t of (await db.from("exercise_templates").select("id, slug").in("id", ids)).data ?? []) slugById.set(t.id, t.slug);
  const numbers: RunNumbers[] = ((row as any).exercise_results ?? []).map((e: any) => ({
    slug: slugById.get(e.template_id) ?? "", counted: e.reps_successful ?? 0, prescribed: e.reps_prescribed ?? 0, attempted: e.reps_attempted ?? 0,
  })).filter((n: RunNumbers) => n.slug);
  const allDone = plans.every((p) => cycle.track.some((t) => t.slug === p.slug && t.ended === "done"));
  const ended = endedWords(sess?.status ?? null, sess?.pause_reason ?? null, allDone);
  const at = new Date().toISOString();

  let review = null;
  const started = Date.now();
  if (process.env.ANTHROPIC_API_KEY) {
    try {
      const response = await getClient().beta.messages.create(
        {
          model: MODEL, max_tokens: 2500, output_config: { effort: "low" },
          system: REVIEW_SYSTEM,
          tools: [REVIEW_TOOL as unknown as Anthropic.Beta.BetaTool],
          tool_choice: { type: "auto", disable_parallel_tool_use: true },
          messages: [{ role: "user", content: reviewRequestText(plans, cycle.track, numbers, ended) }],
        } as any,
        { timeout: 30000, maxRetries: 0 },
      );
      await logUsage({ caller, route: "plan_review", model: response.model, usage: response.usage as any, ms: Date.now() - started });
      const use = (response.content as any[]).find((b) => b.type === "tool_use");
      review = use ? cleanReview(use.input, plans, response.model, at) : null;
    } catch { review = null; }
  }
  review ??= fallbackReview(plans, cycle.track, numbers, ended, at);

  const { error: uErr } = await db.from("session_results").update({ plan_cycle: { ...(row.plan_cycle ?? {}), review } }).eq("id", row.id);
  if (uErr) return NextResponse.json({ review, error: uErr.message }, { status: 207 });
  return NextResponse.json({ review });
}
