// ============================================================
// lib/voice/voice.ts
// ============================================================
// The one voice of a session page: the director (lib/voice/director.ts) on
// the browser's speech synthesis. Every part of the session speaks through
// `voice.say(...)`; nothing else calls speechSynthesis directly (the admin's
// Coach Lab samples aside). The session screen sets the stage, the mute and
// the speaking rate, and gives it a logger.
// ============================================================

import { SpeechDirector, type VoiceEngine } from "./director";
import { NaturalEngine } from "./naturalEngine";

let rate = 0.95;
let current: SpeechSynthesisUtterance | null = null; // kept so the browser doesn't drop its onend

const preferredVoice = () => {
  const voices = window.speechSynthesis.getVoices();
  return voices.find((v) => v.lang.startsWith("en") && /Natural|Neural|Premium|Samantha|Karen|Daniel/.test(v.name)) ?? null;
};

/** "reps" is read as "representatives" in a sentence. */
export function forSpeech(text: string): string {
  return text
    .replace(/\breps\b/gi, "repetitions")
    .replace(/\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+rep\b/gi, (_, n) => `${n} repetition`);
}

const browserEngine: VoiceEngine = {
  speak(text, onEnd, onStart) {
    if (typeof window === "undefined" || !window.speechSynthesis) { onEnd(); return; }
    const u = new SpeechSynthesisUtterance(forSpeech(text));
    u.rate = rate;
    u.pitch = 1;
    u.volume = 1;
    const v = preferredVoice();
    if (v) u.voice = v;
    let done = false;
    const end = () => { if (!done) { done = true; if (current === u) current = null; onEnd(); } };
    u.onend = end;
    u.onstart = () => onStart?.();
    u.onerror = end;
    current = u;
    // Some browsers stay "speaking" a moment after cancel(); queueing straight
    // after is fine, the director only starts one line at a time.
    window.speechSynthesis.speak(u);
  },
  cancel() {
    current = null;
    if (typeof window !== "undefined") window.speechSynthesis?.cancel();
  },
};

// v0.20.0: the natural voice (OpenAI "marin", through /api/tts), with the
// browser's voice as the fallback. On by default; the Coach Lab can turn it off.
let naturalOn = true;
let sessionId: string | null = null;
let onNaturalLog: ((what: string) => void) | undefined;
const natural = new NaturalEngine({
  fetchAudio: async (text, signal) => {
    const r = await fetch("/api/tts", {
      method: "POST", headers: { "Content-Type": "application/json" }, signal,
      body: JSON.stringify({ text: forSpeech(text), sessionId }),
    });
    if (!r.ok) return null;
    return URL.createObjectURL(await r.blob());
  },
  player: (url, r) => {
    const a = new Audio(url);
    a.playbackRate = Math.max(0.7, Math.min(1.3, r / 0.95)); // the Coach Lab's speed: 0.95 is the voice's own pace
    let done = false;
    return {
      play(onStart, onEnd) {
        const end = () => { if (!done) { done = true; onEnd(); } };
        a.onplaying = () => onStart();
        a.onended = end;
        a.onerror = end;
        a.play().catch(end);
      },
      stop() { done = true; a.pause(); },
    };
  },
  fallback: browserEngine,
  rate: () => rate,
  enabled: () => naturalOn && typeof window !== "undefined" && typeof Audio !== "undefined",
  log: (w) => onNaturalLog?.(w),
});

export const voice = new SpeechDirector(natural, () => Date.now());

export function setVoiceRate(r: number) { rate = r; }
/** The natural voice on or off (Coach Lab); off uses the browser's voice. */
export function setNaturalVoice(on: boolean) { naturalOn = on; }
/** The session the page belongs to: /api/tts answers only real sessions (or signed-in staff). */
export function setVoiceSession(id: string | null) { sessionId = id; }
/** Fetch lines ahead, so they play without a wait (positioning, holds, praise). */
export function preloadLines(texts: string[]) { natural.preload(texts); }
/** Where the natural voice reports falling back to the browser voice. */
export function setNaturalLog(f: ((what: string) => void) | undefined) { onNaturalLog = f; }

if (typeof window !== "undefined") {
  window.setInterval(() => voice.tick(), 100);
}
