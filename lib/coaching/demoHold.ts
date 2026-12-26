// ============================================================
// lib/coaching/demoHold.ts
// ============================================================
// v0.151.0 (the run on 2026-12-23, Both Arms Raise): Leena's figure stood still for 90 s while she kept saying "lift
// both arms" and the patient waited for her to show it. The demonstration waits while the patient is moving (so it
// doesn't re-demonstrate over a lift), and "moving" was any change over 1.5° between two frames: the tracking's own
// wobble with the arms at rest (18-31°, start line 38°) held it the whole time. It played only when the patient got up
// and walked out of view. Now a movement holds the demonstration only while it is a real try: an arm at or past the
// start line, or a wrong arm or wrong way being corrected.
// ============================================================

/** A share of the start line an arm must reach before its movement holds the demonstration. */
export const DEMO_HOLD_SHARE = 0.85;
/** v0.154.0: for exercises judged on fixed angles (no resting calibration), a try must be this share of the way
 *  from the start line to the target. */
export const DEMO_HOLD_PAST_START = 0.35;

// v0.154.0 (the run on 2026-12-26, Sit to Stand): Leena kept starting to get up from her chair and sinking back for a
// minute while the patient sat and waited; she stood up only once the patient did. Sitting reads 90-113 on the stand
// score and its start line is 100, so the patient at rest was over 85% of the start line on every frame, and each
// frame restarted her demonstration. Exercises without a resting calibration (sit to stand, knee straightening, side
// bends) have fixed start lines close to rest, so a try there must be a good way past the start line.

export function demoHeldByMovement(o: {
  recentlyActive: boolean;
  firstShowing: boolean;
  metric: number | null | undefined;
  opposite?: number | null;
  startThreshold: number | null | undefined;
  wrongArm: boolean;
  wrongWay: boolean;
  /** The exercise's target, and whether its lines are fixed angles (calibration kind "none"). */
  target?: number | null;
  fixedLines?: boolean;
}): boolean {
  if (o.wrongArm || o.wrongWay) return true;
  if (!o.recentlyActive || o.firstShowing) return false;
  const start = o.startThreshold ?? 0;
  const target = o.target ?? 0;
  const line = o.fixedLines && target > start ? start + DEMO_HOLD_PAST_START * (target - start) : start * DEMO_HOLD_SHARE;
  const up = (v: number | null | undefined) => typeof v === "number" && v >= line;
  return start <= 0 || up(o.metric) || up(o.opposite);
}
