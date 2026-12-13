// ============================================================
// app/api/coach/look/route.ts
// ============================================================
// Leena's look (v0.56.0, lib/vision/look.ts): one still JPEG of the patient's set-up (face pixelated in the browser)
// and what the position needs, in words; Claude answers with one report_look tool call (lib/vision/prompt.ts),
// checked by cleanVerdict. The picture is passed straight to Claude and never stored or logged: only the tokens and
// cost go to ai_usage (route "look").
//
// Only a real session id or a signed-in user (lib/server/callerGate.ts), at most RATE_LIMIT looks an hour.
//
// POST { sessionId?, image: "data:image/jpeg;base64,…", text } -> { verdict | null, ms, model?, error? }
// ============================================================

import Anthropic from "@anthropic-ai/sdk";
import { NextResponse } from "next/server";
import { callerOf, underLimit } from "@/lib/server/callerGate";
import { logUsage } from "@/lib/server/usageLog";
import { LOOK_SYSTEM, LOOK_TOOL } from "@/lib/vision/prompt";
import { cleanVerdict } from "@/lib/vision/look";

const MODEL = process.env.COACH_VISION_MODEL || process.env.COACH_FAST_MODEL || "claude-haiku-5-5";
const TIME_LIMIT_MS = 12000; // v0.67.0: 9 s before the space description
const RATE_LIMIT = 30;
const MAX_IMAGE_CHARS = 600_000; // a 512 px JPEG is ~40-90 KB, ~55-120 K base64 characters
const MAX_TEXT = 2000;
const DATA_URL = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/;

let client: Anthropic | null = null;
const getClient = () => (client ??= new Anthropic());

export async function POST(req: Request) {
  const started = Date.now();
  if (!process.env.ANTHROPIC_API_KEY) return NextResponse.json({ verdict: null, error: "not configured" }, { status: 503 });
  let body: any;
  try { body = await req.json(); } catch { return NextResponse.json({ verdict: null, error: "Invalid JSON" }, { status: 400 }); }
  const image = typeof body?.image === "string" && body.image.length <= MAX_IMAGE_CHARS ? DATA_URL.exec(body.image)?.[1] : undefined;
  const text = typeof body?.text === "string" ? body.text.trim().slice(0, MAX_TEXT) : "";
  if (!image || !text) return NextResponse.json({ verdict: null, error: "image or text missing" }, { status: 400 });

  const caller = await callerOf(body?.sessionId);
  if (!caller) return NextResponse.json({ verdict: null, error: "Not allowed" }, { status: 401 });
  if (!underLimit("look", caller, RATE_LIMIT)) return NextResponse.json({ verdict: null, error: "Too many looks this hour" }, { status: 429 });

  try {
    const response = await getClient().messages.create(
      {
        model: MODEL,
        max_tokens: 1300, // v0.67.0: the space description too; v0.71.0: the calibration pose; v0.94.0: stuck
        system: LOOK_SYSTEM,
        tools: [LOOK_TOOL as unknown as Anthropic.Tool],
        tool_choice: { type: "auto", disable_parallel_tool_use: true },
        messages: [{
          role: "user",
          content: [
            { type: "image", source: { type: "base64", media_type: "image/jpeg", data: image } },
            { type: "text", text },
          ],
        }],
      },
      { timeout: TIME_LIMIT_MS, maxRetries: 0 },
    );
    await logUsage({ caller, route: "look", model: response.model, usage: response.usage, ms: Date.now() - started });
    const use = response.content.find((b) => b.type === "tool_use") as Anthropic.ToolUseBlock | undefined;
    return NextResponse.json({ verdict: use ? cleanVerdict(use.input) : null, ms: Date.now() - started, model: response.model });
  } catch (error) {
    const timedOut = error instanceof Anthropic.APIConnectionTimeoutError;
    return NextResponse.json(
      { verdict: null, ms: Date.now() - started, error: timedOut ? "timed out" : error instanceof Error ? error.message.slice(0, 200) : String(error) },
      { status: timedOut ? 504 : 502 },
    );
  }
}
