// ============================================================
// lib/exercises/movements/elbowToKnee.ts
// ============================================================
// Standing Elbow to Knee (clinical: Standing Cross-Body Knee Drive): standing, facing the camera, hands behind the
// head, one knee lifts up and across as the trunk turns and curls to bring the opposite elbow down to it, held, then
// back to standing tall. The full-body exercise for the investor demo (the owner, 2 Jan 2027: "a full body exercise that
// shows the upper and lower body motion together ... including hip rotation"): hip flexion with rotation, trunk
// rotation and curl, shoulders and elbows held up. Leena's figure is the move made in the move lab
// (lib/pose/library/elbow-to-knee.json, with the hip rotation added to her skeleton for it).
//
// Measured as how close the knee comes to the opposite elbow, in torso lengths (`rightKneeToLeftElbow`: the right knee
// to the left elbow), turned into a score: 0 standing tall with the hands behind the head (about 2.2 torso lengths),
// 100 about touching (0.4). An arm hanging down (the wrist below its elbow) reads far, so it can't count.
// ============================================================

import type { MovementDef } from "./types";
import { works, unreliable, missing, ONE_LIMB, FACES_ONLY } from "./behaviourHelpers";
import { ONE, ALL, height, holdW } from "./shared";
import { guideHelpers } from "./guide";
const { clamp, holdWords } = guideHelpers;

/** The gap (torso lengths) at 0 and at 100. */
export const CROSS_REST = 2.2, CROSS_TOUCH = 0.4;
/** The score for a knee-to-elbow gap: 0 standing tall, 100 about touching, up to 120. */
export const crossScore = (gap: number | null | undefined) =>
  gap === null || gap === undefined ? null : Math.round(clamp(0, 120, (100 * (CROSS_REST - gap)) / (CROSS_REST - CROSS_TOUCH)) * 10) / 10;

const name = (s: "right" | "left") => `${s} knee to your ${s === "right" ? "left" : "right"} elbow`;
const hands = "Keep your hands behind your head, elbows out wide.";

export const elbowToKnee: MovementDef = {
  movement: "elbow_to_knee",
  kind: "rep",
  camera: { view: "front", physioPicksView: false, posture: "standing", coverage: "full_body", reach: "leg_forward", centered: false,
    seatedNote: "Standing only: stand near a wall or a sturdy chair in case you need a hand for balance." },
  group: "lower",
  struggle: true,
  // Engine step 1 (docs/EXERCISE_AUDIT.md): what the coach does for it; behaviours.test.ts holds this to the code.
  behaviours: {
    one: { demo: works("tests", "new in v0.175.0: the elbow-to-knee move"), turn: FACES_ONLY,
      wrongSide: works("tests", "the other knee coming up to the other elbow"), bothTogether: ONE_LIMB,
      gesture: works("tests", "hands dropped from behind the head"), restFirst: missing("it starts standing; not checked before the first rep"),
      graded: works("tests", "how close the knee comes, against the target"), camera: unreliable("tests", "facing; not yet seen live") },
    alternating: { demo: works("tests", "new in v0.175.0: the elbow-to-knee move"), turn: FACES_ONLY,
      wrongSide: works("tests", "the side in turn"), bothTogether: ONE_LIMB,
      gesture: works("tests", "hands dropped from behind the head"), restFirst: missing("it starts standing; not checked before the first rep"),
      graded: works("tests", "judged only, the side in turn keeps its own target"), camera: unreliable("tests", "facing; not yet seen live") },
  },
  name: "Elbow to Knee",
  slugs: { right: "elbow_to_knee_right", left: "elbow_to_knee_left", alternating: "elbow_to_knee_alternating" },
  alternate: {
    first: "right",
    describe: (s) => `Hands behind your head. Bring your ${name(s)}, hold, then stand tall.`,
    switchLine: (to) => `Now your ${name(to)}.`,
  },
  metric: { right: "rightCrossScore", left: "leftCrossScore" },
  coach: "cross",
  calibration: { kind: "none" },
  direction: null,
  faults: [
    { id: "not_close", watch: null, miss: "failed_height", sides: ONE, detect: "the knee and the opposite elbow don't come as close as the target (crossScore from the knee-to-elbow gap)" },
    { id: "hands_down", watch: null, miss: null, sides: ONE, detect: "a hand drops from behind the head (the wrist below its elbow): coached with the head shake, and that side reads far, so it can't count" },
    { id: "short_hold", watch: "short_hold", miss: "failed_hold", sides: ONE, detect: "let go before the hold was done" },
    { id: "rushing", watch: "rushing", miss: null, sides: ONE, detect: "coached on the way down (repCoach slower), never a miss" },
  ],
  cues: {
    higher: "Bring your knee and elbow a little closer, if it's comfortable.",
    slower: "Good. Try lowering your foot a little more slowly.",
    down: "And back to standing tall, slowly.",
    upright: hands,
  },
  misses: { failed_height: height, failed_hold: holdW },
  review: { angles: { kind: "knee" }, missWords: { failed_height: "knee and elbow not close enough" },
    clinical: { failed_height: "incomplete cross-body hip flexion and trunk rotation (short of target)" } },
  brief: { stretch: null, precaution: null },
  names: { clinical: "Standing Cross-Body Knee Drive", region: "Full body", specKey: "elbow_to_knee", libraryName: "Standing elbow to knee",
    tips: { failed_height: "Lift your knee up and across, and turn your body to bring the opposite elbow down to meet it." },
    rows: ["clean", "too_low", "hold"] },
  ai: { explain: { failed_height: "did not bring the knee and the opposite elbow as close as the target" },
    targetLine: (slug) => `A standing elbow to knee: hands behind the head, one knee lifts up and across while the body turns to bring the opposite elbow down towards it, held, then back to standing tall. Say it as "bring your knee up to your elbow" (never in numbers; touching isn't needed, never push past comfort).${slug === "elbow_to_knee_alternating" ? " Right knee first, then left, in turn; Leena says which side is next." : ""}` },
  measure: { angle: "posture", restDeg: 0, norms: null },
  readings: {
    rightCrossScore: { read: (f) => crossScore(f.rightKneeToLeftElbow), features: ["rightKneeToLeftElbow"] },
    leftCrossScore: { read: (f) => crossScore(f.leftKneeToRightElbow), features: ["leftKneeToRightElbow"] },
  },
  // Fixed lines on the score: standing tall reads 0-10.
  prescribe: (i) => {
    const alt = i.side === "alternating";
    const s = i.side === "left" ? "left" : "right";
    const tgt = i.romTarget ?? i.romAcceptableMin ?? 60;
    const finish = Math.round(Math.max(15, 0.3 * tgt) * 10) / 10;
    const start = Math.round(Math.max(finish + 10, 0.45 * tgt) * 10) / 10;
    return {
      id: alt ? "elbow_to_knee_alternating" : `elbow_to_knee_${s}`,
      name: i.displayName,
      category: "lower_body",
      template: "raise_hold_lower",
      runtimeStatus: "active",
      side: s,
      posture: "standing",
      description: alt ? `Hands behind your head. Bring your right knee to your left elbow, hold, then stand tall. Then the other side. Right and left in turn.`
        : `Hands behind your head. Bring your ${name(s)}, hold, then stand tall.`,
      repTarget: i.reps,
      startThreshold: start,
      targetThreshold: tgt,
      finishThreshold: finish,
      target: { metric: s === "left" ? "leftCrossScore" : "rightCrossScore", label: "knee to elbow", targetValue: i.romNorm ?? 90, tolerance: 10 },
      hold: i.hold,
      tempo: { label: "slow and controlled" },
      qualityLimits: {},
      coaching: i.coaching,
      framing: {
        intent: "Measure how close each knee comes to the opposite elbow, facing the camera.",
        landmarks: { critical: ["right_knee", "left_knee", "right_elbow", "left_elbow"], supporting: ["right_wrist", "left_wrist", "right_hip", "left_hip", "nose"], reference: [] },
        confidenceThresholds: { critical: 0.5, supporting: 0.35 },
        requiredCoverage: "full_body",
        peakMovementZone: "hip_level",
        requiredStartPosture: "standing",
        bilateralSymmetryRequired: false,
        angleGuidance: "Facing the camera, the whole body in view, so the knee crossing and the elbow coming down are both seen.",
        measurementRisk: "Side on, the knee crossing the body is hidden.",
      },
      ...i.extra,
    } as ReturnType<NonNullable<MovementDef["prescribe"]>>;
  },
  words: {
    requirement: (s) => s === "alternating" ? "Hands behind your head. Bring each knee up to the opposite elbow, right and left in turn."
      : `Hands behind your head. Bring your ${name(s === "left" ? "left" : "right")}, hold, then stand tall.`,
    position: "Facing the camera, standing tall, your whole body in view, hands behind your head. Stand near a wall or a chair if you need a hand for balance.",
    proper: () => "cross-body knee drive",
    properShort: "knee drive",
    how: (s) => s === "alternating" ? "Hands behind your head, knee to the other elbow, in turn."
      : `Hands behind your head, ${s === "left" ? "left" : "right"} knee to ${s === "left" ? "right" : "left"} elbow.`,
    demo: { first: "Hands behind your head. Lift your knee, and turn to bring your elbow down to it.", repeat: "Like this. Knee up, elbow across.", top: "And hold.", down: "And stand tall." },
  },
  templates: (side) => {
    if (side === "both") return null;
    const alt = side === "alternating";
    const s = side === "left" ? "left" : "right";
    const S = s === "right" ? "Right" : "Left";
    return {
      slug: alt ? "elbow_to_knee_alternating" : `elbow_to_knee_${s}`,
      clinical_name: alt ? "Standing Cross-Body Knee Drive — Alternating" : `Standing Cross-Body Knee Drive — Unilateral ${S}`,
      display_name: alt ? "Elbow to Knee Right and Left" : `${S} Knee to Elbow`,
      exercise_type: "elbow_to_knee",
      description: alt
        ? "Stand facing the screen, hands behind your head, elbows wide. Lift your right knee up and across, and turn to bring your left elbow down to it; hold, then stand tall. Then your left knee to your right elbow. Right and left in turn."
        : `Stand facing the screen, hands behind your head, elbows wide. Lift your ${s} knee up and across, and turn to bring your ${s === "right" ? "left" : "right"} elbow down to it; hold, then stand tall.`,
      clinical_objective: "Improve hip flexion, trunk rotation and standing balance together, in one coordinated full-body movement.",
      default_reps: 6, default_hold_ms: 2000, default_rest_ms: 1000, target_metric_degrees: 60, bilateral: alt,
      coaching_strings: {
        intro: alt ? "Hands behind your head. We'll bring each knee up to the opposite elbow, right knee first." : `Hands behind your head. Bring your ${name(s)}.`,
        lift: "Knee up, elbow across.",
        hold: ["Hold it there.", "Stay there.", "Good, hold.", "Hold, nice and steady."],
        lower: "And stand tall, slowly.",
        success_first: "Good work.",
        success_rotating: ["Good.", "That is it.", "Well done.", "Nice and steady.", "Nice work."],
        correction_height: "Bring your knee and elbow a little closer together.",
        correction_hold: "Hold your knee and elbow together for the whole count.",
        correction_balance: "Stand tall on your other leg, and keep steady.",
        exercise_complete: "Good work on that set.",
      },
      measurement_spec: { primary_metric: alt || s === "right" ? "rightCrossScore" : "leftCrossScore",
        key_landmarks: ["right_knee", "left_knee", "right_elbow", "left_elbow", "right_wrist", "left_wrist"],
        threshold_degrees: 60, bilateral_check: false, confidence_minimum: 0.5 },
      plane_of_motion: "multiplanar", laterality: alt ? "alternating" : `unilateral_${s}`, coaching_persona: "encouraging", coaching_focus: "balanced",
      rom_start_degrees: 0, rom_norm_degrees: 90, rom_max_degrees: 110, rom_acceptable_min: 50,
      patient_position: "standing", camera_position: "front", rom_unit: "normalised", required_coverage: "full_body",
    };
  },
  // v0.175.1 (the screenshots: head-on, the lifted thigh points at the viewer and looks short): three-quarter on.
  guide: { figure: "cross", yaw: { one: 35, both: 35 }, alwaysSeated: false, followFacing: false,
    // The patient's score during a rep (0..1 of the way to the target), else the demonstration.
    drive: (g) => g.active && g.metric !== null ? clamp(0, 1, g.metric / Math.max(1, g.target)) : g.t,
    driveLeft: () => undefined,
    caption: (g) => g.phase === "holding" || g.phase === "top" ? holdWords(g, "Hold it there")
      : g.phase === "lowering" ? "Stand tall, slowly"
      : g.phase === "lifting" ? (g.metric !== null && g.metric < g.target ? "Knee and elbow closer…" : "That's it")
      : `Your ${g.side === "left" ? "left" : "right"} knee to the opposite elbow` },
};
