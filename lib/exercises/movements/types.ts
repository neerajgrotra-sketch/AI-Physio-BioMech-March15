// ============================================================
// lib/exercises/movements/types.ts
// ============================================================
// What a movement definition says (docs/NEW_EXERCISE.md, step 1). Moved from lib/exercises/rulebook.ts,
// with the movement's kind and its camera set-up added.
// ============================================================

import type { ExercisePrescription, MetricSource } from "@/lib/types/exercise";
import type { MovementFeatures } from "@/lib/types/movement";
import type { Figure, MovementGuide } from "./guide";

export type Movement = "shoulder_flexion" | "shoulder_abduction" | "knee_extension" | "standing_side_bend" | "sit_to_stand" | "elbow_flexion" | "hip_flexion" | "mini_squat" | "elbow_to_knee";
export type Side = "right" | "left" | "both";
export type MissReason =
  | "failed_height" | "failed_hold" | "failed_form" | "failed_straight_arm"
  | "failed_isolation" | "failed_bilateral_participation" | "failed_balance";
export const MISS_REASONS: readonly MissReason[] = [
  "failed_height", "failed_hold", "failed_form", "failed_straight_arm", "failed_isolation", "failed_bilateral_participation", "failed_balance",
];

/** Where the words for a miss come from. `code`: fixed in the app (`text` by side); `strings`: the exercise's
 *  coaching strings (lib/sessions/buildSessionPrescription.ts), with the app's fallback when a template has none;
 *  `none`: nothing is said (a gap, listed in rulebook.test.ts until R2 closes it). */
export type Words =
  | { from: "code"; text: Partial<Record<Side, string>> }
  | { from: "strings"; key: "failedHeight" | "failedHold" | "failedBalance" | "failedIsolation"; fallback: string | null }
  | { from: "none" };

/** A fault Leena watches for. `watch`: the "what to watch for" item it is (lib/brief/watchFor.ts), when there is one. */
export type FaultRule = {
  id: string;
  watch: string | null;
  /** How the app sees it today, in words (for the physio and the reader). */
  detect: string;
  /** The miss it gives when it stops the rep counting; null: coached only, the rep still counts. */
  miss: MissReason | null;
  /** The sides it applies to. */
  sides: readonly Side[];
};

/** What Leena says while the rep is going on (lib/coaching/repCoach.ts), by side. `pathFirst`: a lift that went the
 *  wrong way (said once, the lift won't count); `pathAgain`: the next lift in a row the wrong way; `plane`: drifting
 *  the wrong way at the top; `together`: one limb doing a both-sides exercise. */
export type Cues = {
  pathFirst?: Partial<Record<Side, string>>;
  pathAgain?: Partial<Record<Side, string>>;
  plane?: Partial<Record<Side, string>>;
  together?: string;
  /** v0.158.0 (the bicep curl): the movement's own "a little higher", "lower more slowly" and "and down" lines; without
   *  them the rep coach says its general words. */
  higher?: string;
  slower?: string;
  down?: string;
  /** v0.174.0 (the mini squat): the movement's own line for the body not upright (leaning), with the head shake. */
  upright?: string;
};

/** How a movement is counted. Every movement today is `rep` (lift, hold, lower); `speed` (as many as you can in a time,
 *  alternating sides: boxing) and `timed` (hold a position: single-leg balance) are planned (docs/NEW_EXERCISE.md). */
export type MovementKind = "rep" | "speed" | "timed";

/** Where the camera sees the movement (the defaults lib/positioning/positionCoach.ts `setupOf` uses).
 *  `physioPicksView`: the physio's camera_position may change the view. `posture` "prescribed": the exercise's posture. */
export type MovementCamera = {
  view: "front" | "side";
  physioPicksView: boolean;
  posture: "seated" | "standing" | "prescribed";
  coverage: "upper_body" | "torso_and_hips" | "full_body";
  reach: "arm_up_forward" | "arm_up_side" | "leg_forward" | "stand_up" | "curl" | "squat";
  /** Step 2f: the whole body is the one side (sit to stand: side "center", one knee drawn on the Library video). */
  centered: boolean;
  /** Step 2f: the session plan's note when the patient can't stand, or null (side bends are done sitting tall). */
  seatedNote: string | null;
};

/** What the physio's review screens show for a movement (step 2a). `angles`: the joints drawn and read (an arm's
 *  shoulder angle by its feature, `ArmElevationDeg` or `ShoulderAbductionDeg`; both knees; the trunk's lean).
 *  `missWords`: a miss's short words on the coach readout. `clinical`: a miss in a clinician's words, where it differs
 *  from the general wording (lib/review/clinicalDetail.ts `reasonClinical`). */
export type MovementReview = {
  angles: { kind: "arm"; how: "forward" | "out to side"; feature: "ArmElevationDeg" | "ShoulderAbductionDeg" } | { kind: "knee" } | { kind: "trunk" } | { kind: "elbow" } | { kind: "hip" };
  missWords: Partial<Record<MissReason, string>>;
  clinical: Partial<Record<MissReason, string>>;
};

/** What the session brief and the physio's precautions need (step 2b). `stretch`: how a stretch target is put in
 *  words (`height` an arm's height, `straight_leg` the knee, `lean` a side bend), null when the movement takes none.
 *  `precaution`: the precaution a physio can set on it (`key` is the saved name, kept as it is in saved plans) and the
 *  features its ceiling reads on the right and left; null when none applies. */
export type MovementBrief = {
  stretch: "height" | "straight_leg" | "lean" | null;
  precaution: { key: "shoulder_flexion" | "shoulder_abduction" | "side_bend"; features: readonly [string, string] } | null;
};

/** Names and library details (step 2c). `clinical`/`region`: the Movement Library's clinical name and body region.
 *  `specKey`/`libraryName`: the coaching spec it shares across its sides (the saved key, kept as it is) and that
 *  exercise's Library name. `tips`: what to try next time after a miss, in the patient's words, where it differs from
 *  the general tip. `rows`: the Library's coverage rows for a recording; "pair" is one_side on a both-sides exercise and
 *  other_arm on a one-side one, "pair?" is one_side on a both-sides exercise and nothing otherwise. */
export type MovementNames = {
  clinical: string;
  region: string;
  specKey: string;
  libraryName: string;
  tips: Partial<Record<MissReason, string>>;
  rows: readonly string[];
};

/** What the AI coach is told (step 2d, lib/coaching/sessionLedger.ts). `explain`: a miss in a physio's words, where it
 *  differs from the general wording. `targetLine`: how to say the target, for an exercise name and target (degrees,
 *  null when the physio set none); null when there is nothing to add. */
export type MovementAI = {
  explain: Partial<Record<MissReason, string>>;
  targetLine: (slug: string, target: number | null) => string | null;
};

/** What kind of number the movement gives (step 2e). `angle`: an arm's elevation, a knee's interior angle (straight is
 *  180), the trunk's lean, or a posture (sit to stand: standing up, not an angle; no movement goal, no % of target).
 *  `restDeg`: where a rep starts from, for a % of the target (a seated knee is 90). `norms`: the published shoulder
 *  norms it is compared with (lib/clinical/referenceValues.ts), or null. */
export type MovementMeasure = {
  angle: "arm" | "knee_interior" | "trunk" | "posture" | "elbow" | "hip" | "knee_flexion";
  restDeg: number;
  norms: "flexion" | "abduction" | null;
};

/** An alternating exercise (`slugs.alternating`): left and right in turn, switching after each judged attempt once
 *  back at rest (lib/exercises/sideBendFlow.ts `SideBendFlow`, which runs for every alternating exercise). `first`: the
 *  side it starts on. `describe`: the exercise's description while on a side. `switchLine`: what Leena says as it
 *  switches. */
export type Alternate = {
  first: "left" | "right";
  describe: (side: "left" | "right") => string;
  switchLine: (to: "left" | "right") => string;
};

/** Step 5: an angle the general code doesn't read (a new movement's): how it is worked out from the features, and the
 *  features it reads (for the spike filter, lib/engine/calibration.ts `featureKeysFor`). */
export type Reading = { read: (f: MovementFeatures) => number | null; features: readonly (keyof MovementFeatures)[] };

/** Step 5: what the prescription builder hands a movement that builds its own exercise (lib/sessions/buildSessionPrescription.ts). */
export type PrescribeIn = {
  slug: string;
  side: Side | "alternating";
  displayName: string;
  reps: number;
  hold: { required: boolean; durationMs: number };
  coaching: ExercisePrescription["coaching"];
  romStart: number | null;
  romNorm: number | null;
  romAcceptableMin: number | null;
  romTarget: number | null;
  /** The template's ROM values the calibration and the debug log read (spread into the exercise). */
  extra: Record<string, unknown>;
};

/** Step 5: the movement's words that used to be lists keyed by name elsewhere. `requirement`: the session panel's one-line
 *  how-to (SessionRunner); `position`: its position line; `proper`/`properShort`/`how`: the announcement (announce.ts);
 *  `demo`: what Leena says as she demonstrates (demoNarrator.ts). */
export type MovementWords = {
  requirement: (side: Side | "alternating") => string;
  position: string;
  proper: (side: Side | "alternating" | null) => string;
  properShort: string;
  how: (side: Side | "alternating" | null) => string;
  demo: { first: string; repeat: string; top?: string; down?: string };
};

/** Step 5: one row of public.exercise_templates, as the generator writes it (lib/exercises/movements/templateSql.ts). */
export type TemplateRow = {
  slug: string; clinical_name: string; display_name: string; exercise_type: string; description: string;
  clinical_objective: string; default_reps: number; default_hold_ms: number; default_rest_ms: number;
  target_metric_degrees: number; bilateral: boolean; coaching_strings: Record<string, string | readonly string[]>;
  measurement_spec: Record<string, unknown>; plane_of_motion: string; laterality: string; coaching_persona: string;
  coaching_focus: string; rom_start_degrees: number; rom_norm_degrees: number; rom_max_degrees: number;
  rom_acceptable_min: number; patient_position: string; camera_position: string; rom_unit: string; required_coverage: string;
};

export type Rule = {
  movement: Movement;
  /** How it is counted. */
  kind: MovementKind;
  /** Where the camera sees it. */
  camera: MovementCamera;
  /** The patient's name for it. */
  name: string;
  /** Today's exercise names (slugs) for each side. */
  slugs: Partial<Record<Side | "alternating", string>>;
  /** How the alternating exercise switches; given exactly when `slugs.alternating` is. */
  alternate?: Alternate;
  /** Step 5: angles of its own (by metric name), when the general code doesn't read them. */
  readings?: Partial<Record<MetricSource, Reading>>;
  /** Step 5: builds its own exercise from the template's values (else buildSessionPrescription's own case). */
  prescribe?: (i: PrescribeIn) => ExercisePrescription;
  /** v0.160.0: each side's reading for the both-sides check (getBilateralParticipationOk), when it isn't the arm's
   *  elevation; null is a side not seen, which isn't judged (side on, the far arm hides behind the body). */
  pair?: (f: MovementFeatures) => { left: number | null; right: number | null };
  /** Step 5: its words (else the lists keyed by name in SessionRunner, announce.ts and demoNarrator.ts). */
  words?: MovementWords;
  /** Step 5: its template rows, for each slug that has one (scripts/template-sql.ts writes the migration from them). */
  templates?: (side: Side | "alternating") => TemplateRow | null;
  /** The angle measured on each side. */
  metric: Partial<Record<Side, MetricSource>>;
  /** v0.123.0 (R3): where the camera sees it: "upper" facing it (arms, side bends), "lower" side on (knees, standing). */
  group: "upper" | "lower";
  /** v0.123.0 (R3): a lift that stalls short may count at the patient's limit (lib/coaching/struggle.ts). */
  struggle: boolean;
  /** v0.171.0: how its reps are graded (lib/coaching/grade.ts), when it differs from the usual. `target: "flow"`: its
   *  own flow sets the live target (the side bend's easing), so grading only judges each rep and never moves it; the
   *  alternating exercises are always like this. `partialCounts: false`: a partial rep is graded, not counted (a half
   *  stand isn't a sit to stand). `zero`: the reading at rest, "0% of the way" (when it isn't the metric's usual). */
  grading?: { target?: "flow"; partialCounts?: boolean; zero?: number };
  /** The rep coach's movement (lib/coaching/repCoach.ts `movement`). */
  coach: Figure;
  /** Calibration: `arm` takes the resting position and the range check (the lift it asks for); `none` uses fixed lines. */
  calibration: { kind: "arm"; reach: "forward" | "side" } | { kind: "none" };
  /** The way the limb must go, and the fault for going the other way; null when the direction isn't judged. */
  direction: { must: "forward" | "out_to_side"; wrong: string } | null;
  faults: FaultRule[];
  /** What Leena says during the rep. */
  cues: Cues;
  /** The words for every miss this movement can produce. */
  misses: Partial<Record<MissReason, Words>>;
  /** What the physio's review screens show. */
  review: MovementReview;
  /** What the session brief and the precautions need. */
  brief: MovementBrief;
  /** Names, the patient's tips and the Library's rows. */
  names: MovementNames;
  /** What the AI coach is told. */
  ai: MovementAI;
  /** What kind of number it gives. */
  measure: MovementMeasure;
  /** Leena's guide figure (./guide.ts). */
  guide: MovementGuide;
  /** Engine step 1: what the coach does for it, for each kind of side it has (lib/exercises/behaviours.ts). */
  behaviours: Partial<Record<SideKind, Behaviours>>;
};


/** Engine step 1 (docs/EXERCISE_AUDIT.md): the coach behaviours every exercise must answer for. */
export const BEHAVIOUR_KEYS = ["demo", "turn", "wrongSide", "bothTogether", "gesture", "restFirst", "graded", "camera"] as const;
export type BehaviourKey = (typeof BEHAVIOUR_KEYS)[number];
/** Where it was seen working: in the owner's live runs, on their recordings, or only in tests. */
export type Proof = "live" | "recordings" | "tests";
/** One behaviour's state. `works` and `unreliable` are built (behaviours.test.ts checks the code has them), `missing` and
 *  `n/a` aren't; anything short of `works` says why. */
export type BehaviourDecl =
  | { s: "works"; proof: Proof; why?: string }
  | { s: "unreliable"; proof: Proof; why: string }
  | { s: "missing" | "n/a"; why: string };
export type Behaviours = Record<BehaviourKey, BehaviourDecl>;
/** Which declaration a slug reads: one side (right and left), both sides, or alternating. */
export type SideKind = "one" | "both" | "alternating";

/** A movement's whole definition. */
export type MovementDef = Rule;
