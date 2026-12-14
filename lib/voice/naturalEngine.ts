// ============================================================
// lib/voice/naturalEngine.ts
// ============================================================
// The natural voice (v0.20.0): each line is spoken by OpenAI's "marin" voice
// through /api/tts, and played as audio. The director (director.ts) still
// decides what is said and when; this only turns a line into sound.
//
//   - Lines are cached by their text, so a line said again (and lines fetched
//     ahead with `preload`, e.g. the positioning instructions) plays at once.
//   - If the audio fails (an error, no connection), the fallback engine (the
//     browser's voice) says the line instead.
//   - v0.42.4 (run A-867AE7F6: 53 lines switched to the robotic voice because
//     the speech service took over 3.5 s, so the voice flipped from line to
//     line): slow audio is waited for, up to `giveUpAfter`; a line still not
//     back by then is skipped, not read out robotically. Positioning and
//     coaching lines are said again while they still apply.
//   - cancel() stops the audio, and a line still being fetched is not played
//     when it arrives.
//   - v0.76.1: a line with a start limit (the director's `START_BY`: corrections, holds, counts, cues) whose audio
//     isn't ready in time is skipped (`limit.onLate`) and never played late; a cached line plays at once.
//   - v0.106.1 (run A-84145236 round 4, the owner: "after Leena initialized, the robotic voice took over"): the
//     greeting joined to the set-up plan's words came to over /api/tts's 600 characters, was refused, and the
//     browser voice read it. A long line is now said in parts (`splitLine`: whole sentences, at most `PART_CHARS`),
//     each fetched at once and played one after another in the natural voice.
// The browser parts (fetch, Audio) are passed in, so the logic is tested
// without a browser (naturalEngine.test.ts).
// ============================================================

import type { StartLimit, VoiceEngine } from "./director";

export const FETCH_TIMEOUT_MS = 3500; // a preload is aborted after 4 times this
/** v0.42.4: how long a slow line is waited for before it is skipped (never handed to the robotic voice). Long lines
 *  take longer to make (v0.23.3, run A-1B0CD2D1: the AI's ~280-character greeting), so they get more time. */
export const GIVE_UP_MS = 7000;
export const MS_PER_CHAR_WAIT = 25;
export const MAX_WAIT_MS = 14000;
export const giveUpAfter = (text: string) => Math.min(MAX_WAIT_MS, GIVE_UP_MS + Math.max(0, text.length - 60) * MS_PER_CHAR_WAIT);
/** A line whose audio took longer than this is noted in the log (how long the speech service took). */
export const SLOW_LOG_MS = 2500;
/** Lines made ahead at the same time. */
export const PRELOAD_AT_ONCE = 6;

/** v0.106.1: the longest part of a line sent to the speech service at once (the route takes 600; forSpeech can
 *  lengthen a line a little, "reps" -> "repetitions"). */
export const PART_CHARS = 400;

/** A line in parts of at most `max` characters: whole sentences packed together, a sentence too long split at commas,
 *  then at spaces. One part for a line that fits. */
export function splitLine(text: string, max = PART_CHARS): string[] {
  const t = text.trim().replace(/\s+/g, " ");
  if (t.length <= max) return t ? [t] : [];
  const pieces: string[] = [];
  const cut = (s: string, sep: RegExp) => s.split(sep).filter(Boolean);
  for (const sentence of cut(t, /(?<=[.!?…])\s+/)) {
    if (sentence.length <= max) { pieces.push(sentence); continue; }
    for (const clause of cut(sentence, /(?<=[,;:])\s+/)) {
      if (clause.length <= max) { pieces.push(clause); continue; }
      let cur = "";
      for (const w of clause.split(" ")) {
        if (cur && cur.length + 1 + w.length > max) { pieces.push(cur); cur = ""; }
        cur = cur ? `${cur} ${w}` : w.slice(0, max);
      }
      if (cur) pieces.push(cur);
    }
  }
  const parts: string[] = [];
  for (const p of pieces) {
    const last = parts[parts.length - 1];
    if (last !== undefined && last.length + 1 + p.length <= max) parts[parts.length - 1] = `${last} ${p}`;
    else parts.push(p);
  }
  return parts;
}

export type Player = { play(onStart: () => void, onEnd: () => void): void; stop(): void };
export type NaturalDeps = {
  /** The audio for one line (a playable URL), or null if it can't be had. */
  fetchAudio: (text: string, signal: AbortSignal) => Promise<string | null>;
  /** A player for that URL at the given speed. */
  player: (url: string, rate: number, text?: string) => Player;
  fallback: VoiceEngine;
  rate: () => number;
  enabled: () => boolean;
  log?: (what: string) => void;
};

/** v0.108.3 (run A-66952209, the owner: "it flip-flopped between the two voices"): the speech service refused every
 *  line it hadn't made before (OpenAI: out of credits), so lines made earlier played in Marin and every new one in the
 *  browser's voice, line by line. After `DOWN_AFTER` failed fetches in a row the natural voice is off for the rest of
 *  the page: every line, made before or not, in the browser's voice, one voice throughout. */
export const DOWN_AFTER = 3;

export class NaturalEngine implements VoiceEngine {
  private cache = new Map<string, Promise<string | null>>();
  private fails = 0;
  private down = false;
  /** The natural voice gave up for this page (the speech service kept refusing). */
  isDown(): boolean { return this.down; }
  private token = 0;
  private playing: Player | null = null;

  constructor(private d: NaturalDeps) {}

  private waiting: string[] = [];
  private inFlight = 0;

  /** Fetches lines ahead so they play without a wait. v0.42.4: a few at a time (`PRELOAD_AT_ONCE`), so a long list
   *  doesn't hold up the lines being said now. */
  preload(texts: string[]) {
    if (!this.d.enabled() || this.down) return;
    for (const t of texts.flatMap((x) => splitLine(x))) if (!this.cache.has(t) && !this.waiting.includes(t)) this.waiting.push(t);
    this.pump();
  }

  private pump() {
    if (this.down) { this.waiting = []; return; }
    while (this.inFlight < PRELOAD_AT_ONCE && this.waiting.length) {
      const t = this.waiting.shift()!;
      if (this.cache.has(t)) continue;
      this.inFlight++;
      this.audioFor(t).finally(() => { this.inFlight--; this.pump(); });
    }
  }

  private audioFor(text: string): Promise<string | null> {
    let p = this.cache.get(text);
    if (!p) {
      const ac = new AbortController();
      const timer = setTimeout(() => ac.abort(), FETCH_TIMEOUT_MS * 4); // a preload may take longer than a live line
      p = this.d.fetchAudio(text, ac.signal).catch(() => null).finally(() => clearTimeout(timer));
      // A failed fetch is forgotten, so the line is tried again next time.
      p.then((url) => {
        if (url) { this.fails = 0; return; }
        this.cache.delete(text);
        if (++this.fails >= DOWN_AFTER && !this.down) {
          this.down = true;
          this.waiting = [];
          this.d.log?.(`natural voice off for this session: ${this.fails} lines refused in a row; the browser voice says every line from now on`);
        }
      });
      this.cache.set(text, p);
    }
    return p;
  }

  private cancels = 0;

  speak(text: string, onEnd: () => void, onStart?: () => void, limit?: StartLimit): void {
    if (!this.d.enabled() || this.down) { this.d.fallback.speak(text, onEnd, onStart); return; }
    const parts = splitLine(text);
    if (parts.length <= 1) { this.speakOne(parts[0] ?? text, onEnd, onStart, limit); return; }
    // v0.106.1: a long line in parts, all fetched now, played one after another; cancel() stops the rest.
    for (const p of parts) this.audioFor(p);
    const cancels = this.cancels;
    const next = (i: number) => {
      if (cancels !== this.cancels) return;
      this.speakOne(parts[i], () => (i + 1 < parts.length ? next(i + 1) : onEnd()), i === 0 ? onStart : undefined, i === 0 ? limit : undefined);
    };
    next(0);
  }

  private speakOne(text: string, onEnd: () => void, onStart?: () => void, limit?: StartLimit): void {
    const token = ++this.token;
    const asked = Date.now();
    const cached = this.cache.has(text);
    let settled = false;
    const late = limit !== undefined && limit.withinMs < giveUpAfter(text);
    const timer = setTimeout(() => {
      if (settled || token !== this.token) return;
      settled = true;
      const waited = Date.now() - asked;
      if (late) { this.d.log?.(`natural voice: audio not ready within ${limit!.withinMs} ms, line skipped (too late)`); limit!.onLate(waited); return; }
      this.d.log?.(`natural voice slow (no audio after ${waited} ms): line skipped`);
      onEnd();
    }, late ? limit!.withinMs : giveUpAfter(text));
    this.audioFor(text).then((url) => {
      clearTimeout(timer);
      const took = Date.now() - asked;
      if (!cached && took > SLOW_LOG_MS && url) this.d.log?.(`natural voice took ${took} ms`);
      if (settled || token !== this.token) return; // cancelled, or given up on
      settled = true;
      if (!url || this.down) {
        if (limit && took > limit.withinMs) { this.d.log?.("natural voice failed, too late for the browser voice: line skipped"); limit.onLate(took); return; }
        if (!this.down) this.d.log?.("natural voice failed: browser voice");
        this.d.fallback.speak(text, onEnd, onStart);
        return;
      }
      const pl = this.d.player(url, this.d.rate(), text);
      this.playing = pl;
      pl.play(() => onStart?.(), () => { if (this.playing === pl) this.playing = null; onEnd(); });
    });
  }

  cancel(): void {
    this.cancels++;
    this.token++;
    this.playing?.stop();
    this.playing = null;
    this.d.fallback.cancel();
  }
}
