// ============================================================
// lib/exercises/movements/elbowFlexion.ts
// ============================================================
// Bicep Curl: standing (or sitting tall with the arm hanging), side on to the camera, the elbow by the side, the hand
// curled up towards the shoulder, held, lowered all the way. The first movement added after the streamlining
// (docs/NEW_EXERCISE.md, the owner's pilot, 27 Dec). Measured as elbow flexion: 180 minus the elbow's interior angle
// (`rightElbowFlexionDeg`, lib/interpreter/movementInterpreter.ts), 0 with the arm straight, so a curl rises like every
// other lift. Fixed lines (no resting calibration: a hanging arm reads about 0-15), one arm at a time.
// ============================================================

import type { MovementDef } from "./types";
import { ONE, height, holdW, balance } from "./shared";
import { guideHelpers } from "./guide";
const { clamp, holdWords } = guideHelpers;

export const elbowFlexion: MovementDef = {
  movement: "elbow_flexion",
  kind: "rep",
  camera: { view: "side", physioPicksView: false, posture: "prescribed", coverage: "upper_body", reach: "curl", centered: false, seatedNote: null },
  group: "upper",
  struggle: true,
  name: "Bicep Curl",
  slugs: { right: "elbow_flexion_right", left: "elbow_flexion_left" },
  metric: { right: "rightElbowFlexionDeg", left: "leftElbowFlexionDeg" },
  coach: "curl",
  calibration: { kind: "none" },
  direction: null,
  faults: [
    { id: "too_low", watch: null, miss: "failed_height", sides: ONE, detect: "the elbow bends less than the target (elbow flexion, 180 - the elbow's interior angle)" },
    { id: "trunk_lean", watch: "trunk_lean", miss: "failed_balance", sides: ONE, detect: "the body swinging: torso lean past its rest + allowance (maxTorsoLeanDeg 15)" },
    { id: "short_hold", watch: "short_hold", miss: "failed_hold", sides: ONE, detect: "lowered before the hold was done" },
    { id: "elbow_forward", watch: null, miss: null, sides: ONE, detect: "the upper arm swinging forward: watched by the AI in words only" },
    { id: "rushing", watch: "rushing", miss: null, sides: ONE, detect: "coached on the way down (repCoach slower), never a miss" },
  ],
  cues: {
    higher: "Curl it up a little more, towards your shoulder.",
    slower: "Good. Try lowering it a little more slowly.",
    down: "And lower it slowly, all the way down.",
  },
  misses: { failed_height: height, failed_hold: holdW, failed_balance: balance },
  review: { angles: { kind: "elbow" }, missWords: { failed_height: "not curled far enough", failed_balance: "swung the body" },
    clinical: { failed_height: "incomplete elbow flexion (short of target)", failed_balance: "trunk swing (momentum instead of elbow flexion)" } },
  brief: { stretch: null, precaution: null },
  names: { clinical: "Elbow Flexion", region: "Elbow", specKey: "elbow_flexion", libraryName: "Bicep curl",
    tips: { failed_height: "Curl your hand all the way up towards your shoulder, keeping your elbow by your side." },
    rows: ["clean", "too_low", "hold", "trunk_lean"] },
  ai: { explain: { failed_height: "did not curl the hand up as far as the target", failed_balance: "swung the body to lift instead of bending only the elbow" },
    targetLine: () => `A bicep curl: the elbow stays by the side and the hand curls up towards the shoulder, held, then lowered all the way. Say it as "curl your hand up towards your shoulder" (never in degrees, never push past comfort). No weight unless the physio prescribed one.` },
  measure: { angle: "elbow", restDeg: 0, norms: null },
  guide: { figure: "curl", yaw: { one: 90, both: 90 }, alwaysSeated: false, followFacing: true,
    // The patient's elbow during a rep, else from straight (0) to the target.
    drive: (g) => g.active && g.metric !== null ? clamp(0, 160, g.metric) : g.t * g.target,
    driveLeft: () => undefined,
    caption: (g) => g.phase === "holding" || g.phase === "top" ? holdWords(g, "Hold it there")
      : g.phase === "lowering" ? "Lower slowly, all the way"
      : g.phase === "lifting" ? (g.metric !== null && g.metric < g.target ? "Curl higher…" : "That's it")
      : `Curl your ${g.side === "left" ? "left" : "right"} hand up` },
};
