// ============================================================
// lib/interpreter/restEstimate.ts
// ============================================================
// Where the OTHER arm rests, for the isolation check (movementInterpreter)
// and the wrong-arm call (RepCoach). One rule for both:
//   - learned only while waiting between reps (the caller decides);
//   - moves slowly, a share of the gap each frame (about 3 s to settle), in
//     BOTH directions, so a brief glitch can't drag it;
//   - ignores readings more than REST_TRACK_DEG above it, so a lifted arm
//     never becomes the "rest".
// History: v0.6.0 averaged 10% a frame, so a slow lift was followed and the
// wrong arm never called; v0.6.1 followed DOWN quickly, so a camera dip
// (the left arm read 10° for a moment, run A-A4D8281D) dragged the rest
// down and the resting arm then looked lifted: every hold failed isolation
// and "That's your left arm" repeated. Tested by restEstimate.test.ts.
// ============================================================

export const REST_TRACK_DEG = 10;
export const REST_TAU_MS = 3000;

/** The next rest estimate after one reading; `share` 0..1 of the gap to move. */
export function nextRest(rest: number | null, value: number | null | undefined, share: number): number | null {
  if (value === null || value === undefined || !Number.isFinite(value)) return rest;
  if (rest === null) return value;
  if (value - rest > REST_TRACK_DEG) return rest;
  return rest + (value - rest) * Math.max(0, Math.min(1, share));
}

/** The share for a time step (ms), for callers that know the frame time. */
export const restShareFor = (dtMs: number, tauMs: number = REST_TAU_MS) => Math.max(0, Math.min(1, dtMs / tauMs));

/** The share per frame at about 30 frames a second (for per-frame callers). */
export const REST_SHARE_PER_FRAME = restShareFor(1000 / 30);

// The settle time per-frame callers use (the isolation check). The session
// sets it from the Coach Lab settings (setRestSettleMs); tests use the default.
let perFrameShare = REST_SHARE_PER_FRAME;
export function setRestSettleMs(tauMs: number): void {
  perFrameShare = restShareFor(1000 / 30, Math.max(100, tauMs));
}
export const restSharePerFrame = () => perFrameShare;

// ------------------------------------------------------------
// A new resting place (v0.19.1, run A-121F5771)
// ------------------------------------------------------------
// Readings more than REST_TRACK_DEG above the rest are ignored, so a lifted arm
// never becomes the rest. But when the patient really moves their resting hand
// (onto the armrest, further up the thigh) the reading stays up for good, and
// the old rest made the resting arm look lifted: in run A-121F5771 the right
// arm's rest stayed near 2° after it settled at about 30°, so "That's your right
// arm" was called and two left-arm reps failed "keep the other arm still".
// Now a reading that stays STEADY (within RESETTLE_STEADY_DEG) for RESETTLE_MS,
// no more than RESETTLE_MAX_DEG above the rest (a lifted arm is far higher), is
// taken as the new rest. Only while waiting between reps, like the rest itself.
export const RESETTLE_MS = 4000;
export const RESETTLE_STEADY_DEG = 6;
export const RESETTLE_MAX_DEG = 45;
export type Resettle = { v: number; ms: number } | null;

/** The candidate new rest after one reading `dtMs` later; `adopt` when it has held long enough. */
export function nextResettle(c: Resettle, rest: number | null, value: number | null | undefined, dtMs: number): { c: Resettle; adopt: number | null } {
  if (value === null || value === undefined || !Number.isFinite(value) || rest === null) return { c: null, adopt: null };
  const gap = value - rest;
  if (gap <= REST_TRACK_DEG || gap > RESETTLE_MAX_DEG) return { c: null, adopt: null };
  if (!c || Math.abs(value - c.v) > RESETTLE_STEADY_DEG) return { c: { v: value, ms: 0 }, adopt: null };
  const next = { v: c.v + (value - c.v) * 0.1, ms: c.ms + Math.max(0, dtMs) };
  return next.ms >= RESETTLE_MS ? { c: null, adopt: next.v } : { c: next, adopt: null };
}
