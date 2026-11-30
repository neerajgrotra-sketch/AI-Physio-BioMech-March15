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
import { getServiceClient } from "@/lib/supabase/serviceClient";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const VOICE = process.env.REHABLY_VOICE ?? "marin";
const MODEL = process.env.REHABLY_TTS_MODEL ?? "gpt-4o-mini-tts";
const INSTRUCTIONS =
  "You are a warm, calm, encouraging physiotherapist guiding a patient through exercises at home. " +
  "Speak clearly at a relaxed pace, friendly and reassuring, never rushed or robotic.";
const MAX_CHARS = 600;
const RATE_LIMIT = 400;          // lines per hour per session or user
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Per server instance: known sessions (so each line doesn't query the database)
// and how many lines each caller asked for this hour.
const knownSessions = new Map<string, number>(); // id -> checked at
const calls = new Map<string, { hourStart: number; n: number }>();

async function sessionExists(id: string): Promise<boolean> {
  const at = knownSessions.get(id);
  if (at && Date.now() - at < 60 * 60 * 1000) return true;
  const { data } = await getServiceClient().from("sessions").select("id").eq("id", id).maybeSingle();
  if (data) knownSessions.set(id, Date.now());
  return !!data;
}

function underLimit(key: string): boolean {
  const now = Date.now();
  const c = calls.get(key);
  if (!c || now - c.hourStart > 60 * 60 * 1000) { calls.set(key, { hourStart: now, n: 1 }); return true; }
  c.n += 1;
  return c.n <= RATE_LIMIT;
}

export async function POST(req: Request) {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) return NextResponse.json({ error: "Voice not configured" }, { status: 503 });

  let body: any;
  try { body = await req.json(); } catch { return NextResponse.json({ error: "Invalid JSON" }, { status: 400 }); }
  const text = typeof body?.text === "string" ? body.text.trim() : "";
  if (!text || text.length > MAX_CHARS) return NextResponse.json({ error: "Text missing or too long" }, { status: 400 });

  // Who is asking: a real session link, or a signed-in clinic user.
  let caller: string | null = null;
  const sessionId = body?.sessionId;
  if (typeof sessionId === "string" && UUID.test(sessionId) && (await sessionExists(sessionId))) {
    caller = `s:${sessionId}`;
  } else {
    try {
      const supabase = await createSupabaseServerClient();
      const { data } = await supabase.auth.getUser();
      if (data.user) caller = `u:${data.user.id}`;
    } catch { /* not signed in */ }
  }
  if (!caller) return NextResponse.json({ error: "Not allowed" }, { status: 401 });
  if (!underLimit(caller)) return NextResponse.json({ error: "Too many lines this hour" }, { status: 429 });

  const r = await fetch("https://api.openai.com/v1/audio/speech", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model: MODEL, voice: VOICE, input: text, instructions: INSTRUCTIONS, response_format: "mp3" }),
  });
  if (!r.ok || !r.body) {
    const detail = await r.text().catch(() => "");
    return NextResponse.json({ error: `Speech service: ${r.status}`, detail: detail.slice(0, 200) }, { status: 502 });
  }
  return new Response(r.body, { headers: { "Content-Type": "audio/mpeg", "Cache-Control": "private, max-age=86400" } });
}
