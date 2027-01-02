// ============================================================
// lib/voice/libraryEngine.ts — the recorded voice (v0.173.0)
// ============================================================
// A voice engine that plays the library's recorded clips (lib/voice/library.ts) and hands every line it can't say
// whole to the next engine (the natural voice if a clinic pays for it, else the browser's own voice). Countdowns are
// played a beat a second from recorded words (`beatAt`, no voice delay to allow for: the files start at once).
// Lines it couldn't say are logged once each, so the library can be grown from real sessions. The browser parts (the
// audio player, the clock) are passed in, so it is tested without a browser (libraryEngine.test.ts).
// ============================================================

import type { StartLimit, VoiceEngine } from "./director";
import type { Player } from "./naturalEngine";
import { countdownBeats, beatAt } from "./countdown";
import { hashOf, planLine } from "./library";

export type LibraryDeps = {
  /** Whether this hash was recorded (false until the manifest has loaded, or when the library is off). */
  has: (hash: string) => boolean;
  /** The clip's URL. */
  url: (hash: string) => string;
  player: (url: string, rate: number, text?: string) => Player;
  fallback: VoiceEngine;
  rate: () => number;
  /** Timers (window.setTimeout in the browser). */
  later: (f: () => void, ms: number) => unknown;
  clear: (h: unknown) => void;
  log?: (what: string) => void;
};

export class LibraryEngine implements VoiceEngine {
  private cancels = 0;
  private playing = new Set<Player>();
  private timers: unknown[] = [];
  private missed = new Set<string>();
  private said = 0;
  private handed = 0;

  constructor(private d: LibraryDeps) {}

  /** Lines said from the library and lines handed on, this page. */
  counts() { return { recorded: this.said, handed: this.handed }; }

  speak(text: string, onEnd: () => void, onStart?: () => void, limit?: StartLimit): void {
    const beats = countdownBeats(text);
    if (beats && beats.every((b) => this.d.has(hashOf(b)))) { this.said++; this.countdown(beats, text, onEnd, onStart); return; }
    const plan = beats ? null : planLine(text, this.d.has);
    if (!plan) {
      this.handed++;
      const k = hashOf(text);
      if (!this.missed.has(k)) { this.missed.add(k); this.d.log?.(`recorded voice: not recorded, said by the other voice: "${text}"`); }
      this.d.fallback.speak(text, onEnd, onStart, limit);
      return;
    }
    this.said++;
    const cancels = this.cancels;
    const next = (i: number) => {
      if (cancels !== this.cancels) return;
      const pl = this.d.player(this.d.url(plan[i]), this.d.rate(), plan.length === 1 ? text : undefined);
      this.playing.add(pl);
      pl.play(() => { if (i === 0) onStart?.(); }, () => {
        this.playing.delete(pl);
        if (cancels !== this.cancels) return;
        if (i + 1 < plan.length) next(i + 1); else onEnd();
      });
    };
    next(0);
  }

  /** "Hold", then each number on its own second (the last falls just before the hold's end, as countdown.ts says). */
  private countdown(beats: string[], text: string, onEnd: () => void, onStart?: () => void) {
    const cancels = this.cancels;
    let left = beats.length;
    const done = () => { if (cancels === this.cancels && --left === 0) onEnd(); };
    beats.forEach((b, k) => {
      const go = () => {
        if (cancels !== this.cancels) return;
        const pl = this.d.player(this.d.url(hashOf(b)), this.d.rate(), k === 0 ? text : undefined);
        this.playing.add(pl);
        pl.play(() => { if (k === 0) onStart?.(); }, () => { this.playing.delete(pl); done(); });
      };
      if (k === 0) go(); else this.timers.push(this.d.later(go, beatAt(k, 0, beats.length - 1)));
    });
  }

  cancel(): void {
    this.cancels++;
    this.timers.forEach((h) => this.d.clear(h));
    this.timers = [];
    this.playing.forEach((p) => p.stop());
    this.playing.clear();
    this.d.fallback.cancel();
  }
}
