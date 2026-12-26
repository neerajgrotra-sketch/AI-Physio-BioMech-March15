// ============================================================
// lib/exercises/movements/sitToStand.ts
// ============================================================
// Sit to Stand: standing up from the chair, held, then sitting back down slowly.
// Everything the app knows about this movement lives here (docs/NEW_EXERCISE.md, step 1). It was the
// `sit_to_stand` entry of lib/exercises/rulebook.ts; the rulebook is now built from these files.
// ============================================================

import type { MovementDef } from "./types";
import { BOTH, height, holdW, unevenStand } from "./shared";

export const sitToStand: MovementDef = {
  movement: "sit_to_stand",
  kind: "rep",
  camera: { view: "side", physioPicksView: false, posture: "seated", coverage: "full_body", reach: "stand_up", centered: true, seatedNote: null },
  group: "lower",
  struggle: false,
  name: "Sit to Stand",
  slugs: { both: "sit_to_stand" },
  metric: { both: "kneeToHipExtensionScore" },
  coach: "stand",
  calibration: { kind: "none" },
  direction: null,
  faults: [
    { id: "not_standing", watch: null, miss: "failed_height", sides: BOTH, detect: "not up to full standing (kneeToHipExtensionScore)" },
    { id: "uneven_legs", watch: null, miss: "failed_bilateral_participation", sides: BOTH, detect: "one knee lagging the other (bothKnees)" },
    { id: "short_hold", watch: "short_hold", miss: "failed_hold", sides: BOTH, detect: "sat down before the hold was done" },
    { id: "hands_push", watch: "hands_push", miss: null, sides: BOTH, detect: "watched by the AI in words only" },
    { id: "rushing", watch: "rushing", miss: null, sides: BOTH, detect: "coached on the way down (repCoach slower), never a miss" },
  ],
  cues: {},
  misses: { failed_height: height, failed_hold: holdW, failed_bilateral_participation: unevenStand },
  review: { angles: { kind: "knee" }, missWords: {}, clinical: { failed_balance: "trunk extension / loss of postural control" } },
  brief: { stretch: null, precaution: null },
  names: { clinical: "Sit-to-Stand", region: "Functional", specKey: "sit_to_stand", libraryName: "Sit to stand", tips: { failed_height: "Try to stand all the way up, nice and tall." }, rows: ["clean", "too_low", "hold", "trunk_lean"] },
  ai: { explain: {},
    targetLine: () => "The target is standing up fully, tall, then sitting down with control (never in degrees)." },
  measure: { angle: "posture", restDeg: 0, norms: null },
};
