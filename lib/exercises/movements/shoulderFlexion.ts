// ============================================================
// lib/exercises/movements/shoulderFlexion.ts
// ============================================================
// Arm Raise: the arm lifted forward, in front of the body, and held.
// Everything the app knows about this movement lives here (docs/NEW_EXERCISE.md, step 1). It was the
// `shoulder_flexion` entry of lib/exercises/rulebook.ts; the rulebook is now built from these files.
// ============================================================

import type { MovementDef } from "./types";
import { works, unreliable, ONE_LIMB, BOTH_MOVE, FROM_HANGING, NOT_GRADED } from "./behaviourHelpers";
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
  // Engine step 1 (docs/EXERCISE_AUDIT.md): what the coach does for it; behaviours.test.ts holds this to the code.
  behaviours: {
    one: { demo: works("live"), turn: works("live", "walks round the patient"), wrongSide: works("live"), bothTogether: ONE_LIMB,
      gesture: works("live"), restFirst: FROM_HANGING, graded: works("live"), camera: works("live", "side on") },
    both: { demo: works("live"), turn: works("live", "walks round the patient"), wrongSide: BOTH_MOVE, bothTogether: works("live", "one arm only"),
      gesture: works("live"), restFirst: FROM_HANGING, graded: works("live"),
      camera: unreliable("live", "side on, the far arm hides behind the body") },
    alternating: { demo: works("live"), turn: works("live", "walks round the patient"), wrongSide: works("tests", "the side in turn"), bothTogether: ONE_LIMB,
      gesture: works("live"), restFirst: FROM_HANGING, graded: works("recordings", "v0.171.0: judged only, the side in turn keeps its own target; Test 004's 90% rep counted partial"), camera: works("live", "side on") },
  },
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
  // Step 5: the alternating raise's template (supabase/migrations/20270104000000_arm_raise_alternating.sql was written
  // from these values). The one-arm and both-arms templates came before the generator and are kept as they are.
  templates: (side) => side !== "alternating" ? null : {
    slug: "shoulder_flexion_alternating", clinical_name: "Shoulder Flexion — Alternating", display_name: "Arm Raise Right and Left",
    exercise_type: "shoulder_flexion",
    description: "Face the screen, standing or sitting. Raise your right arm forward and up, elbow straight, hold, and lower it slowly. Then your left arm. Right and left in turn.",
    clinical_objective: "Improve shoulder flexion range of motion and strength in both shoulders, one at a time.",
    default_reps: 6, default_hold_ms: 2000, default_rest_ms: 1000, target_metric_degrees: 70, bilateral: true,
    coaching_strings: {
      intro: "We will raise one arm, then the other, in turn. Start with your right arm, forward, in front of you.",
      lift: "Raise your arm forward, elbow straight.",
      hold: ["Hold it there.", "Hold there.", "Stay there.", "Good, hold.", "Keep it up."],
      lower: "Lower slowly.",
      success_first: "Good work.",
      success_rotating: ["Good.", "That is it.", "Well done.", "Keep it up.", "Nice work."],
      correction_height: "Lift a little higher.",
      correction_hold: "Hold for the full duration.",
      correction_balance: "Keep your posture steady.",
      correction_isolation: "Keep the other arm still.",
      exercise_complete: "Good work on that set.",
    },
    measurement_spec: { primary_metric: "rightArmElevationDeg / leftArmElevationDeg, alternating",
      key_landmarks: ["right_shoulder", "right_elbow", "right_wrist", "left_shoulder", "left_elbow", "left_wrist"],
      threshold_degrees: 70, bilateral_check: false, confidence_minimum: 0.7 },
    plane_of_motion: "sagittal", laterality: "alternating", coaching_persona: "encouraging", coaching_focus: "balanced",
    rom_start_degrees: 0, rom_norm_degrees: 160, rom_max_degrees: 180, rom_acceptable_min: 110,
    patient_position: "either", camera_position: "front", rom_unit: "degrees", required_coverage: "upper_body",
  },
  guide: { figure: "forward", yaw: "orbit", alwaysSeated: false, followFacing: false,
    drive: armDrive("ArmElevationDeg"), driveLeft: armDriveLeft("ArmElevationDeg"),
    caption: armCaption(false, { lift: liftCaption }) },
};
