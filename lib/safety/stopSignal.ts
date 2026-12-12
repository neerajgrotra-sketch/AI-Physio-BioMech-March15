// ============================================================
// lib/safety/stopSignal.ts
// ============================================================
// The stop signal (docs/LEENA.md S4, BACKLOG.md "A stop signal"): arms crossed over the chest, held, as a way for a
// patient to say "stop" without talking. It must never go off on real sessions (stopSignal.test.ts runs it over every
// pulled recording), and catch real crossed arms (a Library capture). Live since v0.83.0 behind Coach Lab
// `stopSignalOn` (off by default): it pauses and the stop check confirms (lib/conductor/goals/stop.ts); off, log only.
//
// Crossed (one frame, facing the camera): both shoulders and elbows seen, both wrists seen (looser: a crossed wrist is
// half hidden), all inside the picture; each wrist past the body's middle onto the OTHER side by `PAST_MID` shoulder
// widths (by the anatomical labels, so a mirrored picture reads the same); both wrists at chest height (`BAND_TOP` above
// to `BAND_BOTTOM` below the shoulders); both elbows below the shoulders. Hands clasped in the middle, on the lap, a hand
// on the other shoulder alone, or arms hanging don't count. Held `HOLD_MS` 1.5 s (gaps up to `GAP_MS` forgiven).
// Geometry in true image proportions. Pure.
// ============================================================

import type { LandmarkName, PoseFrame } from "@/lib/types/pose";

export const MIN_SCORE = 0.5;        // shoulders and elbows
export const WRIST_SCORE = 0.3;      // wrists (half hidden when crossed)
export const PAST_MID = 0.2;         // each wrist past the middle onto the other side, in shoulder widths
export const BAND_TOP = 0.15;        // wrists no higher than this above the shoulders (shoulder widths)
export const BAND_BOTTOM = 1.25;     // and no lower than this below them (the lap is further down)
export const ELBOW_BELOW = 0.25;     // elbows at least this far below the shoulders
export const MIN_SW = 0.05;          // shoulders at least this wide (picture heights): facing the camera, not tiny
export const HOLD_MS = 1500;
export const GAP_MS = 250;

type P = { x: number; y: number };

export type CrossRead = {
  crossed: boolean;
  /** How far the LESS crossed wrist is past the middle, in shoulder widths (negative: on its own side). */
  past: number | null;
};

/** One frame: are the arms crossed over the chest? */
export function crossRead(f: PoseFrame | null): CrossRead {
  const none: CrossRead = { crossed: false, past: null };
  if (!f?.personDetected) return none;
  const ar = f.sourceWidth && f.sourceHeight ? f.sourceWidth / f.sourceHeight : 16 / 9;
  const pt = (n: LandmarkName, min: number): P | null => {
    const l = f.landmarks[n];
    if (!l || (l.score ?? 1) < min || l.x < 0 || l.x > 1 || l.y < 0 || l.y > 1) return null;
    return { x: l.x * ar, y: l.y };
  };
  const ls = pt("left_shoulder", MIN_SCORE), rs = pt("right_shoulder", MIN_SCORE);
  const le = pt("left_elbow", MIN_SCORE), re = pt("right_elbow", MIN_SCORE);
  const lw = pt("left_wrist", WRIST_SCORE), rw = pt("right_wrist", WRIST_SCORE);
  if (!ls || !rs || !le || !re || !lw || !rw) return none;
  const ux = ls.x - rs.x, uy = ls.y - rs.y;
  const sw = Math.hypot(ux, uy);
  if (sw < MIN_SW) return none;
  const mid = { x: (ls.x + rs.x) / 2, y: (ls.y + rs.y) / 2 };
  // Along the shoulder line, in shoulder widths: + toward the left shoulder, - toward the right.
  const along = (p: P) => ((p.x - mid.x) * ux + (p.y - mid.y) * uy) / (sw * sw);
  // Down the body (perpendicular, toward the hips side), in shoulder widths. The sign is taken so "down" is +y.
  let dx = -uy, dy = ux;
  if (dy < 0) { dx = -dx; dy = -dy; }
  const down = (p: P) => ((p.x - mid.x) * dx + (p.y - mid.y) * dy) / (sw * sw);
  const past = Math.min(-along(lw), along(rw));
  const inBand = (p: P) => down(p) >= -BAND_TOP && down(p) <= BAND_BOTTOM;
  const crossed = past >= PAST_MID && inBand(lw) && inBand(rw) && down(le) >= ELBOW_BELOW && down(re) >= ELBOW_BELOW;
  return { crossed, past };
}

export type StopEvent = { at: number; since: number };

/** Crossed arms held `HOLD_MS`. Fires once per crossing; uncross to arm it again. */
export class StopSignalWatch {
  private since: number | null = null;
  private lastCrossed = -Infinity;
  private fired = false;

  reset(): void {
    this.since = null;
    this.lastCrossed = -Infinity;
    this.fired = false;
  }

  /** The time the arms have been crossed, ms (0 when not). */
  heldMs(now: number): number {
    return this.since === null ? 0 : now - this.since;
  }

  update(f: PoseFrame | null, now: number): StopEvent | null {
    const c = crossRead(f).crossed;
    if (c) {
      if (this.since === null || now - this.lastCrossed > GAP_MS) {
        this.since = now;
        this.fired = false;
      }
      this.lastCrossed = now;
      if (!this.fired && now - this.since >= HOLD_MS) {
        this.fired = true;
        return { at: now, since: this.since };
      }
    } else if (now - this.lastCrossed > GAP_MS) {
      this.since = null;
      this.fired = false;
    }
    return null;
  }
}
