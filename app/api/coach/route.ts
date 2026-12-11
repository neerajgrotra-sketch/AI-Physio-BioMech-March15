// ============================================================
// app/api/coach/route.ts
// ============================================================
// Server proxy for the AI coach (Claude). Keeps the API key on the server.
//
// v0.13.0: every call had been failing with "Anthropic API error: 404" since
// the model it named (claude-sonnet-4-20250514) was retired, so sessions
// only ever used the built-in fallback lines. Now on the official SDK and a
// current model (COACH_MODEL overrides it), with server-side refusal
// fallbacks, and it accepts both request shapes the app sends.
//
// POST body (either):
//   { prompt: string, system?: string, maxTokens?: number, fast?: boolean, sessionId?: string }
//   { messages: [{ role, content }], system?: string, maxTokens?: number, fast?: boolean, sessionId?: string }
// Each call's tokens and cost go to ai_usage (v0.44.3, lib/server/usageLog.ts).
// v0.75.1: only a real session id or a signed-in user may call it (lib/server/callerGate.ts, as /api/tts and the
// brain), at most RATE_LIMIT calls an hour each, and prompts of at most MAX_PROMPT_CHARS. It was open to anyone.
// Returns { text, ms, model } (and `content: [{ type: "text", text }]` for
// older callers that read the raw Messages shape).
// ============================================================

import Anthropic from "@anthropic-ai/sdk";
import { NextRequest, NextResponse } from "next/server";
import { callerOf, underLimit } from "@/lib/server/callerGate";
import { logUsage } from "@/lib/server/usageLog";

const MODEL = process.env.COACH_MODEL || "claude-opus-5-5";
// Live cues between reps and after a miss (`fast: true`): they must land while
// they still fit the moment (v0.16.1: Opus took 1.4-4.7 s, the patient was
// already on the next rep). COACH_FAST_MODEL overrides.
const FAST_MODEL = process.env.COACH_FAST_MODEL || "claude-haiku-5-5";
const DEFAULT_MAX_TOKENS = 1000;
/** Calls an hour per session or signed-in user (a long protocol makes well under 150). */
const RATE_LIMIT = 300;
/** The longest prompt taken (system and messages together); the end-of-session summary is the largest, ~20,000. */
const MAX_PROMPT_CHARS = 120_000;
const DEFAULT_SYSTEM = "You are a physiotherapy coaching assistant. Always respond with valid JSON only.";

let client: Anthropic | null = null;
const getClient = () => (client ??= new Anthropic()); // reads ANTHROPIC_API_KEY

type Body = {
  prompt?: string;
  messages?: Array<{ role: "user" | "assistant"; content: string }>;
  system?: string;
  maxTokens?: number;
  fast?: boolean;
  /** The session the line is for (v0.44.3): its tokens and cost are logged against it (ai_usage). */
  sessionId?: string;
};

export async function POST(req: NextRequest) {
  if (!process.env.ANTHROPIC_API_KEY) {
    return NextResponse.json({ error: "ANTHROPIC_API_KEY is not configured." }, { status: 500 });
  }

  let body: Body;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const messages: Anthropic.Beta.BetaMessageParam[] =
    typeof body.prompt === "string" && body.prompt
      ? [{ role: "user", content: body.prompt }]
      : Array.isArray(body.messages)
        ? body.messages
            .filter((m) => (m.role === "user" || m.role === "assistant") && typeof m.content === "string" && m.content)
            .map((m) => ({ role: m.role, content: m.content }))
        : [];
  if (!messages.length || messages[0].role !== "user") {
    return NextResponse.json({ error: "prompt (or messages starting with a user turn) is required." }, { status: 400 });
  }

  const chars = (body.system?.length ?? 0) + messages.reduce((n, m) => n + (typeof m.content === "string" ? m.content.length : 0), 0);
  if (chars > MAX_PROMPT_CHARS) {
    return NextResponse.json({ error: "Prompt too long." }, { status: 413 });
  }

  // Who is asking: a real session link, or a signed-in clinic user; the tokens are logged against them.
  const who = await callerOf(body.sessionId).catch(() => null);
  if (!who) return NextResponse.json({ error: "Not allowed." }, { status: 401 });
  if (!underLimit("coach", who, RATE_LIMIT)) return NextResponse.json({ error: "Too many requests." }, { status: 429 });

  const started = Date.now();
  const model = body.fast ? FAST_MODEL : MODEL;
  const caller = Promise.resolve(who);
  try {
    const response = await getClient().beta.messages.create({
      model,
      max_tokens: Math.min(Math.max(body.maxTokens ?? DEFAULT_MAX_TOKENS, 64), 4000),
      // Live coaching: short answers, fast. Low effort keeps the reply quick.
      output_config: { effort: "low" },
      system: body.system ?? DEFAULT_SYSTEM,
      messages,
      // If a request is declined by a safety classifier, the API re-runs it on
      // a fallback model in the same call (not offered on Haiku, the fast model).
      ...(model.includes("haiku") ? {} : { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const }),
    });
    await logUsage({ caller: await caller, route: "coach", model: response.model, usage: response.usage, ms: Date.now() - started, ok: response.stop_reason !== "refusal" });

    if (response.stop_reason === "refusal") {
      return NextResponse.json({ error: "The model declined this request.", ms: Date.now() - started }, { status: 502 });
    }
    const text = response.content
      .map((b) => (b.type === "text" ? b.text : ""))
      .join("")
      .trim();
    return NextResponse.json({
      text,
      content: [{ type: "text", text }],
      ms: Date.now() - started,
      model: response.model,
    });
  } catch (error) {
    if (error instanceof Anthropic.NotFoundError) {
      return NextResponse.json({ error: `Model not found: ${model}` }, { status: 502 });
    }
    if (error instanceof Anthropic.RateLimitError) {
      return NextResponse.json({ error: "Rate limited" }, { status: 429 });
    }
    if (error instanceof Anthropic.APIError) {
      return NextResponse.json({ error: `Anthropic API error: ${error.status}`, detail: error.message }, { status: 502 });
    }
    return NextResponse.json(
      { error: "Failed to reach the AI coach.", detail: error instanceof Error ? error.message : String(error) },
      { status: 500 }
    );
  }
}
