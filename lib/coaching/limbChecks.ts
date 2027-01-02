// ============================================================
// lib/coaching/limbChecks.ts
// ============================================================
// Which of the rep coach's checks run for an exercise, worked out once from its movement file, for the session screen
// to run and for the behaviour contract (lib/exercises/behaviours.ts) to check. Until the engine's step 1 this was
// worked out inline in SessionRunner, by movement name, so nothing could say which exercise had which check (the owner's
// Test 003: the curl had no wrong-arm check and nobody knew). Pure. limbChecks.test.ts.
// ============================================================

import { movementOf, ruleFor } from "@/lib/exercises/rulebook";
import { SHAKE_TAGS } from "@/lib/coach/nudge";

/** How the other limb is read for "that's your other arm/leg": the other arm's height going forward or out to the
 *  side, the other knee's angle, or (a one-arm curl side on) the far hand curled up near the shoulder. */
export type OppositeKind = "arm_forward" | "arm_side" | "knee" | "far_curl" | "knee_raise" | "cross_knee";

export type CoachChecks = {
  /** The other limb, on one-side and alternating exercises; null when it isn't judged. */
  opposite: OppositeKind | null;
  /** The other limb is the far one, side on: only its moving alone is called, never "both up" (repCoach). */
  oppositeHidden: boolean;
  /** Both-sides exercises: one side up while the other stays down ("Lift both arms together"). */
  oneSideOnly: "arms" | "knees" | null;
  /** A side bend leaning the other way. */
  wrongWay: boolean;
  /** Going the wrong way: a forward raise out to the side, a side bend without the reaching arm over. */
  plane: "sideways" | "bend_arm" | null;
  /** Arm raises: the elbow bent, and the body leaning or the shoulders tilted. */
  straightArm: boolean;
  upright: boolean;
  /** v0.168.0, Sit to Stand: sitting all the way down between stands (repCoach sitCheck). */
  sitBetween: boolean;
};

/** The checks for an exercise; `side` is the prescription's side (an alternating exercise judges the side in turn). */
export function coachChecks(slug: string | null | undefined, side: string | null | undefined): CoachChecks {
  const rule = ruleFor(slug), mv = movementOf(slug);
  const must = rule?.direction?.must ?? null;
  const arm = must === "forward" || must === "out_to_side";
  const both = side === "both";
  const oneSide = side === "right" || side === "left";
  const opposite: OppositeKind | null = both || !rule ? null
    : must === "forward" ? "arm_forward" : must === "out_to_side" ? "arm_side"
    : mv === "knee_extension" ? "knee"
    : mv === "elbow_flexion" && oneSide ? "far_curl"
    : mv === "hip_flexion" && oneSide ? "knee_raise"
    : mv === "elbow_to_knee" && oneSide ? "cross_knee"
    : null;
  return {
    opposite,
    oppositeHidden: !both && (mv === "knee_extension" || opposite === "far_curl" || opposite === "knee_raise"),
    oneSideOnly: !both ? null : arm ? "arms" : mv === "knee_extension" ? "knees" : null,
    wrongWay: mv === "standing_side_bend" && !both,
    plane: must === "forward" ? "sideways" : mv === "standing_side_bend" ? "bend_arm" : null,
    straightArm: arm,
    // v0.174.0: the mini squat's chest up (leaning far forward at the bottom).
    upright: arm || mv === "mini_squat" || mv === "elbow_to_knee",
    sitBetween: mv === "sit_to_stand",
  };
}

/** The faults she shakes her head at (lib/coach/nudge.ts SHAKE_TAGS) that this exercise's checks can raise. */
export function shakeFaults(c: CoachChecks): string[] {
  const t: string[] = [];
  if (c.opposite) t.push("wrongArm");
  if (c.opposite && !c.oppositeHidden) t.push("otherUp");
  if (c.wrongWay) t.push("wrongWay");
  if (c.plane) t.push("plane");
  if (c.straightArm) t.push("straight");
  if (c.oneSideOnly) t.push("both");
  if (c.upright) t.push("upright");
  if (c.plane || c.straightArm) t.push("held");
  if (c.sitBetween) t.push("sitDown");   // a wrong way up still held is named again, with a shake
  return t.filter((x) => SHAKE_TAGS.has(x));
}
