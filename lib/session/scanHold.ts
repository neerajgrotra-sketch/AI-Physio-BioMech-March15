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
/** v0.167.1: the curl's version: an arm resting bent on the lap reads as a curl already under way (the owner's Test 001). */
export const REST_FIRST_ARM_LINE = "Before we start, let your arm hang straight down by your side.";
/** Whether the stall watch needs the limb moving to let rest-first go: the curl (an arm left bent on the lap stays
 *  put); not the knee, whose patients hold a straight leg still while trying (A-C6F01AAD). */
export function restNeedsMove(metric: string): boolean {
  return /ElbowFlexionDeg$/.test(metric);
}
/** How recently a rest seen while held still counts when the reps open, for a metric. */
export function restRecentMs(metric: string): number {
  return /ElbowFlexionDeg$/.test(metric) ? RECENT_REST_ARM_MS : RECENT_REST_MS;
}
/** The rest-first line for a metric. */
export function restFirstLine(metric: string): string {
  return /ElbowFlexionDeg$/.test(metric) ? REST_FIRST_ARM_LINE : REST_FIRST_LINE;
}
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

/** Metrics that must be seen at rest before a rep can start. v0.167.1: the curl too: an arm resting bent on the lap
 *  (elbow about 70°, past the 40° start line) counted a rep without moving and cut the exercise's intro. */
export function restFirstApplies(metric: string): boolean {
  return /KneeExtensionDeg$|ElbowFlexionDeg$/.test(metric);
}

/**
 * Rest first: armed while the reps are held (or the rule restarts with a new exercise), cleared by one reading below
 * the start line. `update` returns true while a rep may not start.
 */
/** v0.109.1: a knee seen at rest this recently before the reps opened has just started a real lift (the reps open
 *  when the patient starts the movement during the coach's words), so it isn't asked to rest first. */
export const RECENT_REST_MS = 1200;
/** v0.167.1: the curl's: a curl is quick, and a patient seen with the arm down while the coach still talked may be
 *  half way up again when the words end (A-0CE95CA1-1: down at 69 s, the words ended at 71 s, a real curl). */
export const RECENT_REST_ARM_MS = 5000;
/** v0.167.1: the stall watch may let rest-first go only while the limb moves this much within MOVING_MS: an arm
 *  resting bent on the lap stays put, and isn't a patient trying (Test 001: it was let go after 15 s and counted). */
export const MOVING_DEG = 10;
export const MOVING_MS = 3000;

export class RestFirst {
  private need = true;
  private since: number | null = null;
  private restAt: number | null = null;
  private wasHeld = false;
  private recent: Array<{ t: number; v: number }> = [];

  /** A new exercise. */
  reset() { this.need = true; this.since = null; this.restAt = null; this.wasHeld = false; this.recent = []; }

  /** Whether the limb has moved more than MOVING_DEG in the last MOVING_MS (an arm left bent on the lap hasn't). */
  moving(): boolean {
    if (this.recent.length < 2) return false;
    let lo = Infinity, hi = -Infinity;
    for (const r of this.recent) { lo = Math.min(lo, r.v); hi = Math.max(hi, r.v); }
    return hi - lo > MOVING_DEG;
  }

  update(nowMs: number, held: boolean, metric: number | null, start: number, applies: boolean, recentMs = RECENT_REST_MS): boolean {
    if (!applies) { this.need = false; this.since = null; return false; }
    if (metric !== null && Number.isFinite(metric)) this.recent.push({ t: nowMs, v: metric });
    while (this.recent.length && nowMs - this.recent[0].t > MOVING_MS) this.recent.shift();
    const atRest = metric !== null && Number.isFinite(metric) && metric < start;
    if (held) {
      if (atRest) this.restAt = nowMs;
      this.wasHeld = true; this.need = true; this.since = null; return true;
    }
    if (this.wasHeld) {
      this.wasHeld = false;
      if (this.restAt !== null && nowMs - this.restAt <= recentMs) this.need = false;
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
