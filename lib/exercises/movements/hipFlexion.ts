// ============================================================
// lib/exercises/movements/hipFlexion.ts
// ============================================================
// Knee Raise (clinical: Standing Hip Flexion): standing, side on to the camera, one knee lifted in front towards the
// chest, held, lowered (docs/NEW_EXERCISE.md, the owner's order, item 2; docs/LEENA_SKELETON.md step E: its figure is
// a move made in the move lab). Measured as hip flexion: 180 minus the hip's interior angle, shoulder-hip-knee on the
// same side (`rightHipFlexionDeg`), 0 standing straight, about 90 with the thigh level. Fixed lines, one leg at a time,
// the leg nearer the camera. Standing only for now (a seated knee raise starts at 90 and needs its own lines), and not
// yet left and right in turn (side on, the far leg's hip is hidden).
// ============================================================

import type { MovementDef } from "./types";
import { works, unreliable, missing, na, ONE_LIMB } from "./behaviourHelpers";
import { ONE, height, holdW, balance } from "./shared";
import { guideHelpers } from "./guide";
const { clamp, holdWords } = guideHelpers;

const flex = (a: number | null | undefined) => (a === null || a === undefined ? null : 180 - a);

export const hipFlexion: MovementDef = {
  movement: "hip_flexion",
  kind: "rep",
  camera: { view: "side", physioPicksView: false, posture: "standing", coverage: "full_body", reach: "leg_forward", centered: false,
    seatedNote: "Standing only for now: hold on to a chair back or a counter for balance." },
  group: "lower",
  struggle: true,
  // Engine step 1 (docs/EXERCISE_AUDIT.md): what the coach does for it; behaviours.test.ts holds this to the code.
  behaviours: {
    one: { demo: works("live"), turn: works("tests", "new in v0.167.3: starts facing, turns side on"),
      wrongSide: works("recordings", "the other knee, seen when it lifts out from behind (v0.170.0)"), bothTogether: ONE_LIMB,
      gesture: works("recordings"), restFirst: na("it starts standing, the leg down"), graded: works("tests", "run once per side"),
      camera: unreliable("live", "side on, the far leg is hidden") },
  },
  name: "Knee Raise",
  slugs: { right: "hip_flexion_right", left: "hip_flexion_left" },
  metric: { right: "rightHipFlexionDeg", left: "leftHipFlexionDeg" },
  coach: "raise",
  calibration: { kind: "none" },
  direction: null,
  faults: [
    { id: "too_low", watch: null, miss: "failed_height", sides: ONE, detect: "the thigh lifts less than the target (hip flexion, 180 - shoulder-hip-knee)" },
    { id: "trunk_lean", watch: "trunk_lean", miss: "failed_balance", sides: ONE, detect: "leaning back to lift the knee: torso lean past its rest + allowance (maxTorsoLeanDeg 15)" },
    { id: "short_hold", watch: "short_hold", miss: "failed_hold", sides: ONE, detect: "lowered before the hold was done" },
    { id: "rushing", watch: "rushing", miss: null, sides: ONE, detect: "coached on the way down (repCoach slower), never a miss" },
  ],
  cues: {
    higher: "Lift your knee a little higher, if it's comfortable.",
    slower: "Good. Try lowering your foot a little more slowly.",
    down: "And lower your foot slowly to the floor.",
  },
  misses: { failed_height: height, failed_hold: holdW, failed_balance: balance },
  review: { angles: { kind: "hip" }, missWords: { failed_height: "knee not lifted high enough", failed_balance: "leaned back" },
    clinical: { failed_height: "incomplete hip flexion (short of target)", failed_balance: "trunk extension to lift the leg (compensation)" } },
  brief: { stretch: null, precaution: null },
  names: { clinical: "Standing Hip Flexion", region: "Hip", specKey: "hip_flexion", libraryName: "Knee raise",
    tips: { failed_height: "Lift your knee up in front of you, towards your chest, keeping your body tall." },
    rows: ["clean", "too_low", "hold", "trunk_lean"] },
  ai: { explain: { failed_height: "did not lift the knee as high as the target", failed_balance: "leaned the body back to lift the knee instead of standing tall" },
    targetLine: () => `A standing knee raise: standing tall, the knee lifts up in front towards the chest (about level with the hip), held, then the foot lowers to the floor. Say it as "lift your knee up towards your chest" (never in degrees, never push past comfort). Holding a chair back for balance is fine and safe.` },
  measure: { angle: "hip", restDeg: 0, norms: null },
  readings: {
    rightHipFlexionDeg: { read: (f) => flex(f.rightHipAngleDeg), features: ["rightHipAngleDeg"] },
    leftHipFlexionDeg: { read: (f) => flex(f.leftHipAngleDeg), features: ["leftHipAngleDeg"] },
  },
  // Fixed lines: standing straight reads 0-10. A rep starts at 40% of the target and finishes back under 30% of it.
  prescribe: (i) => {
    const s = i.side === "left" ? "left" : "right";
    const tgt = i.romTarget ?? i.romAcceptableMin ?? 80;
    const finish = Math.round(Math.max(20, 0.3 * tgt) * 10) / 10;
    const start = Math.round(Math.max(finish + 10, 0.4 * tgt) * 10) / 10;
    return {
      id: `hip_flexion_${s}`,
      name: i.displayName,
      category: "lower_body",
      template: "raise_hold_lower",
      runtimeStatus: "active",
      side: s,
      posture: "standing",
      description: `Stand tall and lift your ${s} knee up in front of you towards your chest, hold, then lower your foot slowly to the floor.`,
      repTarget: i.reps,
      startThreshold: start,
      targetThreshold: tgt,
      finishThreshold: finish,
      target: { metric: s === "left" ? "leftHipFlexionDeg" : "rightHipFlexionDeg", label: "knee raise", targetValue: i.romNorm ?? 120, tolerance: 10 },
      hold: i.hold,
      tempo: { label: "slow and controlled" },
      qualityLimits: { maxTorsoLeanDeg: 15 },
      coaching: i.coaching,
      framing: {
        intent: `Measure the ${s} hip's flexion (shoulder, hip, knee) from the side.`,
        landmarks: { critical: [`${s}_shoulder`, `${s}_hip`, `${s}_knee`], supporting: [`${s}_ankle`, "nose"], reference: [] },
        confidenceThresholds: { critical: 0.5, supporting: 0.35 },
        requiredCoverage: "full_body",
        peakMovementZone: "hip_level",
        requiredStartPosture: "standing",
        bilateralSymmetryRequired: false,
        angleGuidance: `Side on, the ${s} side towards the camera, so the thigh's lift is seen.`,
        measurementRisk: "Facing the camera, the thigh comes towards the lens and the lift is hard to read.",
      },
      ...i.extra,
    } as ReturnType<NonNullable<MovementDef["prescribe"]>>;
  },
  words: {
    requirement: (s) => `Stand tall and lift your ${s === "left" ? "left" : "right"} knee up towards your chest. Hold, then lower your foot slowly.`,
    position: "Side on to the camera, standing tall, your whole body in view. Hold on to a chair back if you need to.",
    proper: (s) => `${s === "left" || s === "right" ? `${s} ` : ""}standing hip flexion`,
    properShort: "hip flexion",
    how: (s) => `Stand tall, lift your ${s === "left" ? "left" : "right"} knee towards your chest.`,
    demo: { first: "Stand tall, and lift your knee up towards your chest.", repeat: "Like this. Knee up, body tall.", top: "And hold.", down: "And lower your foot slowly." },
  },
  templates: (side) => {
    if (side !== "right" && side !== "left") return null;
    const S = side === "right" ? "Right" : "Left";
    return {
      slug: `hip_flexion_${side}`, clinical_name: `Standing Hip Flexion — Unilateral ${S}`, display_name: `${S} Knee Raise`, exercise_type: "hip_flexion",
      description: `Stand tall, side on to the screen, holding a chair back if you need to. Lift your ${side} knee up in front of you towards your chest, hold, then lower your foot slowly to the floor.`,
      clinical_objective: `Improve ${side} hip flexion range of motion and strength, and standing balance.`,
      default_reps: 8, default_hold_ms: 2000, default_rest_ms: 1000, target_metric_degrees: 80, bilateral: false,
      coaching_strings: {
        intro: `Stand tall, and lift your ${side} knee up towards your chest.`,
        lift: "Lift your knee up, body tall.",
        hold: ["Hold it there.", "Stay tall, and hold.", "Stay there.", "Good, hold."],
        lower: "Lower your foot slowly.",
        success_first: "Good work.",
        success_rotating: ["Good.", "That is it.", "Well done.", "Nice and steady.", "Nice work."],
        correction_height: "Lift your knee a little higher, towards your chest.",
        correction_hold: "Hold your knee up for the whole count.",
        correction_balance: "Stand tall, and keep your body still as the knee lifts.",
        exercise_complete: "Good work on that set.",
      },
      measurement_spec: { primary_metric: `${side}HipFlexionDeg`, key_landmarks: [`${side}_shoulder`, `${side}_hip`, `${side}_knee`],
        threshold_degrees: 80, bilateral_check: false, confidence_minimum: 0.5 },
      plane_of_motion: "sagittal", laterality: `unilateral_${side}`, coaching_persona: "encouraging", coaching_focus: "balanced",
      rom_start_degrees: 0, rom_norm_degrees: 120, rom_max_degrees: 120, rom_acceptable_min: 80,
      patient_position: "standing", camera_position: "side", rom_unit: "degrees", required_coverage: "full_body",
    };
  },
  guide: { figure: "raise", yaw: { one: 90, both: 90 }, alwaysSeated: false, followFacing: true,
    // The patient's hip during a rep, else from standing (0) to the target.
    drive: (g) => g.active && g.metric !== null ? clamp(0, 130, g.metric) : g.t * g.target,
    driveLeft: () => undefined,
    caption: (g) => g.phase === "holding" || g.phase === "top" ? holdWords(g, "Hold it there")
      : g.phase === "lowering" ? "Lower your foot slowly"
      : g.phase === "lifting" ? (g.metric !== null && g.metric < g.target ? "Knee higher…" : "That's it")
      : `Lift your ${g.side === "left" ? "left" : "right"} knee` },
};
