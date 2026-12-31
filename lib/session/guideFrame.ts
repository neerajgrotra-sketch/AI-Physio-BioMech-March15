// ============================================================
// lib/session/guideFrame.ts
// ============================================================
// What Leena's guide figure shows this frame (docs/NEW_EXERCISE.md, step 3): the figure, what drives it, the viewing
// angle it turns towards, seated or standing, and the caption. Each movement's `guide` part
// (lib/exercises/movements/guide.ts) says how; until step 3 SessionRunner worked it out inline from the exercise's
// name. Pure. guideFrame.test.ts.
// ============================================================

import { ruleFor } from "@/lib/exercises/rulebook";
import type { GuideIn, MovementGuide } from "@/lib/exercises/movements/guide";

export type GuideFrameIn = GuideIn & {
  /** The orbiting angle now (SessionRunner orbitYaw), and the demonstration's clock in seconds (null outside "ready"). */
  orbit: number;
  clockT: number | null;
  /** The patient's posture, held steady (lib/pose/postureLatch.ts). */
  seatedNow: boolean;
};

export type GuideFrame = {
  figure: MovementGuide["figure"];
  armDeg: number;
  armDegLeft: number | undefined;
  yawTarget: number;
  seated: boolean;
  followFacing: boolean;
  caption: string;
};

/** The movement's guide, or null when it has none (no guide card). */
export function guideOf(slug: string | null | undefined): MovementGuide | null {
  return ruleFor(slug)?.guide ?? null;
}

/** The viewing angle the guide turns towards: fixed per movement, or (forward raises) facing the patient to show
 *  "in front of you" when they go out to the side, side on turning to the orbit at the start of a demonstration, else
 *  the orbit. */
export function guideYaw(g: MovementGuide, o: { both: boolean; wrongPlane: boolean; clockT: number | null; orbit: number; orbitNear?: number; orbitFar?: number }): number {
  if (g.yaw !== "orbit") {
    const fixed = o.both ? g.yaw.both : g.yaw.one;
    if (o.both || fixed < TURN_MIN_FIXED) return fixed;
    return turnedYaw(fixed, o.clockT, o.orbit, o.orbitNear ?? 18, o.orbitFar ?? 62);
  }
  return o.wrongPlane ? 25
    : o.clockT !== null && o.clockT < 2 && !o.both ? 90 - (90 - o.orbit) * (o.clockT / 2)
    : o.orbit;
}

// v0.167.3 (Test 003, the owner: "coach did not rotate to show the proper extension"; the knee and the curl were fixed
// side on, so the side being used was never shown): a one-side movement seen side on turns as it is shown. Each showing
// starts nearly facing the patient (TURN_FROM_DEG), so the side that moves is plain, and turns side on (where the
// movement reads best) over the rise and into the hold; between showings and during reps it walks a little way round
// (up to TURN_SWING_DEG off side on) with the orbit's own rhythm, still when the orbit is switched off.
export const TURN_FROM_DEG = 25;
export const TURN_S = 2.8;
export const TURN_SWING_DEG = 35;
export const TURN_MIN_FIXED = 60;
const ease = (u: number) => 0.5 - 0.5 * Math.cos(Math.PI * Math.max(0, Math.min(1, u)));
export function turnedYaw(fixed: number, clockT: number | null, orbit: number, near: number, far: number): number {
  if (clockT !== null && clockT < TURN_S) return TURN_FROM_DEG + (fixed - TURN_FROM_DEG) * ease(clockT / TURN_S);
  const u = far > near ? Math.max(0, Math.min(1, (far - orbit) / (far - near))) : 0;
  return fixed - TURN_SWING_DEG * u;
}

export function guideFrame(g: MovementGuide, o: GuideFrameIn): GuideFrame {
  return {
    figure: g.figure,
    armDeg: g.drive(o),
    armDegLeft: g.driveLeft(o),
    yawTarget: guideYaw(g, o),
    seated: o.seatedNow || g.alwaysSeated,
    followFacing: g.followFacing,
    caption: g.caption(o),
  };
}
