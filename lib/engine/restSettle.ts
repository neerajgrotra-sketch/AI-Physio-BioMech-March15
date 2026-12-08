// ============================================================
// lib/engine/restSettle.ts — the arm's resting place follows the patient (v0.71.0, pure)
// ============================================================
// Run A-8A613FCB (the owner: "all controls we put in place broke"): the resting baseline was taken with the arm
// hanging (0-6°), so the finish line sat at 33°, but between reps the patient rested the arm at 45-50°. It never
// came back below finish, so the rep machine stayed in "lowering" for the rest of the set, and everything that only
// runs between reps (phase ready) stopped: the wrong-arm call, the other arm's resting place (three false isolation
// failures), the lift-path check (side raises counted) and the rebase.
//
// After a judged rep, an arm that settles still (within `SETTLE_BAND` for `SETTLE_MS`) above the finish line but
// well below the target is where this patient rests now: the finish and start lines move up to it (never down, never
// above `MAX_REST_DEG`, and only while the target stays `MIN_TARGET_GAP` above the start), so the machine sees it as
// back at rest and the next rep starts from there. Arm exercises only. Used by useInferenceLoop and the replay.
// Tested by restSettle.test.ts.
// ============================================================

export const SETTLE_MS = 1500;
export const SETTLE_BAND = 6;
/** A resting arm (hand on the lap, the desk) reads under this; higher is a pause on the way down, not rest. */
export const MAX_REST_DEG = 60;
export const FINISH_ABOVE_REST = 6;
export const START_ABOVE_REST = 15;
export const MIN_TARGET_GAP = 20;

export type Lines = { startThreshold: number; targetThreshold: number; finishThreshold: number };
export type Settled = { rest: number; finish: number; start: number; was: { finish: number; start: number } };

export class RestSettle {
  private since: number | null = null;
  private lo = Infinity;
  private hi = -Infinity;

  reset() { this.since = null; this.lo = Infinity; this.hi = -Infinity; }

  /** Feed one frame. Returns the new lines when the arm has settled at a new resting place (the caller applies them). */
  update(nowMs: number, phase: string, value: number | null, p: Lines): Settled | null {
    if (phase !== "lowering" || value === null || value <= p.finishThreshold || value > MAX_REST_DEG + SETTLE_BAND) {
      this.reset();
      return null;
    }
    const lo = Math.min(this.lo, value), hi = Math.max(this.hi, value);
    if (this.since === null || hi - lo > SETTLE_BAND) {
      this.since = nowMs; this.lo = value; this.hi = value;
      return null;
    }
    this.lo = lo; this.hi = hi;
    if (nowMs - this.since < SETTLE_MS) return null;
    const rest = Math.round(((lo + hi) / 2) * 10) / 10;
    this.reset();
    if (rest > MAX_REST_DEG) return null;
    const finish = Math.round((rest + FINISH_ABOVE_REST) * 10) / 10;
    const start = Math.max(p.startThreshold, Math.round((rest + START_ABOVE_REST) * 10) / 10);
    if (finish <= p.finishThreshold || start + MIN_TARGET_GAP > p.targetThreshold) return null;
    return { rest, finish, start, was: { finish: p.finishThreshold, start: p.startThreshold } };
  }
}

/** Puts the settled lines on the prescription (in place, like the side bends' eased targets). */
export function applySettled(p: Lines, s: Settled) {
  p.finishThreshold = s.finish;
  p.startThreshold = s.start;
}
