// ============================================================
// lib/session/noCountWatch.ts
// ============================================================
// v0.155.0, when tries keep not counting (the owner after the run on 2026-12-27: "we also need to figure out how can we
// manage these kinds of situation where coach is not able to accept the exercise and user keep trying. It does not
// reflect well."). In Left Leg Straighten the patient tried for four and a half minutes: about 60 tries missed and 4
// counted, while Leena repeated "Try to straighten your leg a little more" and the owner ended the session. The struggle
// rule (lib/coaching/struggle.ts) only sees a lift that stalls for 2.5 s; these tries were a second each, so it fired
// twice. The see watch (seeWatch.ts) only sees the tracker losing the body; here it saw it fine.
//
// The watch counts the misses since the last counted rep, and the time the reps were open (placed, not held, not
// paused) since then. One tip at `tipMisses` (slow down, go as far as is comfortable and hold); then, at `skipMisses`
// with `skipOpenMs` open, or at `hardMisses` with `HARD_OPEN_MS` open (a burst of quick misses), a skip: Leena says it's
// fine, leaves the exercise and (where the clinic allows) tries it once more at the end, through the same path as the see
// watch's skip. A counted rep starts the count again. Whether the patient can't or the camera can't read it, the
// words don't blame either; the physio's report says which tries were made and how close they came. Pure.
// noCountWatch.test.ts.
// ============================================================

export type NoCountTune = { tipMisses: number; skipMisses: number; skipOpenMs: number; hardMisses: number };
export const NO_COUNT_DEFAULTS: NoCountTune = { tipMisses: 5, skipMisses: 8, skipOpenMs: 75000, hardMisses: 15 };
/** A burst of quick misses still needs this long open before a skip. */
export const HARD_OPEN_MS = 40000;

export type NoCountEvent =
  | { kind: "tip"; misses: number; line: string }
  | { kind: "skip"; misses: number; openMs: number; best: number | null; target: number | null };

export const NO_COUNT_TIP = "Let's slow it right down. Go as far as you comfortably can, and hold it there for me.";
export const noCountSkipLine = (name: string, retry: boolean) =>
  `That's alright, we've given ${name} a good try. ` +
  (retry ? "Let's leave it for now, and come back to it at the end." : "Let's leave it there and move on. I'll let your physio know how it went.");
export const noCountRetryLine = (name: string) => `Before we finish, let's give ${name} one more go. Nice and steady.`;

export class NoCountWatch {
  private tune: NoCountTune;
  private misses = 0;
  private openMs = 0;
  private lastT: number | null = null;
  private tipped = false;
  private skipped = false;
  private best: number | null = null;

  constructor(tune: Partial<NoCountTune> = {}) { this.tune = { ...NO_COUNT_DEFAULTS, ...tune }; }

  reset(tune?: Partial<NoCountTune>) {
    if (tune) this.tune = { ...NO_COUNT_DEFAULTS, ...tune };
    this.misses = 0; this.openMs = 0; this.lastT = null; this.tipped = false; this.skipped = false; this.best = null;
  }

  get missCount() { return this.misses; }
  get open() { return this.openMs; }

  /** One frame. `active`: the reps are open (placed, not held, not paused). `metric`/`target`: for the physio's note. */
  update(i: { t: number; active: boolean; completed: boolean; failed: boolean; metric?: number | null; target?: number | null }): NoCountEvent[] {
    const dt = this.lastT === null ? 0 : Math.max(0, Math.min(1000, i.t - this.lastT));
    this.lastT = i.t;
    if (this.skipped) return [];
    if (i.active) this.openMs += dt;
    if (i.metric !== null && i.metric !== undefined && Number.isFinite(i.metric) && i.active) this.best = Math.max(this.best ?? -Infinity, i.metric);
    if (i.completed) { this.misses = 0; this.openMs = 0; this.best = null; return []; }
    if (!i.failed) return [];
    this.misses += 1;
    const out: NoCountEvent[] = [];
    const t = this.tune;
    if ((this.misses >= t.skipMisses && this.openMs >= t.skipOpenMs) || (this.misses >= t.hardMisses && this.openMs >= HARD_OPEN_MS)) {
      this.skipped = true;
      out.push({ kind: "skip", misses: this.misses, openMs: Math.round(this.openMs), best: this.best === null ? null : Math.round(this.best), target: i.target ?? null });
    } else if (!this.tipped && t.tipMisses > 0 && this.misses >= t.tipMisses) {
      this.tipped = true;
      out.push({ kind: "tip", misses: this.misses, line: NO_COUNT_TIP });
    }
    return out;
  }
}
