// ============================================================
// lib/session/scanHold.ts
// ============================================================
// v0.63.3 (run A-C6F01AAD, the owner: "she asked me to turn on my right hand side, right away started to
// calibrate, and while she was calibrating I moved my knee and it was accepted as a rep, before calibration").
// Knee exercises have no quick check, so nothing held the reps while the station's scan ran: the scan said "hold
// still", and the reps opened on the same frame. Three rules, pure, used by SessionRunner and the rep loop (and the
// replay):
//   - the reps wait while the station's scan is due, running, or about to run again after a poor scan;
//   - moving the measured joint during the scan restarts it ("keep still"), at most MAX_STILL_RESTARTS times;
//   - a knee exercise starts only from rest: the knee must be seen below the start line (bent, foot down) after the
//     reps were held, so a leg already straightened when they open never starts a rep.
// Tested by lib/session/scanHold.test.ts.
// ============================================================

/** The measured joint may wander this much during a scan before it counts as moving. */
export const STILL_DEG = 20;
/** Restarts for moving, per scan; after that the scan is taken as it is. */
export const MAX_STILL_RESTARTS = 2;
/** Said when the scan restarts because the joint moved. */
export const SCAN_STILL_LINE = "Please keep still while I scan. I'll tell you when to start.";
/** v0.80.0: the second "keep still" in one scan, worded differently (the voice won't repeat a system line within 20 s). */
export const SCAN_STILL_AGAIN_LINE = "Keep still for me, please. Just a moment longer.";
/** Said when the reps are open but the leg hasn't been seen resting yet. */
export const REST_FIRST_LINE = "Before we start, rest your foot on the floor, with your knee bent.";
/** How long the knee may stay up after the reps open before REST_FIRST_LINE is said. */
export const REST_FIRST_SAY_MS = 3000;

/** The range of the measured joint during one scan. */
export class ScanStill {
  private lo = Infinity;
  private hi = -Infinity;
  private restarts = 0;

  /** A new scan (a restart keeps the restart count). */
  start() { this.lo = Infinity; this.hi = -Infinity; }
  /** A new station: the restart count starts again. */
  reset() { this.start(); this.restarts = 0; }

  /** One reading. True when the joint has moved enough to restart the scan (and a restart is left). */
  add(v: number | null): boolean {
    if (v === null || !Number.isFinite(v)) return false;
    this.lo = Math.min(this.lo, v);
    this.hi = Math.max(this.hi, v);
    if (this.hi - this.lo <= STILL_DEG || this.restarts >= MAX_STILL_RESTARTS) return false;
    this.restarts++;
    return true;
  }

  get restartCount() { return this.restarts; }
}

/** Metrics that must be seen at rest before a rep can start. */
export function restFirstApplies(metric: string): boolean {
  return /KneeExtensionDeg$/.test(metric);
}

/**
 * Rest first: armed while the reps are held (or the rule restarts with a new exercise), cleared by one reading below
 * the start line. `update` returns true while a rep may not start.
 */
/** v0.109.1: a knee seen at rest this recently before the reps opened has just started a real lift (the reps open
 *  when the patient starts the movement during the coach's words), so it isn't asked to rest first. */
export const RECENT_REST_MS = 1200;

export class RestFirst {
  private need = true;
  private since: number | null = null;
  private restAt: number | null = null;
  private wasHeld = false;

  /** A new exercise. */
  reset() { this.need = true; this.since = null; this.restAt = null; this.wasHeld = false; }

  update(nowMs: number, held: boolean, metric: number | null, start: number, applies: boolean): boolean {
    if (!applies) { this.need = false; this.since = null; return false; }
    const atRest = metric !== null && Number.isFinite(metric) && metric < start;
    if (held) {
      if (atRest) this.restAt = nowMs;
      this.wasHeld = true; this.need = true; this.since = null; return true;
    }
    if (this.wasHeld) {
      this.wasHeld = false;
      if (this.restAt !== null && nowMs - this.restAt <= RECENT_REST_MS) this.need = false;
    }
    if (!this.need) return false;
    if (metric !== null && Number.isFinite(metric) && metric < start) { this.need = false; this.since = null; return false; }
    this.since ??= nowMs;
    return true;
  }

  /** Waiting for the leg to rest, for this long since the reps opened (null when not waiting). */
  waitingMs(nowMs: number): number | null {
    return this.need && this.since !== null ? nowMs - this.since : null;
  }
}
