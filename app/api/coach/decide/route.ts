// ============================================================
// app/api/coach/decide/route.ts
// ============================================================
// Leena's brain, L0 (v0.44.0). The session page sends the brain's view (lib/
// brain/view.ts: the session record, what just started, the limits) at a calm
// moment; Claude chooses ONE move as a tool call (lib/brain/tools.ts), which
// comes back as a decision. The page checks it against the guardrails (lib/
// brain/guardrails.ts) before anything happens. Fast model, a hard time limit
// (TIME_LIMIT_MS): a late answer is no answer, and the session carries on.
//
// Only a real session id or a signed-in user (lib/server/callerGate.ts), at
// most RATE_LIMIT decisions an hour each.
//
// Each call's tokens and cost go to ai_usage (v0.44.3).
//
// POST { sessionId?: string, view: string } -> { decision | null, ms, model?, error? }
// ============================================================

import Anthropic from "@anthropic-ai/sdk";
import { NextResponse } from "next/server";
import { callerOf, underLimit } from "@/lib/server/callerGate";
import { logUsage } from "@/lib/server/usageLog";
import { brainSystem, BRAIN_TOOLS, decisionFrom } from "@/lib/brain/tools";

const MODEL = process.env.COACH_BRAIN_MODEL || process.env.COACH_FAST_MODEL || "claude-haiku-5-5";
const TIME_LIMIT_MS = 2500;
const RATE_LIMIT = 150;
const MAX_VIEW = 20000; // was 8,000: a coaching spec and plan took a real view past it (run A-25DE63B1, v0.87.2)

let client: Anthropic | null = null;
const getClient = () => (client ??= new Anthropic());

export async function POST(req: Request) {
  const started = Date.now();
  if (!process.env.ANTHROPIC_API_KEY) return NextResponse.json({ decision: null, error: "not configured" }, { status: 503 });
  let body: any;
  try { body = await req.json(); } catch { return NextResponse.json({ decision: null, error: "Invalid JSON" }, { status: 400 }); }
  const view = typeof body?.view === "string" ? body.view.trim() : "";
  if (!view || view.length > MAX_VIEW) return NextResponse.json({ decision: null, error: "view missing or too long" }, { status: 400 });

  const caller = await callerOf(body?.sessionId);
  if (!caller) return NextResponse.json({ decision: null, error: "Not allowed" }, { status: 401 });
  if (!underLimit("decide", caller, RATE_LIMIT)) return NextResponse.json({ decision: null, error: "Too many decisions this hour" }, { status: 429 });

  try {
    const response = await getClient().beta.messages.create(
      {
        model: MODEL,
        max_tokens: 400,
        output_config: { effort: "low" },
        system: brainSystem(body?.coach),
        tools: BRAIN_TOOLS as unknown as Anthropic.Beta.BetaTool[],
        // "auto", not "any": forced tool choice is refused by some current models (the system prompt asks for exactly
        // one tool); an answer without a tool call is no decision.
        tool_choice: { type: "auto", disable_parallel_tool_use: true },
        messages: [{ role: "user", content: view }],
        // Server-side refusal fallback where the model supports it (not Haiku).
        ...(MODEL.includes("haiku") ? {} : { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const }),
      },
      { timeout: TIME_LIMIT_MS, maxRetries: 0 },
    );
    await logUsage({ caller, route: "decide", model: response.model, usage: response.usage, ms: Date.now() - started });
    const use = response.content.find((b) => b.type === "tool_use") as Anthropic.Beta.BetaToolUseBlock | undefined;
    const decision = use ? decisionFrom(use.name, (use.input ?? {}) as Record<string, unknown>) : null;
    return NextResponse.json({ decision, ms: Date.now() - started, model: response.model });
  } catch (error) {
    const timedOut = error instanceof Anthropic.APIConnectionTimeoutError;
    return NextResponse.json(
      { decision: null, ms: Date.now() - started, error: timedOut ? "timed out" : error instanceof Error ? error.message.slice(0, 200) : String(error) },
      { status: timedOut ? 504 : 502 },
    );
  }
}
