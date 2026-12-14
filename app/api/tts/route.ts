// ============================================================
// app/api/tts/route.ts
// ============================================================
// The session's natural voice (v0.20.0, the owner chose OpenAI's "marin" from
// the samples). Turns one line of coaching into speech with OpenAI's speech
// model and returns the audio (mp3). The browser plays it through the one
// voice (lib/voice); if this fails or is slow, the browser's own voice says
// the line instead.
//
// Until v0.20.0 this route was a copy of /api/coach, open to anyone. Now it
// answers only:
//   - a patient's session page: `sessionId` must be a real session (the link's
//     id, as for /api/session/progress), or
//   - a signed-in clinic user (the Coach Lab's voice samples).
// Lines are at most MAX_CHARS long, and each session or user may ask for at
// most RATE_LIMIT lines an hour (kept per server instance: a guard against a
// runaway loop or a copied link, not a billing system).
//
// POST { text: string, sessionId?: string } -> audio/mpeg
// ============================================================

import { NextResponse } from "next/server";
import { callerOf, underLimit } from "@/lib/server/callerGate";
import { logUsage } from "@/lib/server/usageLog";

const VOICE = process.env.REHABLY_VOICE ?? "marin";
// v0.109.0: Shawn, the man coach, speaks with OpenAI's "cedar" (REHABLY_VOICE_MALE overrides).
const VOICE_MALE = process.env.REHABLY_VOICE_MALE ?? "cedar";
const MODEL = process.env.REHABLY_TTS_MODEL ?? "gpt-4o-mini-tts";
const INSTRUCTIONS =
  "You are a warm, calm, encouraging physiotherapist guiding a patient through exercises at home. " +
  "Speak clearly at a relaxed pace, friendly and reassuring, never rushed or robotic.";
const MAX_CHARS = 600;
// v0.104.4 (run A-84145236, round 3: "the robotic voice took over"): each run makes ~230 lines ahead (Begin's preload),
// so the same assignment run three times in an hour passed 400 and every line was refused (429): the browser voice
// took over. 2,000 still stops a runaway loop.
const RATE_LIMIT = 2000;         // lines per hour per session or user

export async function POST(req: Request) {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) return NextResponse.json({ error: "Voice not configured" }, { status: 503 });

  let body: any;
  try { body = await req.json(); } catch { return NextResponse.json({ error: "Invalid JSON" }, { status: 400 }); }
  const text = typeof body?.text === "string" ? body.text.trim() : "";
  if (!text || text.length > MAX_CHARS) return NextResponse.json({ error: "Text missing or too long" }, { status: 400 });

  // Who is asking: a real session link, or a signed-in clinic user (lib/server/callerGate.ts).
  const caller = await callerOf(body?.sessionId);
  if (!caller) return NextResponse.json({ error: "Not allowed" }, { status: 401 });
  if (!underLimit("tts", caller, RATE_LIMIT)) return NextResponse.json({ error: "Too many lines this hour" }, { status: 429 });

  // The speech model reports no usage: the characters are logged (cost estimated, lib/ai/pricing.ts), alongside the
  // request so the audio isn't held up.
  const logged = logUsage({ caller, route: "tts", model: MODEL, chars: text.length });
  const r = await fetch("https://api.openai.com/v1/audio/speech", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model: MODEL, voice: body?.voice === "male" ? VOICE_MALE : VOICE, input: text, instructions: INSTRUCTIONS, response_format: "mp3" }),
  });
  await logged;
  if (!r.ok || !r.body) {
    const detail = await r.text().catch(() => "");
    return NextResponse.json({ error: `Speech service: ${r.status}`, detail: detail.slice(0, 200) }, { status: 502 });
  }
  return new Response(r.body, { headers: { "Content-Type": "audio/mpeg", "Cache-Control": "private, max-age=86400" } });
}
