// ============================================================
// lib/exercises/movements/kneeExtension.ts
// ============================================================
// Knee Straightening: seated, the knee straightened all the way and held.
// Everything the app knows about this movement lives here (docs/NEW_EXERCISE.md, step 1). It was the
// `knee_extension` entry of lib/exercises/rulebook.ts; the rulebook is now built from these files.
// ============================================================

import type { MovementDef } from "./types";
import { works, unreliable, ONE_LIMB, BOTH_MOVE, STAYS_SIDE_ON } from "./behaviourHelpers";
import { ALL, BOTH, height, holdW, balance, unevenLegs } from "./shared";
import { targetPhrase } from "@/lib/coaching/plainHeight";
import { guideHelpers } from "./guide";
const { clamp, num, holdWords } = guideHelpers;

export const kneeExtension: MovementDef = {
  movement: "knee_extension",
  kind: "rep",
  camera: { view: "side", physioPicksView: false, posture: "seated", coverage: "torso_and_hips", reach: "leg_forward", centered: false, seatedNote: null },
  group: "lower",
  struggle: true,
  // Engine step 1 (docs/EXERCISE_AUDIT.md): what the coach does for it; behaviours.test.ts holds this to the code.
  behaviours: {
    one: { demo: works("live"), turn: works("tests", "new in v0.167.3: starts facing, turns side on"),
      wrongSide: works("recordings", "v0.168.0: the far leg up while this one is down (FarLegWatch); caught in Test 004 and an earlier run, nothing called in the ten others"),
      bothTogether: ONE_LIMB, gesture: works("recordings", "with the wrong-leg call (v0.168.0)"),
      restFirst: works("live"), graded: works("live"), camera: unreliable("live", "side on, the far leg is hidden") },
    both: { demo: works("live"), turn: STAYS_SIDE_ON, wrongSide: BOTH_MOVE,
      bothTogether: works("recordings", "v0.171.0: one leg well short over a second (OneLegWatch); Test 005's one-leg try named, nothing on a clean run"),
      gesture: works("recordings", "with the one-leg call"), restFirst: works("tests"), graded: works("tests"),
      camera: unreliable("live", "side on, the far leg is hidden") },
  },
  name: "Knee Straightening",
  slugs: { right: "knee_extension_right", left: "knee_extension_left", both: "knee_extension_bilateral" },
  metric: { right: "rightKneeExtensionDeg", left: "leftKneeExtensionDeg", both: "bilateralKneeExtensionDeg" },
  coach: "knee",
  calibration: { kind: "none" },
  direction: null,
  faults: [
    { id: "knee_not_straight", watch: "knee_not_straight", miss: "failed_height", sides: ALL, detect: "the knee stops short of the target angle" },
    { id: "uneven_legs", watch: null, miss: "failed_bilateral_participation", sides: BOTH, detect: "one knee lagging the other (bothKnees)" },
    { id: "trunk_lean", watch: "trunk_lean", miss: "failed_balance", sides: ALL, detect: "torso lean past its rest + allowance (maxTorsoLeanDeg 20)" },
    { id: "short_hold", watch: "short_hold", miss: "failed_hold", sides: ALL, detect: "lowered before the hold was done" },
    { id: "rushing", watch: "rushing", miss: null, sides: ALL, detect: "coached on the way down (repCoach slower), never a miss" },
  ],
  cues: { together: "Straighten both legs together." },
  misses: { failed_height: height, failed_hold: holdW, failed_balance: balance, failed_bilateral_participation: unevenLegs },
  review: { angles: { kind: "knee" }, missWords: { failed_height: "not straight enough", failed_balance: "leaned back" }, clinical: { failed_height: "incomplete knee extension (short of target)", failed_balance: "trunk extension / loss of postural control" } },
  brief: { stretch: "straight_leg", precaution: null },
  names: { clinical: "Seated Knee Extension", region: "Knee", specKey: "knee_extension", libraryName: "Seated knee straightening", tips: { failed_height: "Try to straighten your leg a little more, if it's comfortable." }, rows: ["clean", "too_low", "hold", "pair?", "trunk_lean"] },
  ai: { explain: { failed_balance: "leaned the body back instead of sitting upright" },
    targetLine: (_slug, target) => target === null ? null : `Say the target as "${targetPhrase("kneeAngleRight", target)}" (never in degrees).` },
  measure: { angle: "knee_interior", restDeg: 90, norms: null },
  guide: { figure: "knee", yaw: { one: 90, both: 70 }, alwaysSeated: true, followFacing: true,
    // The patient's knee during a rep (each knee on its own for both), else from bent (90) to the target.
    drive: (g) => g.active && g.metric !== null ? clamp(60, 185, g.both ? (num(g.feats?.kneeAngleRight) ?? g.metric) : g.metric) : 90 + g.t * (g.target - 90),
    driveLeft: (g) => g.both && g.active && g.metric !== null ? clamp(60, 185, num(g.feats?.kneeAngleLeft) ?? g.metric) : undefined,
    caption: (g) => g.phase === "holding" || g.phase === "top" ? holdWords(g, "Hold it there")
      : g.phase === "lowering" ? "Lower slowly"
      : g.phase === "lifting" ? (g.metric !== null && g.metric < g.target ? "Straighter…" : "That's it")
      : `Straighten ${g.side === "both" ? "both knees" : `your ${g.side === "left" ? "left" : "right"} knee`}` },
};
