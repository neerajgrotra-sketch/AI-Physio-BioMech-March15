// ============================================================
// app/api/coach/plan/route.ts
// ============================================================
// Today's plan for each exercise (docs/COACH_PLAN.md C2, lib/coach/exercisePlan.ts). Called once by the session page
// while the patient reads the welcome screen, for the exercises whose Brief carries an approved coaching spec. One
// Claude call (`write_plans`), every plan checked against its spec (`plansFrom`); a plan that fails is left out and that
// exercise runs as before. Gated like /api/coach (a real session id or a signed-in user), 20 an hour; ai_usage "plan".
//
// POST { sessionId?, exercises: BriefExercise[] (with spec), names: string[], history: string[], goal?, profile? }
//   -> { plans: { index, plan }[], model, ms } | { plans: [], error }
// ============================================================

import Anthropic from "@anthropic-ai/sdk";
import { NextResponse } from "next/server";
import { callerOf, underLimit } from "@/lib/server/callerGate";
import { logUsage } from "@/lib/server/usageLog";
import { cleanSpec } from "@/lib/coach/coachingSpec";
import { PLAN_SYSTEM, PLAN_TOOL, planBasis, planItems, planRequestText, plansFrom } from "@/lib/coach/exercisePlan";
import type { BriefExercise } from "@/lib/brief/brief";

export const maxDuration = 30;

const MODEL = process.env.COACH_PLAN_MODEL || process.env.COACH_MODEL || "claude-opus-5-5";
const TIME_LIMIT_MS = 25000;
const RATE_LIMIT = 20;
const MAX_BODY = 200_000;
const MAX_EXERCISES = 20;

let client: Anthropic | null = null;
const getClient = () => (client ??= new Anthropic());

const strList = (v: unknown, n: number, max: number) =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, n).map((x) => x.slice(0, max)) : [];

export async function POST(req: Request) {
  const started = Date.now();
  if (!process.env.ANTHROPIC_API_KEY) return NextResponse.json({ plans: [], error: "not configured" }, { status: 503 });
  const raw = await req.text();
  if (raw.length > MAX_BODY) return NextResponse.json({ plans: [], error: "too large" }, { status: 413 });
  let body: any;
  try { body = JSON.parse(raw); } catch { return NextResponse.json({ plans: [], error: "Invalid JSON" }, { status: 400 }); }

  const caller = await callerOf(body?.sessionId);
  if (!caller) return NextResponse.json({ plans: [], error: "Not allowed" }, { status: 401 });
  if (!underLimit("plan", caller, RATE_LIMIT)) return NextResponse.json({ plans: [], error: "Too many plans this hour" }, { status: 429 });

  // Specs are checked again here: only a clean spec goes to Claude.
  const briefs: (BriefExercise | null)[] = (Array.isArray(body?.exercises) ? body.exercises : []).slice(0, MAX_EXERCISES).map((b: any) => {
    if (!b || typeof b.slug !== "string" || typeof b.name !== "string") return null;
    const spec = b.spec ? cleanSpec(b.spec) : null;
    return { ...b, spec: spec?.ok ? spec.spec : null, plan: null } as BriefExercise;
  });
  const items = planItems(briefs, strList(body?.names, MAX_EXERCISES, 120));
  if (!items.length) return NextResponse.json({ plans: [] });
  const facts = {
    history: strList(body?.history, 40, 300),
    goal: typeof body?.goal === "string" ? body.goal.slice(0, 400) : null,
    profile: typeof body?.profile === "string" ? body.profile.slice(0, 1200) : null,
  };
  const text = planRequestText(items, facts);
  const basis = planBasis(items, facts); // v0.86.0: what each plan was built from, for the physio's full-cycle view

  try {
    const response = await getClient().beta.messages.create(
      {
        model: MODEL,
        max_tokens: 3000,
        output_config: { effort: "low" },
        system: PLAN_SYSTEM,
        tools: [PLAN_TOOL as unknown as Anthropic.Beta.BetaTool],
        tool_choice: { type: "auto", disable_parallel_tool_use: true },
        messages: [{ role: "user", content: text }],
      } as any,
      { timeout: TIME_LIMIT_MS, maxRetries: 0 },
    );
    await logUsage({ caller, route: "plan", model: response.model, usage: response.usage as any, ms: Date.now() - started });
    const use = (response.content as any[]).find((b) => b.type === "tool_use");
    const plans = use ? plansFrom(use.input, items) : new Map();
    return NextResponse.json({ plans: Array.from(plans, ([index, plan]) => ({ index, plan })), basis, model: response.model, ms: Date.now() - started });
  } catch (error) {
    const timedOut = error instanceof Anthropic.APIConnectionTimeoutError;
    return NextResponse.json(
      { plans: [], error: timedOut ? "timed out" : error instanceof Error ? error.message.slice(0, 200) : String(error) },
      { status: timedOut ? 504 : 502 },
    );
  }
}
