// ============================================================
// lib/exercises/movements/miniSquat.ts
// ============================================================
// Mini Squat (clinical: Partial Squat): standing, side on to the camera, both knees bend a little (about 45°), the hips
// go down and back, held, then back up tall (docs/NEW_EXERCISE.md, item 6.3; the owner's investor demo, lower body
// batch, 2 Jan 2027). Measured as knee flexion: 180 minus each knee's interior angle (hip-knee-ankle), both knees
// averaged (`kneeFlexionDeg`), 0 standing straight. Fixed lines. Leena's figure is a move made as data
// (lib/pose/library/mini-squat.json), no drawing of its own.
// ============================================================

import type { MovementDef } from "./types";
import { works, unreliable, missing, BOTH_MOVE, STAYS_SIDE_ON } from "./behaviourHelpers";
import { BOTH, height, holdW, balance } from "./shared";
import { guideHelpers } from "./guide";
const { clamp, holdWords } = guideHelpers;

const flex = (a: number | null | undefined) => (a === null || a === undefined ? null : 180 - a);
/** Both knees averaged; one knee alone when the other isn't seen. */
const kneesFlex = (r: number | null | undefined, l: number | null | undefined) => {
  const v = [flex(r), flex(l)].filter((x): x is number => x !== null);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
};

export const miniSquat: MovementDef = {
  movement: "mini_squat",
  kind: "rep",
  camera: { view: "side", physioPicksView: false, posture: "standing", coverage: "full_body", reach: "squat", centered: true,
    seatedNote: "Standing only: hold on to a chair back or a counter for balance." },
  group: "lower",
  struggle: true,
  // Engine step 1 (docs/EXERCISE_AUDIT.md): what the coach does for it; behaviours.test.ts holds this to the code.
  behaviours: {
    both: { demo: works("tests", "new in v0.174.0: Leena's figure is the mini-squat move"), turn: STAYS_SIDE_ON, wrongSide: BOTH_MOVE,
      bothTogether: missing("side on, the far knee is behind the near one: one knee lagging isn't judged"),
      gesture: works("tests", "leaning far forward at the bottom: chest up, with the head shake"), restFirst: missing("it starts standing; a patient already bent isn't asked to stand tall first"),
      graded: works("tests", "how far the knees bend, against the target"),
      camera: unreliable("tests", "side on; not yet seen live") },
  },
  name: "Mini Squat",
  slugs: { both: "mini_squat" },
  metric: { both: "kneeFlexionDeg" },
  coach: "squat",
  calibration: { kind: "none" },
  direction: null,
  faults: [
    { id: "too_shallow", watch: null, miss: "failed_height", sides: BOTH, detect: "the knees bend less than the target (knee flexion, 180 - hip-knee-ankle, both averaged)" },
    { id: "trunk_lean", watch: "trunk_lean", miss: "failed_balance", sides: BOTH, detect: "leaning far forward to get down: torso lean past its rest + allowance (maxTorsoLeanDeg 45)" },
    { id: "short_hold", watch: "short_hold", miss: "failed_hold", sides: BOTH, detect: "stood up before the hold was done" },
    { id: "rushing", watch: "rushing", miss: null, sides: BOTH, detect: "coached on the way up (repCoach slower), never a miss" },
  ],
  cues: {
    higher: "Bend your knees a little more, if it's comfortable.",
    slower: "Good. Try standing back up a little more slowly.",
    down: "And stand back up tall, slowly.",
    upright: "Keep your chest up, and sit back rather than leaning forward.",
  },
  misses: { failed_height: height, failed_hold: holdW, failed_balance: balance },
  review: { angles: { kind: "knee" }, missWords: { failed_height: "knees not bent enough", failed_balance: "leaned too far forward" },
    clinical: { failed_height: "incomplete knee flexion (short of target)", failed_balance: "excessive trunk flexion (compensation)" } },
  brief: { stretch: null, precaution: null },
  names: { clinical: "Partial Squat", region: "Knee", specKey: "mini_squat", libraryName: "Mini squat",
    tips: { failed_height: "Sit back a little, as if onto a high stool, bending both knees." },
    rows: ["clean", "too_low", "hold", "trunk_lean"] },
  ai: { explain: { failed_height: "did not bend the knees as far as the target", failed_balance: "leaned the chest far forward instead of sitting back" },
    targetLine: () => `A mini squat: standing tall, feet hip-width apart, both knees bend a little as the hips sit back (as if onto a high stool), held, then stand back up tall. Say it as "bend your knees and sit back a little" (never in degrees, never deep, never push past comfort). Holding a chair back for balance is fine and safe.` },
  measure: { angle: "knee_flexion", restDeg: 0, norms: null },
  readings: {
    kneeFlexionDeg: { read: (f) => kneesFlex(f.kneeAngleRight, f.kneeAngleLeft), features: ["kneeAngleRight", "kneeAngleLeft"] },
  },
  // Fixed lines: standing straight reads 0-10. A rep starts at 40% of the target and finishes back under 30% of it.
  prescribe: (i) => {
    const tgt = i.romTarget ?? i.romAcceptableMin ?? 45;
    const finish = Math.round(Math.max(15, 0.3 * tgt) * 10) / 10;
    const start = Math.round(Math.max(finish + 8, 0.45 * tgt) * 10) / 10;
    return {
      id: "mini_squat",
      name: i.displayName,
      category: "lower_body",
      template: "raise_hold_lower",
      runtimeStatus: "active",
      side: "both",
      posture: "standing",
      description: "Stand tall, feet hip-width apart. Bend both knees and sit back a little, hold, then stand back up tall.",
      repTarget: i.reps,
      startThreshold: start,
      targetThreshold: tgt,
      finishThreshold: finish,
      target: { metric: "kneeFlexionDeg", label: "mini squat", targetValue: i.romNorm ?? 60, tolerance: 10 },
      hold: i.hold,
      tempo: { label: "slow and controlled" },
      qualityLimits: { maxTorsoLeanDeg: 45 },
      coaching: i.coaching,
      framing: {
        intent: "Measure both knees' bend (hip, knee, ankle) from the side.",
        landmarks: { critical: ["right_hip", "right_knee", "right_ankle"], supporting: ["left_hip", "left_knee", "left_ankle", "nose"], reference: [] },
        confidenceThresholds: { critical: 0.5, supporting: 0.35 },
        requiredCoverage: "full_body",
        peakMovementZone: "hip_level",
        requiredStartPosture: "standing",
        bilateralSymmetryRequired: false,
        angleGuidance: "Side on to the camera, so the knees' bend is seen.",
        measurementRisk: "Facing the camera, the knees come towards the lens and the bend is hard to read.",
      },
      ...i.extra,
    } as ReturnType<NonNullable<MovementDef["prescribe"]>>;
  },
  words: {
    requirement: () => "Stand tall, bend both knees and sit back a little. Hold, then stand back up tall.",
    position: "Side on to the camera, standing tall, your whole body in view. Hold on to a chair back if you need to.",
    proper: () => "partial squat",
    properShort: "partial squat",
    how: () => "Bend both knees and sit back a little, as if onto a high stool.",
    demo: { first: "Bend your knees, and sit back a little.", repeat: "Like this. Knees bend, chest up.", top: "And hold.", down: "And stand back up tall." },
  },
  templates: (side) => {
    if (side !== "both") return null;
    return {
      slug: "mini_squat", clinical_name: "Partial Squat — Bilateral", display_name: "Mini Squat", exercise_type: "mini_squat",
      description: "Stand tall, side on to the screen, feet hip-width apart, holding a chair back if you need to. Bend both knees and sit back a little, as if onto a high stool, hold, then stand back up tall.",
      clinical_objective: "Improve knee and hip strength and control for standing, stairs and getting up from a chair.",
      default_reps: 8, default_hold_ms: 2000, default_rest_ms: 1000, target_metric_degrees: 45, bilateral: true,
      coaching_strings: {
        intro: "Stand tall, then bend your knees and sit back a little.",
        lift: "Bend your knees, chest up.",
        hold: ["Hold it there.", "Chest up, and hold.", "Stay there.", "Good, hold."],
        lower: "Stand back up tall, slowly.",
        success_first: "Good work.",
        success_rotating: ["Good.", "That is it.", "Well done.", "Nice and steady.", "Nice work."],
        correction_height: "Bend your knees a little more, sitting back.",
        correction_hold: "Stay down for the whole count.",
        correction_balance: "Keep your chest up, and sit back rather than leaning forward.",
        exercise_complete: "Good work on that set.",
      },
      measurement_spec: { primary_metric: "kneeFlexionDeg", key_landmarks: ["right_hip", "right_knee", "right_ankle", "left_hip", "left_knee", "left_ankle"],
        threshold_degrees: 45, bilateral_check: false, confidence_minimum: 0.5 },
      plane_of_motion: "sagittal", laterality: "bilateral", coaching_persona: "encouraging", coaching_focus: "balanced",
      rom_start_degrees: 0, rom_norm_degrees: 60, rom_max_degrees: 90, rom_acceptable_min: 40,
      patient_position: "standing", camera_position: "side", rom_unit: "degrees", required_coverage: "full_body",
    };
  },
  guide: { figure: "squat", yaw: { one: 90, both: 90 }, alwaysSeated: false, followFacing: true,
    // The patient's knees during a rep (0..1 of the way to the target), else the demonstration.
    drive: (g) => g.active && g.metric !== null ? clamp(0, 1, g.metric / Math.max(1, g.target)) : g.t,
    driveLeft: () => undefined,
    caption: (g) => g.phase === "holding" || g.phase === "top" ? holdWords(g, "Hold it there")
      : g.phase === "lowering" ? "Stand back up slowly"
      : g.phase === "lifting" ? (g.metric !== null && g.metric < g.target ? "Bend a little more…" : "That's it")
      : "Bend your knees, sit back" },
};
