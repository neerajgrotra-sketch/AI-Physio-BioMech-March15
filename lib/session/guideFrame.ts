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
export function guideYaw(g: MovementGuide, o: { both: boolean; wrongPlane: boolean; clockT: number | null; orbit: number }): number {
  if (g.yaw !== "orbit") return o.both ? g.yaw.both : g.yaw.one;
  return o.wrongPlane ? 25
    : o.clockT !== null && o.clockT < 2 && !o.both ? 90 - (90 - o.orbit) * (o.clockT / 2)
    : o.orbit;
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
