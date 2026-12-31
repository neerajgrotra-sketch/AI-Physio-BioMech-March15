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
import { works, unreliable, missing, ONE_LIMB, BOTH_MOVE, STAYS_SIDE_ON } from "./behaviourHelpers";
import { ALL, BOTH, height, holdW, balance } from "./shared";
import { guideHelpers } from "./guide";
const { clamp, holdWords } = guideHelpers;

export const elbowFlexion: MovementDef = {
  movement: "elbow_flexion",
  kind: "rep",
  camera: { view: "side", physioPicksView: false, posture: "prescribed", coverage: "upper_body", reach: "curl", centered: false, seatedNote: null },
  group: "upper",
  struggle: true,
  // Engine step 1 (docs/EXERCISE_AUDIT.md): what the coach does for it; behaviours.test.ts holds this to the code.
  behaviours: {
    one: { demo: works("live"), turn: works("tests", "new in v0.167.3: starts facing, turns side on"),
      wrongSide: works("recordings", "new in v0.167.3: the far hand curled up near the shoulder"), bothTogether: ONE_LIMB,
      gesture: works("recordings", "the wrong arm only; a swinging body is missed after the rep, without a shake"),
      restFirst: works("live"), graded: works("live"),
      camera: unreliable("live", "side on, the far arm is hidden while it hangs and flickers while it curls") },
    both: { demo: works("live"), turn: STAYS_SIDE_ON, wrongSide: BOTH_MOVE,
      bothTogether: missing("side on the far arm is hidden: one arm curling alone isn't caught (Test 002)"),
      gesture: missing("no shaking correction"), restFirst: works("tests"), graded: works("tests"),
      camera: unreliable("live", "side on, the far arm is hidden") },
  },
  name: "Bicep Curl",
  // v0.160.0 (the owner, after the curl run on 2026-12-28): both arms together. Side on, as one arm: the arm nearer the
  // camera is measured; the far arm hides behind the body (seen in 1-2% of the owner's side-on frames), so it is
  // judged only when seen.
  slugs: { right: "elbow_flexion_right", left: "elbow_flexion_left", both: "elbow_flexion_bilateral" },
  metric: { right: "rightElbowFlexionDeg", left: "leftElbowFlexionDeg", both: "bilateralElbowFlexionDeg" },
  coach: "curl",
  calibration: { kind: "none" },
  direction: null,
  faults: [
    { id: "too_low", watch: null, miss: "failed_height", sides: ALL, detect: "the elbow bends less than the target (elbow flexion, 180 - the elbow's interior angle)" },
    { id: "trunk_lean", watch: "trunk_lean", miss: "failed_balance", sides: ALL, detect: "the body swinging: torso lean past its rest + allowance (maxTorsoLeanDeg 15)" },
    { id: "short_hold", watch: "short_hold", miss: "failed_hold", sides: ALL, detect: "lowered before the hold was done" },
    { id: "one_arm", watch: null, miss: "failed_bilateral_participation", sides: BOTH, detect: "the far arm, when seen, not curling with the near one (pair: a side not seen isn't judged)" },
    { id: "elbow_forward", watch: null, miss: null, sides: ALL, detect: "the upper arm swinging forward: watched by the AI in words only" },
    { id: "rushing", watch: "rushing", miss: null, sides: ALL, detect: "coached on the way down (repCoach slower), never a miss" },
  ],
  cues: {
    higher: "Curl it up a little more, towards your shoulder.",
    slower: "Good. Try lowering it a little more slowly.",
    down: "And lower it slowly, all the way down.",
  },
  misses: { failed_height: height, failed_hold: holdW, failed_balance: balance,
    failed_bilateral_participation: { from: "code", text: { both: "Curl both hands up together." } } },
  review: { angles: { kind: "elbow" }, missWords: { failed_height: "not curled far enough", failed_balance: "swung the body" },
    clinical: { failed_height: "incomplete elbow flexion (short of target)", failed_balance: "trunk swing (momentum instead of elbow flexion)" } },
  brief: { stretch: null, precaution: null },
  names: { clinical: "Elbow Flexion", region: "Elbow", specKey: "elbow_flexion", libraryName: "Bicep curl",
    tips: { failed_height: "Curl your hand all the way up towards your shoulder, keeping your elbow by your side." },
    rows: ["clean", "too_low", "hold", "trunk_lean"] },
  ai: { explain: { failed_height: "did not curl the hand up as far as the target", failed_balance: "swung the body to lift instead of bending only the elbow" },
    targetLine: () => `A bicep curl: the elbow stays by the side and the hand curls up towards the shoulder, held, then lowered all the way. Say it as "curl your hand up towards your shoulder" (never in degrees, never push past comfort). No weight unless the physio prescribed one.` },
  measure: { angle: "elbow", restDeg: 0, norms: null },
  // Step 5: everything below used to be edits in other files.
  readings: {
    rightElbowFlexionDeg: { read: (f) => (f.rightElbowAngleDeg === null ? null : 180 - f.rightElbowAngleDeg), features: ["rightElbowAngleDeg"] },
    leftElbowFlexionDeg: { read: (f) => (f.leftElbowAngleDeg === null ? null : 180 - f.leftElbowAngleDeg), features: ["leftElbowAngleDeg"] },
    // v0.160.0: both arms: the lower of the two when both are seen (both must curl), else the one that is.
    bilateralElbowFlexionDeg: {
      read: (f) => {
        const r = f.rightElbowAngleDeg === null ? null : 180 - f.rightElbowAngleDeg, l = f.leftElbowAngleDeg === null ? null : 180 - f.leftElbowAngleDeg;
        return r !== null && l !== null ? Math.min(r, l) : r ?? l;
      },
      features: ["rightElbowAngleDeg", "leftElbowAngleDeg"],
    },
  },
  pair: (f) => ({ right: f.rightElbowAngleDeg === null ? null : 180 - f.rightElbowAngleDeg, left: f.leftElbowAngleDeg === null ? null : 180 - f.leftElbowAngleDeg }),
  // Fixed lines, no resting calibration: a hanging arm reads 0-15. A rep starts at 40% of the target and finishes back
  // under 30% of it (at least 20°).
  prescribe: (i) => {
    const s = i.side === "left" ? "left" : i.side === "both" ? "both" : "right";
    const both = s === "both";
    const tgt = i.romTarget ?? i.romAcceptableMin ?? 100;
    const finish = Math.round(Math.max(20, 0.3 * tgt) * 10) / 10;
    const start = Math.round(Math.max(finish + 10, 0.4 * tgt) * 10) / 10;
    return {
      id: both ? "elbow_flexion_bilateral" : `elbow_flexion_${s}`,
      name: i.displayName,
      category: "upper_body",
      template: "raise_hold_lower",
      runtimeStatus: "active",
      side: s,
      posture: "either",
      description: both ? "Keep both elbows by your sides and curl both hands up towards your shoulders, hold, then lower them slowly all the way."
        : `Keep your ${s} elbow by your side and curl your hand up towards your shoulder, hold, then lower it slowly all the way.`,
      repTarget: i.reps,
      startThreshold: start,
      targetThreshold: tgt,
      finishThreshold: finish,
      target: { metric: both ? "bilateralElbowFlexionDeg" : s === "left" ? "leftElbowFlexionDeg" : "rightElbowFlexionDeg", label: "curl", targetValue: i.romNorm ?? 140, tolerance: 10 },
      hold: i.hold,
      tempo: { label: "slow and controlled" },
      qualityLimits: { maxTorsoLeanDeg: 15 },
      coaching: i.coaching,
      framing: {
        intent: both ? "Measure the elbows' flexion from the side: the arm nearer the camera, the other when seen." : `Measure the ${s} elbow's flexion (shoulder, elbow, wrist) from the side.`,
        landmarks: both ? { critical: [], supporting: ["right_shoulder", "right_elbow", "right_wrist", "left_shoulder", "left_elbow", "left_wrist", "nose"], reference: [] }
          : { critical: [`${s}_shoulder`, `${s}_elbow`, `${s}_wrist`], supporting: [`${s}_hip`, "nose"], reference: [] },
        confidenceThresholds: { critical: 0.5, supporting: 0.35 },
        requiredCoverage: "upper_body",
        peakMovementZone: "shoulder_height",
        requiredStartPosture: "either",
        bilateralSymmetryRequired: false,
        angleGuidance: both ? "Side on, either side towards the camera, so the nearer elbow's bend is seen." : `Side on, the ${s} side towards the camera, so the elbow's bend is seen.`,
        measurementRisk: "Facing the camera, the forearm comes towards the lens and the bend is hard to read.",
      },
      ...i.extra,
    } as ReturnType<NonNullable<MovementDef["prescribe"]>>;
  },
  words: {
    requirement: (s) => s === "both" ? "Keep both elbows by your sides and curl both hands up towards your shoulders. Hold, then lower slowly all the way."
      : `Keep your ${s === "left" ? "left" : "right"} elbow by your side and curl your hand up towards your shoulder. Hold, then lower slowly all the way.`,
    position: "Side on to the camera, your arm hanging straight by your side. Standing, or sitting tall.",
    proper: (s) => s === "both" ? "elbow flexion, both arms" : `${s === "left" || s === "right" ? `${s} ` : ""}elbow flexion`,
    properShort: "elbow flexion",
    // v0.159.0: shorter (the announcement was 12.6 s spoken, over R7's 12 s); the side is in the name.
    how: (s) => s === "both" ? "Elbows by your sides, curl both hands to your shoulders." : "Elbow by your side, curl your hand to your shoulder.",
    demo: { first: "Elbow by your side, and curl your hand up towards your shoulder.", repeat: "Like this. Curl it up, elbow by your side.", top: "Squeeze, and hold.", down: "And lower it slowly, all the way down." },
  },
  // The template rows (supabase/migrations/20270105000000_bicep_curl.sql was written from these values).
  templates: (side) => {
    if (side === "both") return {
      slug: "elbow_flexion_bilateral", clinical_name: "Elbow Flexion — Bilateral", display_name: "Both Arms Bicep Curl", exercise_type: "elbow_flexion",
      description: "Stand, or sit tall, side on to the screen, both arms hanging straight. Keep your elbows by your sides and curl both hands up towards your shoulders, hold, then lower them slowly all the way.",
      clinical_objective: "Improve elbow flexion range of motion and biceps strength in both arms together.",
      default_reps: 8, default_hold_ms: 2000, default_rest_ms: 1000, target_metric_degrees: 100, bilateral: true,
      coaching_strings: {
        intro: "Keep both elbows by your sides, and curl both hands up towards your shoulders, together.",
        lift: "Curl both hands up, elbows by your sides.",
        hold: ["Hold them there.", "Squeeze, and hold.", "Stay there.", "Good, hold."],
        lower: "Lower slowly, all the way down.",
        success_first: "Good work.",
        success_rotating: ["Good.", "That is it.", "Well done.", "Nice and smooth.", "Nice work."],
        correction_height: "Curl your hands up a little more, towards your shoulders.",
        correction_hold: "Hold them up for the whole count.",
        correction_balance: "Keep your body still, and bend just your elbows.",
        exercise_complete: "Good work on that set.",
      },
      measurement_spec: { primary_metric: "bilateralElbowFlexionDeg (the arm nearer the camera; the other when seen)",
        key_landmarks: ["right_shoulder", "right_elbow", "right_wrist", "left_shoulder", "left_elbow", "left_wrist"],
        threshold_degrees: 100, bilateral_check: true, confidence_minimum: 0.5 },
      plane_of_motion: "sagittal", laterality: "bilateral", coaching_persona: "encouraging", coaching_focus: "balanced",
      rom_start_degrees: 0, rom_norm_degrees: 140, rom_max_degrees: 150, rom_acceptable_min: 100,
      patient_position: "either", camera_position: "side", rom_unit: "degrees", required_coverage: "upper_body",
    };
    if (side !== "right" && side !== "left") return null;
    const S = side === "right" ? "Right" : "Left";
    return {
      slug: `elbow_flexion_${side}`, clinical_name: `Elbow Flexion — Unilateral ${S}`, display_name: `${S} Bicep Curl`, exercise_type: "elbow_flexion",
      description: `Stand, or sit tall, side on to the screen, your ${side} arm hanging straight. Keep your elbow by your side and curl your hand up towards your shoulder, hold, then lower it slowly all the way.`,
      clinical_objective: `Improve ${side} elbow flexion range of motion and biceps strength.`,
      default_reps: 8, default_hold_ms: 2000, default_rest_ms: 1000, target_metric_degrees: 100, bilateral: false,
      coaching_strings: {
        intro: `Keep your ${side} elbow by your side, and curl your hand up towards your shoulder.`,
        lift: "Curl your hand up, elbow by your side.",
        hold: ["Hold it there.", "Squeeze, and hold.", "Stay there.", "Good, hold."],
        lower: "Lower slowly, all the way down.",
        success_first: "Good work.",
        success_rotating: ["Good.", "That is it.", "Well done.", "Nice and smooth.", "Nice work."],
        correction_height: "Curl your hand up a little more, towards your shoulder.",
        correction_hold: "Hold it up for the whole count.",
        correction_balance: "Keep your body still, and bend just your elbow.",
        exercise_complete: "Good work on that set.",
      },
      measurement_spec: { primary_metric: `${side}ElbowFlexionDeg`, key_landmarks: [`${side}_shoulder`, `${side}_elbow`, `${side}_wrist`],
        threshold_degrees: 100, bilateral_check: false, confidence_minimum: 0.5 },
      plane_of_motion: "sagittal", laterality: `unilateral_${side}`, coaching_persona: "encouraging", coaching_focus: "balanced",
      rom_start_degrees: 0, rom_norm_degrees: 140, rom_max_degrees: 150, rom_acceptable_min: 100,
      patient_position: "either", camera_position: "side", rom_unit: "degrees", required_coverage: "upper_body",
    };
  },
  guide: { figure: "curl", yaw: { one: 90, both: 90 }, alwaysSeated: false, followFacing: true,
    // The patient's elbow during a rep, else from straight (0) to the target.
    drive: (g) => g.active && g.metric !== null ? clamp(0, 160, g.metric) : g.t * g.target,
    driveLeft: () => undefined,
    caption: (g) => g.phase === "holding" || g.phase === "top" ? holdWords(g, "Hold it there")
      : g.phase === "lowering" ? "Lower slowly, all the way"
      : g.phase === "lifting" ? (g.metric !== null && g.metric < g.target ? "Curl higher…" : "That's it")
      : g.side === "both" ? "Curl both hands up" : `Curl your ${g.side === "left" ? "left" : "right"} hand up` },
};
