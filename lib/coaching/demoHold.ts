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

export function demoHeldByMovement(o: {
  recentlyActive: boolean;
  firstShowing: boolean;
  metric: number | null | undefined;
  opposite?: number | null;
  startThreshold: number | null | undefined;
  wrongArm: boolean;
  wrongWay: boolean;
}): boolean {
  if (o.wrongArm || o.wrongWay) return true;
  if (!o.recentlyActive || o.firstShowing) return false;
  const start = o.startThreshold ?? 0;
  const line = start * DEMO_HOLD_SHARE;
  const up = (v: number | null | undefined) => typeof v === "number" && v >= line;
  return start <= 0 || up(o.metric) || up(o.opposite);
}
