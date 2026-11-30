// ============================================================
// lib/voice/naturalEngine.ts
// ============================================================
// The natural voice (v0.20.0): each line is spoken by OpenAI's "marin" voice
// through /api/tts, and played as audio. The director (director.ts) still
// decides what is said and when; this only turns a line into sound.
//
//   - Lines are cached by their text, so a line said again (and lines fetched
//     ahead with `preload`, e.g. the positioning instructions) plays at once.
//   - If the audio isn't back within FETCH_TIMEOUT_MS, or fails, the fallback
//     engine (the browser's voice) says the line instead, so the patient is
//     never left in silence.
//   - cancel() stops the audio, and a line still being fetched is not played
//     when it arrives.
// The browser parts (fetch, Audio) are passed in, so the logic is tested
// without a browser (naturalEngine.test.ts).
// ============================================================

import type { VoiceEngine } from "./director";

export const FETCH_TIMEOUT_MS = 3500;
/** v0.23.3 (run A-1B0CD2D1): a long line takes longer to make. The AI's ~280-character greeting wasn't back in
 *  3.5 s and was read by the robotic browser voice, then Marin took over. Long lines get more time. */
export const MS_PER_CHAR_WAIT = 25;
export const MAX_WAIT_MS = 12000;
export const waitFor = (text: string) => Math.min(MAX_WAIT_MS, FETCH_TIMEOUT_MS + Math.max(0, text.length - 60) * MS_PER_CHAR_WAIT);

export type Player = { play(onStart: () => void, onEnd: () => void): void; stop(): void };
export type NaturalDeps = {
  /** The audio for one line (a playable URL), or null if it can't be had. */
  fetchAudio: (text: string, signal: AbortSignal) => Promise<string | null>;
  /** A player for that URL at the given speed. */
  player: (url: string, rate: number) => Player;
  fallback: VoiceEngine;
  rate: () => number;
  enabled: () => boolean;
  log?: (what: string) => void;
};

export class NaturalEngine implements VoiceEngine {
  private cache = new Map<string, Promise<string | null>>();
  private token = 0;
  private playing: Player | null = null;

  constructor(private d: NaturalDeps) {}

  /** Fetches lines ahead so they play without a wait. */
  preload(texts: string[]) {
    if (!this.d.enabled()) return;
    for (const t of texts) this.audioFor(t);
  }

  private audioFor(text: string): Promise<string | null> {
    let p = this.cache.get(text);
    if (!p) {
      const ac = new AbortController();
      const timer = setTimeout(() => ac.abort(), FETCH_TIMEOUT_MS * 4); // a preload may take longer than a live line
      p = this.d.fetchAudio(text, ac.signal).catch(() => null).finally(() => clearTimeout(timer));
      // A failed fetch is forgotten, so the line is tried again next time.
      p.then((url) => { if (!url) this.cache.delete(text); });
      this.cache.set(text, p);
    }
    return p;
  }

  speak(text: string, onEnd: () => void, onStart?: () => void): void {
    if (!this.d.enabled()) { this.d.fallback.speak(text, onEnd, onStart); return; }
    const token = ++this.token;
    let settled = false;
    const useFallback = (why: string) => {
      if (settled || token !== this.token) return;
      settled = true;
      this.d.log?.(`natural voice ${why}: browser voice`);
      this.d.fallback.speak(text, onEnd, onStart);
    };
    const timer = setTimeout(() => useFallback("slow"), waitFor(text));
    this.audioFor(text).then((url) => {
      clearTimeout(timer);
      if (settled || token !== this.token) return; // cancelled, or the fallback already spoke
      if (!url) { useFallback("failed"); return; }
      settled = true;
      const pl = this.d.player(url, this.d.rate());
      this.playing = pl;
      pl.play(() => onStart?.(), () => { if (this.playing === pl) this.playing = null; onEnd(); });
    });
  }

  cancel(): void {
    this.token++;
    this.playing?.stop();
    this.playing = null;
    this.d.fallback.cancel();
  }
}
