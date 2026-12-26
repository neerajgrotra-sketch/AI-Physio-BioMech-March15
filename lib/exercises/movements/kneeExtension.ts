// ============================================================
// lib/exercises/movements/kneeExtension.ts
// ============================================================
// Knee Straightening: seated, the knee straightened all the way and held.
// Everything the app knows about this movement lives here (docs/NEW_EXERCISE.md, step 1). It was the
// `knee_extension` entry of lib/exercises/rulebook.ts; the rulebook is now built from these files.
// ============================================================

import type { MovementDef } from "./types";
import { ALL, BOTH, height, holdW, balance, unevenLegs } from "./shared";
import { targetPhrase } from "@/lib/coaching/plainHeight";

export const kneeExtension: MovementDef = {
  movement: "knee_extension",
  kind: "rep",
  camera: { view: "side", physioPicksView: false, posture: "seated", coverage: "torso_and_hips", reach: "leg_forward", centered: false, seatedNote: null },
  group: "lower",
  struggle: true,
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
};
