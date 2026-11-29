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

export const voice = new SpeechDirector(browserEngine, () => Date.now());

export function setVoiceRate(r: number) { rate = r; }

if (typeof window !== "undefined") {
  window.setInterval(() => voice.tick(), 100);
}
