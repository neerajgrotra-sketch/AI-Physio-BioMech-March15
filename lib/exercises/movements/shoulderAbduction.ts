// ============================================================
// lib/exercises/movements/shoulderAbduction.ts
// ============================================================
// Arm Out: the arm lifted out to the side, like a wing, and held.
// Everything the app knows about this movement lives here (docs/NEW_EXERCISE.md, step 1). It was the
// `shoulder_abduction` entry of lib/exercises/rulebook.ts; the rulebook is now built from these files.
// ============================================================

import type { MovementDef } from "./types";
import { works, ONE_LIMB, BOTH_MOVE, FROM_HANGING, FACES_ONLY } from "./behaviourHelpers";
import { ONE, ALL, BOTH, height, holdW, balance, isolation, unevenArms, straightArm } from "./shared";
import { heightPhrase } from "@/lib/coaching/plainHeight";
import { armCaption, armDrive, armDriveLeft } from "./guide";

export const shoulderAbduction: MovementDef = {
  movement: "shoulder_abduction",
  kind: "rep",
  camera: { view: "front", physioPicksView: false, posture: "prescribed", coverage: "upper_body", reach: "arm_up_side", centered: false, seatedNote: null },
  group: "upper",
  struggle: true,
  // Engine step 1 (docs/EXERCISE_AUDIT.md): what the coach does for it; behaviours.test.ts holds this to the code.
  behaviours: {
    one: { demo: works("live"), turn: FACES_ONLY, wrongSide: works("live"), bothTogether: ONE_LIMB,
      gesture: works("live"), restFirst: FROM_HANGING, graded: works("live"), camera: works("live", "from the front") },
    both: { demo: works("live"), turn: FACES_ONLY, wrongSide: BOTH_MOVE, bothTogether: works("live", "one arm only"),
      gesture: works("live"), restFirst: FROM_HANGING, graded: works("live"), camera: works("live", "from the front") },
  },
  name: "Arm Out",
  slugs: { right: "shoulder_abduction_right", left: "shoulder_abduction_left", both: "shoulder_abduction_bilateral" },
  metric: { right: "rightShoulderAbductionDeg", left: "leftShoulderAbductionDeg", both: "bilateralShoulderAbductionDeg" },
  coach: "side",
  calibration: { kind: "arm", reach: "side" },
  direction: { must: "out_to_side", wrong: "in_front" },
  faults: [
    { id: "in_front", watch: "in_front", miss: "failed_form", sides: ALL,
      detect: "each arm's sideways share (else plane) through 60-110° on the way up (liftPath abdVerdict; v0.121.0 judges quick lifts once past it)" },
    { id: "other_arm", watch: "other_arm", miss: "failed_isolation", sides: ONE, detect: "the other arm's abduction past its rest + maxOppositeArmElevationDeg (30)" },
    { id: "uneven_arms", watch: "uneven_arms", miss: "failed_bilateral_participation", sides: BOTH, detect: "one arm lagging the other (getBilateralParticipationOk)" },
    { id: "trunk_lean", watch: "trunk_lean", miss: "failed_balance", sides: ALL, detect: "torso lean past its rest + allowance (maxTorsoLeanDeg 15); v0.135.0: at the target, the body upright (lib/interpreter/upright.ts: shoulders tilted at most uprightTiltDeg, sideways lean at most uprightLeanDeg; a form fault, the hold waits, missed as failed_balance)" },
    { id: "short_hold", watch: "short_hold", miss: "failed_hold", sides: ALL, detect: "lowered before the hold was done" },
    // v0.123.0 (the owner: "elbow check on"): checked by the counter, as in Arm Raise.
    { id: "bent_elbow", watch: "bent_elbow", miss: "failed_straight_arm", sides: ALL, detect: "the elbow reads bent (rightElbowBent / leftElbowBent), after the direction" },
    { id: "shoulder_hiking", watch: "shoulder_hiking", miss: null, sides: ALL, detect: "watched by the AI in words only" },
    { id: "rushing", watch: "rushing", miss: null, sides: ALL, detect: "coached on the way down (repCoach slower), never a miss" },
  ],
  cues: {
    pathFirst: { right: "That's in front of you. Lower your arm, and lift it out to the side.", left: "That's in front of you. Lower your arm, and lift it out to the side.", both: "That's in front of you. Lower your arms, and lift them out to the sides." },
    pathAgain: { right: "Out to your side, like a wing, not in front.", left: "Out to your side, like a wing, not in front.", both: "Out to your sides, like wings, not in front." },
    plane: { right: "Take your arm out to the side, not in front.", left: "Take your arm out to the side, not in front.", both: "Take your arms out to the sides, not in front." },
    together: "Lift both arms together.",
  },
  misses: {
    failed_height: height, failed_hold: holdW, failed_balance: balance, failed_isolation: isolation,
    failed_form: { from: "code", text: { right: "Take your arm out to the side, not in front of you.", left: "Take your arm out to the side, not in front of you.", both: "Take your arms out to the sides, not in front of you." } },
    failed_straight_arm: straightArm,
    failed_bilateral_participation: unevenArms,
  },
  review: { angles: { kind: "arm", how: "out to side", feature: "ShoulderAbductionDeg" }, missWords: { failed_form: "in front, not out to the side" }, clinical: { failed_form: "elevation in the sagittal plane rather than the coronal plane" } },
  brief: { stretch: "height", precaution: { key: "shoulder_abduction", features: ["rightShoulderAbductionDeg", "leftShoulderAbductionDeg"] } },
  names: { clinical: "Shoulder Abduction", region: "Shoulder", specKey: "shoulder_abduction", libraryName: "Active side arm raise", tips: { failed_form: "Lift your arm out to the side, not in front of you." }, rows: ["clean", "in_front", "bent_elbow", "too_low", "hold", "pair", "trunk_lean", "shoulder_hitch"] },
  ai: { explain: { failed_height: "did not lift the arm as high as the target", failed_form: "lifted the arm forward, in front of the body, instead of out to the side" },
    targetLine: (_slug, target) => target === null ? null : `Say the target height as "${heightPhrase(target)}" (never in degrees).` },
  measure: { angle: "arm", restDeg: 0, norms: "abduction" },
  guide: { figure: "side", yaw: { one: 0, both: 0 }, alwaysSeated: false, followFacing: false,
    drive: armDrive("ShoulderAbductionDeg"), driveLeft: armDriveLeft("ShoulderAbductionDeg"),
    caption: armCaption(true, { lift: (target) => `Out to the side, ${heightPhrase(target)}` }) },
};
