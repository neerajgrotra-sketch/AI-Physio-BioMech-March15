// ============================================================
// lib/coaching/peakHold.ts
// ============================================================
// v0.167.3 (Test 003, the owner: "neither she corrected when wrong arm was lifted"): in a one-arm curl, filmed side on,
// the far arm is hidden while it hangs and flickers in and out of view while it curls (seen for a frame or two, then
// lost, A-628E9F97-2). Its highest reading over the last `windowMs` stands for it, so a curl of the wrong arm reads as
// one steady lift instead of flickers too short to call. Pure. peakHold.test.ts.
// ============================================================

export class PeakHold {
  private seen: { t: number; v: number }[] = [];
  constructor(private windowMs: number) {}
  /** Add this frame's reading (null: not seen) and get the highest one within the window, or null. */
  push(t: number, v: number | null): number | null {
    if (v !== null && Number.isFinite(v)) this.seen.push({ t, v });
    while (this.seen.length && t - this.seen[0].t > this.windowMs) this.seen.shift();
    return this.seen.length ? Math.max(...this.seen.map((s) => s.v)) : null;
  }
  reset() { this.seen = []; }
}

/** How long the far arm's highest reading stands, and the curl past which it counts as curling: the elbow bent at
 *  least FAR_CURL_DEG with the hand up near the shoulder (its wrist no more than FAR_DROP_MAX torso lengths below it).
 *  Bend alone isn't enough: seated, a hand resting on the lap reads 80-126° bent side on (Test 001, A-7A5054F8-2), but
 *  its wrist stays 0.42 and more below the shoulder; the left curls in Test 003 (A-628E9F97-2) came to 0.33 and less. */
export const FAR_ARM_HOLD_MS = 1500;
export const FAR_CURL_DEG = 60;
export const FAR_DROP_MAX = 0.35;

type ArmFeats = { rightElbowAngleDeg?: number | null; leftElbowAngleDeg?: number | null; rightWristDrop?: number | null; leftWristDrop?: number | null };
/** The other arm's elbow flexion (180 - its interior angle) when its hand is up near the shoulder, else null (not seen,
 *  or hanging or resting low). */
export function farElbowFlexion(f: ArmFeats | null | undefined, side: "right" | "left" | string | undefined): number | null {
  const left = side !== "left";
  const a = left ? f?.leftElbowAngleDeg : f?.rightElbowAngleDeg;
  const drop = left ? f?.leftWristDrop : f?.rightWristDrop;
  if (typeof a !== "number" || typeof drop !== "number" || drop > FAR_DROP_MAX) return null;
  return 180 - a;
}

/** v0.168.0 (Test 004, the owner: no correction when the wrong leg was lifted): a one-leg straighten, side on. The far
 *  knee's reading copies the near one (both read straight together, v0.155.0), so the far leg alone counts only while
 *  the exercising knee is down: the other knee at least FAR_LEG_UP_DEG with this one at most FAR_LEG_DOWN_DEG, for most
 *  (FAR_LEG_SHARE) of the last FAR_LEG_WINDOW_MS (the far knee flickers out of view as it lifts). Over the twelve one-leg
 *  recordings it calls the two real wrong-leg lifts (Test 004 at 23 s, A-80B599BE-9 at 47 s) and nothing else. */
export const FAR_LEG_UP_DEG = 115;
export const FAR_LEG_DOWN_DEG = 110;
export const FAR_LEG_WINDOW_MS = 2000;
export const FAR_LEG_SHARE = 0.6;
export class FarLegWatch {
  private seen: { t: number; up: boolean }[] = [];
  /** v0.170.0: the lines, so a Knee Raise can use it with hip flexion (0 standing, 90 thigh level; KNEE_RAISE_*). */
  constructor(private upDeg = FAR_LEG_UP_DEG, private downDeg = FAR_LEG_DOWN_DEG) {}
  /** This frame's knee angles (interior, 180 straight; null when not seen); 1 while the far leg is up alone, else 0. */
  push(t: number, exercising: number | null, other: number | null): number {
    if (exercising !== null && other !== null) this.seen.push({ t, up: other >= this.upDeg && exercising <= this.downDeg });
    while (this.seen.length && t - this.seen[0].t > FAR_LEG_WINDOW_MS) this.seen.shift();
    if (this.seen.length < 5) return 0;
    return this.seen.filter((s) => s.up).length / this.seen.length >= FAR_LEG_SHARE ? 1 : 0;
  }
  reset() { this.seen = []; }
}

/** v0.170.0 (Test 004, Left Knee Raise: the right knee raised to 81-95° four times with the left leg down, and nothing
 *  was said): a Knee Raise's far leg comes out from behind the body when it lifts. Called when its hip flexion is at
 *  least KNEE_RAISE_UP_DEG while the exercising one is at most KNEE_RAISE_DOWN_DEG (normal reps: the far leg read no
 *  more than 27° with the exercising leg down). */
export const KNEE_RAISE_UP_DEG = 50;
export const KNEE_RAISE_DOWN_DEG = 25;
/** Hip flexion from the hip's interior angle (hipFlexion.ts reads it the same way). */
export const hipFlex = (a: number | null | undefined): number | null => (a === null || a === undefined ? null : 180 - a);

/** v0.169.0 (Test 005: "that's your left arm" just after the first right curl, with the left arm down): side on, the far
 *  arm's reading curls along with the near arm, and the hold carried that into the moment the near arm came down. The
 *  far arm is held only while the exercising arm is down (below the start line); while it curls the hold is cleared. */
export function farCurlHeld(hold: PeakHold, t: number, near: number | null, start: number, far: number | null): number | null {
  if (near !== null && near >= start) { hold.reset(); return null; }
  return hold.push(t, far);
}

/** v0.171.0 (Test 005, Both Legs Straight: the left straightened to 152-157° while the right sagged to 109-126°, and
 *  nothing was said; the old check wanted the lower leg under the start line, 105°). One leg only: of the frames in the
 *  last ONE_LEG_WINDOW_MS with both knees read, at least ONE_LEG_SHARE have one knee at least ONE_LEG_UP past the start
 *  line, the other at least ONE_LEG_GAP lower and no more than ONE_LEG_LOW past the start line. */
export const ONE_LEG_UP = 35;
export const ONE_LEG_GAP = 30;
export const ONE_LEG_LOW = 20;
export const ONE_LEG_WINDOW_MS = 1200;
export const ONE_LEG_SHARE = 0.7;
export class OneLegWatch {
  private seen: { t: number; ok: boolean }[] = [];
  push(t: number, right: number | null, left: number | null, start: number): boolean {
    if (right !== null && left !== null) {
      const hi = Math.max(right, left), lo = Math.min(right, left);
      this.seen.push({ t, ok: hi >= start + ONE_LEG_UP && hi - lo >= ONE_LEG_GAP && lo <= start + ONE_LEG_LOW });
    }
    while (this.seen.length && t - this.seen[0].t > ONE_LEG_WINDOW_MS) this.seen.shift();
    return this.seen.length >= 4 && this.seen.filter((s) => s.ok).length / this.seen.length >= ONE_LEG_SHARE;
  }
  reset() { this.seen = []; }
}
