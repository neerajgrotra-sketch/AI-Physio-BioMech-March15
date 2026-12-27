// ============================================================
// lib/exercises/movements/shoulderFlexion.ts
// ============================================================
// Arm Raise: the arm lifted forward, in front of the body, and held.
// Everything the app knows about this movement lives here (docs/NEW_EXERCISE.md, step 1). It was the
// `shoulder_flexion` entry of lib/exercises/rulebook.ts; the rulebook is now built from these files.
// ============================================================

import type { MovementDef } from "./types";
import { ONE, ALL, BOTH, height, holdW, balance, isolation, unevenArms, all3, straightArm } from "./shared";
import { heightPhrase } from "@/lib/coaching/plainHeight";
import { armCaption, armDrive, armDriveLeft } from "./guide";
import { liftCaption } from "@/lib/coaching/plainHeight";

export const shoulderFlexion: MovementDef = {
  movement: "shoulder_flexion",
  kind: "rep",
  camera: { view: "side", physioPicksView: true, posture: "prescribed", coverage: "upper_body", reach: "arm_up_forward", centered: false, seatedNote: null },
  group: "upper",
  struggle: true,
  name: "Arm Raise",
  slugs: { right: "shoulder_flexion_right", left: "shoulder_flexion_left", both: "shoulder_flexion_bilateral", alternating: "shoulder_flexion_alternating" },
  // The owner's request (27 Dec): one arm, then the other. Starts on the right, as the one-arm raises are usually done.
  alternate: {
    first: "right",
    describe: (s) => `Lift your ${s} arm forward and up to shoulder height, hold, then lower slowly.`,
    switchLine: (to) => `Now your ${to} arm.`,
  },
  metric: { right: "rightArmElevationDeg", left: "leftArmElevationDeg", both: "bilateralArmElevationDeg" },
  coach: "forward",
  calibration: { kind: "arm", reach: "forward" },
  direction: { must: "forward", wrong: "out_to_side" },
  faults: [
    { id: "out_to_side", watch: "out_to_side", miss: "failed_form", sides: ALL,
      detect: "the arm's plane through mid-range (liftPath pathVerdict), and at the top past the plane limit (planeLimit)" },
    { id: "bent_elbow", watch: "bent_elbow", miss: "failed_straight_arm", sides: ALL, detect: "the elbow reads bent (rightElbowBent / leftElbowBent)" },
    { id: "other_arm", watch: "other_arm", miss: "failed_isolation", sides: ONE, detect: "the other arm's elevation past its rest + maxOppositeArmElevationDeg (35)" },
    { id: "uneven_arms", watch: "uneven_arms", miss: "failed_bilateral_participation", sides: BOTH, detect: "one arm lagging the other (getBilateralParticipationOk)" },
    { id: "trunk_lean", watch: "trunk_lean", miss: "failed_balance", sides: ALL, detect: "torso lean past its rest + allowance (maxTorsoLeanDeg 18); v0.135.0: at the target, the body upright (lib/interpreter/upright.ts: shoulders tilted at most uprightTiltDeg, sideways lean at most uprightLeanDeg; a form fault, the hold waits, missed as failed_balance)" },
    { id: "short_hold", watch: "short_hold", miss: "failed_hold", sides: ALL, detect: "lowered before the hold was done" },
    { id: "shoulder_hiking", watch: "shoulder_hiking", miss: null, sides: ALL, detect: "watched by the AI in words only" },
    { id: "rushing", watch: "rushing", miss: null, sides: ALL, detect: "coached on the way down (repCoach slower), never a miss" },
  ],
  cues: {
    pathFirst: all3("That's out to the side. Lower your arm, and lift it forward, in front of you."),
    pathAgain: all3("Still out to the side. Reach straight towards the screen, as if pointing at me."),
    plane: all3("Bring your arm in front of you."),
    together: "Lift both arms together.",
  },
  misses: {
    failed_height: height, failed_hold: holdW, failed_balance: balance, failed_isolation: isolation,
    failed_form: { from: "code", text: { right: "Raise your arm in front of you, not out to the side.", left: "Raise your arm in front of you, not out to the side.", both: "Raise your arm in front of you, not out to the side." } },
    failed_straight_arm: straightArm,
    failed_bilateral_participation: unevenArms,
  },
  review: { angles: { kind: "arm", how: "forward", feature: "ArmElevationDeg" }, missWords: { failed_form: "out to the side" }, clinical: { failed_form: "deviation from the sagittal plane (abduction compensation)" } },
  brief: { stretch: "height", precaution: { key: "shoulder_flexion", features: ["rightArmElevationDeg", "leftArmElevationDeg"] } },
  names: { clinical: "Shoulder Flexion", region: "Shoulder", specKey: "shoulder_flexion", libraryName: "Active forward arm raise", tips: { failed_form: "Lift your arm straight in front of you, not out to the side." }, rows: ["clean", "bent_elbow", "too_low", "hold", "pair", "trunk_lean", "shoulder_hitch"] },
  ai: { explain: { failed_height: "did not lift the arm as high as the target", failed_form: "lifted the arm out to the side instead of forward, in front of the body" },
    targetLine: (slug, target) => {
      const h = target === null ? null : `Say the target height as "${heightPhrase(target)}" (never in degrees).`;
      if (slug !== "shoulder_flexion_alternating") return h;
      return `Arm raises with the right and left arm in turn: it starts with the right arm and switches after each attempt; Leena says "Now your left arm" or "Now your right arm".${h ? ` ${h}` : ""}`;
    } },
  measure: { angle: "arm", restDeg: 0, norms: "flexion" },
  guide: { figure: "forward", yaw: "orbit", alwaysSeated: false, followFacing: false,
    drive: armDrive("ArmElevationDeg"), driveLeft: armDriveLeft("ArmElevationDeg"),
    caption: armCaption(false, { lift: liftCaption }) },
};
