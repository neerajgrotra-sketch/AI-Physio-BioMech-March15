// ============================================================
// lib/positioning/positionCoach.ts
// ============================================================
// Gets the patient into a position where the camera can measure
// the exercise, before it starts and between reps.
//
//   assessPosition(frame, setup)  pure: one frame -> the first thing
//                                 to fix (or ok), plus the guide
//   PositionTracker               steadies that over time: an
//                                 instruction must last 500 ms before
//                                 it replaces the last one, and a good
//                                 position must be held still 1.5 s
//                                 to lock in (and then stays locked
//                                 unless something serious is wrong
//                                 for 3 s; small shifts are tolerated)
//   positionSetupFor(prescription) what each exercise needs
//
// Checks, in order; the first that fails is the one instruction given:
//   1. in view        2. facing the right way (front / side, which side)
//   3. fits top to bottom, with room for the movement's peak
//   4. not too far     5. room left and right (and roughly centred)
//   6. seated / standing as required
// Geometry is in true image proportions (see extractMovementFeatures):
// x is scaled by width/height, so the frame is A = width/height wide
// and 1 tall.
// Tested by lib/positioning/positionCoach.test.ts.
// ============================================================

import { extractMovementFeatures } from "@/lib/biomechanics/extractMovementFeatures";
import type { ExercisePrescription, MetricSource } from "@/lib/types/exercise";
import type { PoseFrame } from "@/lib/types/pose";
import { ruleForMetric } from "@/lib/exercises/rulebook";
import { mergePositioning, defaultPositioning, POINT_GROUPS, type PointGroup, type PositioningSpec } from "./positioningSpec";

// A landmark counts as seen for positioning at this score (stricter than
// for measuring, so the patient is placed where tracking is solid).
export const POSITION_MIN_SCORE = 0.5;

// "either": front or side on are both fine (front is the default shown).
export type CameraView = "front" | "side" | "either";
export type Coverage = "upper_body" | "torso_and_hips" | "full_body";
// v0.158.0: "curl", the bicep curl: the hand stays under the shoulder, so it needs no room above.
export type Reach = "arm_up_forward" | "arm_up_side" | "leg_forward" | "stand_up" | "curl" | "squat" | "none";
export type Silhouette = "front_upper" | "front_standing" | "front_seated" | "side_upper" | "side_seated" | "side_standing";

export type PositionSetup = {
  view: CameraView;
  side: "left" | "right" | "both" | "center";
  posture: "seated" | "standing" | "either";
  coverage: Coverage;
  reach: Reach;
  /** v0.22.1 (the owner: place the patient once for the whole protocol): head room the later
   *  exercises need too (standing up, arms overhead), checked before the patient is placed. */
  room?: Reach[];
  /** The whole body is asked for because a later exercise needs it (this one doesn't). */
  forLater?: boolean;
  /** v0.54.0: the session plan's station. Exercises of one station share a placement: their room covers every
   *  movement done there, so the movement itself (`reach`) no longer separates them in `setupFamily`. */
  station?: string;
  /** v0.97.0: how high the arm goes in this exercise (degrees from straight down: the target, or the stretch), so the
   *  room asked for is the room the movement needs, not arms overhead. Unset: overhead. */
  reachDeg?: number;
  /** v0.100.0: the clinic's positioning spec for this exercise (positioningSpec.ts), the strictest of the station's
   *  exercises once merged by planSetup. Absent: the defaults. */
  spec?: PositioningSpec | null;
};

export type Arrow = "left" | "right" | "back" | "closer" | "turn" | "tilt_up" | "tilt_down" | "sit" | "stand" | null;

export type PositionIssue = {
  id: string;
  say: string;        // spoken and shown
  retry: string;      // a shorter repeat
  detail?: string;    // for the log only (v0.19.2: what the camera measured)
  /** v0.22.1: once placed, this doesn't stop the exercise (it is about room this movement doesn't use). */
  soft?: boolean;
  arrow: Arrow;       // in DISPLAY terms (screen left/right)
};

export type PositionAssessment = {
  ok: boolean;
  issue: PositionIssue | null;
  /** Body centre (x in 0..1 of width) and height span, for the stillness check. */
  body: { cx: number; top: number; bottom: number } | null;
  /** v0.98.0: a framing complaint that didn't stop placement, because the exercise can be measured (measurable.ts). */
  advice?: PositionIssue | null;
};

// ── What each exercise needs ────────────────────────────────

const ARM_FLEXION: MetricSource[] = ["rightArmElevationDeg", "leftArmElevationDeg", "bilateralArmElevationDeg"];
const ARM_ABDUCTION: MetricSource[] = ["rightShoulderAbductionDeg", "leftShoulderAbductionDeg", "bilateralShoulderAbductionDeg"];
const KNEE: MetricSource[] = ["rightKneeExtensionDeg", "leftKneeExtensionDeg", "bilateralKneeExtensionDeg", "kneeToHipExtensionScore"];

/** v0.150.0 (the owner: "full body from head to toe including all measurement points must be visible either sitting
 *  or standing"): the calibration's first step. On (the Coach Lab's `fullBodyOn`, set by SessionRunner), every exercise
 *  is placed with the whole body in the picture and every measurement point seen. */
export const CALIBRATION = { fullBody: false };
export function setFullBody(on: boolean) { CALIBRATION.fullBody = on; }
/** The points the whole body means: the head, both hips, knees and feet, and the arm not exercising (facing the camera;
 *  side on, the far arm hides behind the body). */
export function fullBodyPoints(view: string, coverage: Coverage = "full_body"): PointGroup[] {
  // v0.159.0 (the owner, after the curl run on 2026-12-28: "arms need head to hips"): an upper-body exercise needs the
  // head, the hips and the arms, not the knees and feet (side on, standing, they kept slipping out of the picture's
  // bottom, and every slip lost the placement).
  if (coverage === "upper_body") return view === "side" ? ["head", "hips"] : ["head", "hips", "other_arm"];
  return view === "side" ? ["head", "hips", "knees", "ankles"] : ["head", "hips", "knees", "ankles", "other_arm"];
}

/** v0.150.0: the checklist on the camera while the patient gets into position: each part lights green once it is in the
 *  picture and seen clearly (the same test as `missingPoints`: score and distance from the edge). */
export const BODY_PARTS: Array<{ label: string; points: string[] }> = [
  { label: "Head", points: ["nose"] },
  { label: "Hands", points: ["left_wrist", "right_wrist"] },
  { label: "Hips", points: ["left_hip", "right_hip"] },
  { label: "Knees", points: ["left_knee", "right_knee"] },
  { label: "Feet", points: ["left_ankle", "right_ankle"] },
];
export function bodyParts(frame: { personDetected?: boolean; landmarks?: unknown } | null, minScore = 0.5, edge = 0.02, sideOn = false, coverage: Coverage = "full_body"): Array<{ label: string; seen: boolean }> {
  const lm = (frame?.personDetected ? frame.landmarks : null) as Record<string, { x: number; y: number; score?: number } | undefined> | null;
  const inside = (k: string) => {
    const p = lm?.[k];
    return !!p && (p.score ?? 0) >= minScore && p.x >= edge && p.x <= 1 - edge && p.y >= edge && p.y <= 1 - edge;
  };
  // v0.152.0: side on, the far limb is hidden: either of a pair is enough (as missingPoints).
  // v0.159.0: an upper-body exercise lists only what it needs (head, hands, hips).
  const parts = coverage === "upper_body" ? BODY_PARTS.filter((b) => b.label !== "Knees" && b.label !== "Feet") : BODY_PARTS;
  return parts.map((b) => ({ label: b.label, seen: sideOn && b.points.length === 2 ? b.points.some(inside) : b.points.every(inside) }));
}

export function positionSetupFor(p: ExercisePrescription): PositionSetup {
  const own = { ...setupOf(p), ...(p.positioning ? { spec: p.positioning } : {}) };
  // v0.41.0: a Library capture needs the whole body, head to feet, seated or standing (cleaner data: the posture is
  // seen, not guessed from the upper body).
  if (CALIBRATION.fullBody) {
    const base = own.spec ?? defaultPositioning();
    const must = fullBodyPoints(own.view, own.coverage);
    return { ...own, coverage: own.coverage === "upper_body" ? "upper_body" : "full_body", spec: { ...base, mustSee: POINT_GROUPS.filter((g) => base.mustSee.includes(g) || must.includes(g)) } };
  }
  return p.wholeBody ? { ...own, coverage: "full_body" } : own;
}

/** v0.97.0: how high an arm exercise takes the arm: the higher of the target and the stretch, plus a margin. */
function armReach(p: ExercisePrescription): number | undefined {
  const t = Math.max(p.targetThreshold ?? 0, (p as { encourageThreshold?: number | null }).encourageThreshold ?? 0);
  return t > 0 ? Math.min(180, t + (p.positioning?.reachMarginDeg ?? REACH_MARGIN_DEG)) : undefined;
}
/** Degrees above the target the room allows for (a patient going a little past it). */
export const REACH_MARGIN_DEG = 15;
/** v0.97.0: the smallest torso (shoulders to hips, in picture heights) the joints are still tracked well at. */
export const MIN_TORSO = 0.12;

function setupOf(p: ExercisePrescription): PositionSetup {
  const metric = p.target.metric;
  const side = p.side;
  const posture = (p.framing?.requiredStartPosture ?? p.posture ?? "either") as PositionSetup["posture"];

  if (p.template === "rise_hold_lower") {
    // Sit to stand: side on, whole body, room to stand up.
    return { view: "side", side: "center", posture: "seated", coverage: "full_body", reach: "stand_up" };
  }
  if (KNEE.includes(metric)) {
    // The lower leg swings toward a front camera, so knees are measured side on.
    return { view: "side", side, posture: "seated", coverage: "torso_and_hips", reach: "leg_forward" };
  }
  if (ARM_FLEXION.includes(metric)) {
    // Side on reads the angle directly. Facing the camera it is worked out
    // from the elbow's height (lib/biomechanics/flexionView.ts): a little
    // coarser near overhead, but patients can watch the screen. The
    // physio picks with camera_position; side on unless they chose.
    const view: CameraView = p.camera ?? "side";
    // v0.21.0 (physio testers): standing, the whole body must be in view, feet included, so the
    // coach can see the patient really is standing; seated, the upper body is enough.
    return { view, side, posture, coverage: "upper_body", reach: "arm_up_forward", reachDeg: armReach(p) };
  }
  if (metric === "sideBendLeftDeg" || metric === "sideBendRightDeg") {
    // v0.28.0: facing the camera, shoulders and hips in view, room above for the arm reaching over.
    return { view: "front", side, posture, coverage: "torso_and_hips", reach: "arm_up_side" };
  }
  if (ARM_ABDUCTION.includes(metric)) {
    return { view: "front", side, posture, coverage: "upper_body", reach: "arm_up_side", reachDeg: armReach(p) };
  }
  // v0.158.0 (streamlining): a movement the lines above don't name is set up from its own file's `camera`
  // (lib/exercises/movements/), so a new movement needs nothing here.
  const cam = ruleForMetric(metric)?.camera;
  if (cam) {
    const view: CameraView = cam.physioPicksView ? p.camera ?? cam.view : cam.view;
    return { view, side: cam.centered ? "center" : side, posture: cam.posture === "prescribed" ? posture : cam.posture,
      coverage: cam.coverage, reach: cam.reach };
  }
  return { view: "front", side, posture, coverage: (p.framing?.requiredCoverage as Coverage) ?? "upper_body", reach: "none" };
}

// v0.22.1: 0.5 (was 0.45; run A-D72C855F read 0.46-0.48 again and again, side on in a swivel chair).
export const SIDE_ON_BELOW = 0.5;
/** v0.153.0: once placed, side on still holds up to this (a lean forward or a slight turn while standing up). */
export const SIDE_ON_PLACED = 0.62;
/** v0.153.0: facing the camera: shoulders at least this share of the torso to be placed, and this to stay placed. */
export const FACING_TO_PLACE = 0.5;
export const FACING_PLACED = 0.36;
/**
 * v0.114.0 (run A-880C2AA6: seated 30-45° to the camera, placed in 2.2 s as "facing" and measured as if square on):
 * facing the camera, the nose sits over the shoulders' middle; turned, it moves off it. Turned past this many shoulder
 * widths is `turned_away`. On the saved recordings facing the camera, arm exercises read 0.02-0.08 (median) and at most
 * 0.15 (90th percentile); that run 0.29-0.39. Shoulder width per torso length can't see it (0.56-1.27 in that run).
 */
export const TURNED_OVER = 0.25;
export const TURNED_LINE = "You're turned to one side. Turn your chair so you face the camera straight on.";
export const TURNED_RETRY = "Face the camera straight on, with your chest and face toward it.";
/** How far the body is turned from the camera: the nose's distance from the shoulders' middle, in shoulder widths
 *  (null when the nose or a shoulder isn't seen). Picture-proportion x (`aspect` = width / height). */
export function turnOf(lm: Record<string, { x: number; y: number; score?: number } | undefined>, aspect = 16 / 9, minScore = POSITION_MIN_SCORE): number | null {
  const ok = (k: string) => (lm[k]?.score ?? 0) >= minScore;
  if (!ok("nose") || !ok("left_shoulder") || !ok("right_shoulder")) return null;
  const span = Math.abs(lm.left_shoulder!.x - lm.right_shoulder!.x) * aspect;
  if (span < 1e-3) return null;
  return Math.abs(lm.nose!.x - (lm.left_shoulder!.x + lm.right_shoulder!.x) / 2) * aspect / span;
}
/** v0.62.1: a "torso and hips" set-up needs this many torso lengths below the hips in the picture (the top of the lap). */
export const LAP_BELOW_HIPS = 0.25;

const COVER_RANK: Record<string, number> = { upper_body: 0, torso_and_hips: 1, full_body: 2 };

/**
 * One placement for the whole protocol (v0.22.1, the owner's request): the camera is set up once
 * for everything the session will need, so the patient only turns their chair between exercises.
 * Coverage is the largest any exercise needs, and the head room includes standing up and arms
 * overhead when any exercise has them.
 */
export function planSetup(own: PositionSetup, plan: PositionSetup[], station?: string | null): PositionSetup {
  // v0.173.0 (Test 006, the last exercise: "please turn to face the camera", then placed side on in 1.5 s, and Both
  // Arms Raise measured side on until the session was given up): a station the plan names "front" ("front", "front#2")
  // is done facing the camera, even when its only exercise could be done either way; the patient was told to face it.
  if (own.view === "either" && station && /^front(#|$)/.test(station)) own = { ...own, view: "front" };
  if (!plan.length) return own;
  let coverage = own.coverage;
  for (const q of plan) if ((COVER_RANK[q.coverage] ?? 0) > (COVER_RANK[coverage] ?? 0)) coverage = q.coverage;
  const room = Array.from(new Set(plan.map((q) => q.reach).filter((r) => r === "stand_up" || r === "arm_up_forward" || r === "arm_up_side")))
    .filter((r) => r !== own.reach);
  const spec = mergePositioning([own.spec, ...plan.map((q) => q.spec)]);
  // v0.115.0 (run A-880C2AA6): a station is one position. Where its other exercises need the patient facing the
  // camera (and none side on), an "either" exercise there is done facing it too: the patient turned side on during
  // Left Arm Raise's calibration, "either" took it as a good view, and the check measured a side-on body against a
  // facing calibration for a minute, then failed. Now turning side on there loses the placement ("Turn to face the
  // screen."), and the calibration waits.
  const view = own.view === "either" && plan.some((q) => q.view === "front") && !plan.some((q) => q.view === "side") ? "front" : own.view;
  return { ...own, view, coverage, room, forLater: coverage !== own.coverage, ...(spec ? { spec } : {}) };
}

export function silhouetteFor(setup: PositionSetup): Silhouette {
  if (setup.view === "front" || setup.view === "either") {
    if (setup.coverage === "upper_body") return "front_upper";
    return setup.posture === "seated" ? "front_seated" : "front_standing";
  }
  if (setup.coverage === "upper_body") return "side_upper";
  return setup.posture === "standing" ? "side_standing" : "side_seated";
}

/** The camera-setup line shown before the patient steps in. */
export function setupInstruction(setup: PositionSetup): string {
  const where = setup.posture === "seated" ? "Sit on a chair" : setup.posture === "standing" ? "Stand" : "Sit or stand";
  const later = setup.forLater ? " Keep your feet in the picture: later exercises need them." : "";
  if (setup.view === "front" || setup.view === "either") return `${where} facing the screen, and fit yourself.${later}`;
  const s = setup.side === "right" ? "your right side" : setup.side === "left" ? "your left side" : "one side";
  return `${where} side-on, with ${s} toward the screen, and fit yourself.${later}`;
}

// ── One frame ───────────────────────────────────────────────

type P = { x: number; y: number };

const issue = (id: string, say: string, retry: string, arrow: Arrow): PositionIssue => ({ id, say, retry, arrow });

export const CUT_TOP_MARGIN = 0.05;
export const HANDS_CUT_LINE = "Your hands are going out of the top of the picture. Please move back a little, or tilt the camera up, so I can see your raised arms.";

/** v0.96.1: a whole arm (shoulder to wrist) is this many torso lengths, at most / at least. */
export const ARM_MAX_TORSO = 1.45;
export const ARM_MIN_TORSO = 0.9;

/** Side on: which side is toward the camera, from the way the nose and (seated) the knees point: "right" when they
 *  point to the camera picture's high x, "left" to low x, null when unclear or they disagree. Raw camera x (not the
 *  mirrored screen). v0.155.0. */
export const FACING_NOSE = 0.15;  // the nose's offset from the shoulders' middle, in torso lengths
export const FACING_KNEES = 0.5;  // the knees' offset from the hips' middle, in torso lengths (seated)
export function facingSideOf(lm: Record<string, { x: number; y: number; score?: number } | undefined>, A: number, torso: number): "right" | "left" | null {
  if (!(torso > 0)) return null;
  const ok = (k: string) => !!lm[k] && (lm[k]!.score ?? 0) >= POSITION_MIN_SCORE;
  const midX = (a: string, b: string) => (ok(a) && ok(b) ? ((lm[a]!.x + lm[b]!.x) / 2) * A : ok(a) ? lm[a]!.x * A : ok(b) ? lm[b]!.x * A : null);
  const vote = (dx: number | null, need: number) => (dx === null ? 0 : dx > need ? 1 : dx < -need ? -1 : 0);
  const sh = midX("left_shoulder", "right_shoulder"), hip = midX("left_hip", "right_hip"), knee = midX("left_knee", "right_knee");
  const nose = ok("nose") && sh !== null ? vote((lm.nose!.x * A - sh) / torso, FACING_NOSE) : 0;
  const knees = knee !== null && hip !== null ? vote((knee - hip) / torso, FACING_KNEES) : 0;
  if (nose !== 0 && knees !== 0 && nose !== knees) return null;
  const v = nose || knees;
  return v > 0 ? "right" : v < 0 ? "left" : null;
}

export function assessPosition(
  frame: PoseFrame | null,
  setup: PositionSetup,
  opts: { mirrored?: boolean; handsCut?: boolean; placed?: boolean } = {}
): PositionAssessment {
  const mirrored = opts.mirrored ?? true;
  // v0.45.1 (run A-F5D18BAB): the hands went out of the top of the picture during a rep (handsCut.ts). Until the
  // patient is placed again, room for the raised arms is enforced (not soft), with a little extra margin.
  const handsCut = !!opts.handsCut && setup.reach.startsWith("arm");
  if (!frame?.personDetected) {
    return { ok: false, body: null, issue: issue("no_person", "Step into view of the camera.", "I can't see you yet. Step in front of the camera.", null) };
  }

  const W = frame.sourceWidth ?? 0;
  const H = frame.sourceHeight ?? 0;
  const A = W > 0 && H > 0 ? W / H : 16 / 9; // frame width in body units
  const lm = frame.landmarks as Record<string, { x: number; y: number; score?: number } | undefined>;
  const score = (k: string) => lm[k]?.score ?? 0;
  const seen = (k: string) => !!lm[k] && score(k) >= POSITION_MIN_SCORE;
  const at = (k: string): P | null => (seen(k) ? { x: lm[k]!.x * A, y: lm[k]!.y } : null);
  const mid = (a: P | null, b: P | null): P | null => (a && b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : a ?? b);
  const dist = (a: P, b: P) => Math.hypot(a.x - b.x, a.y - b.y);

  const lSh = at("left_shoulder"), rSh = at("right_shoulder");
  const lHip = at("left_hip"), rHip = at("right_hip");
  const nose = at("nose");
  const shMid = mid(lSh, rSh);
  const hipMid = mid(lHip, rHip);

  // 1. In view enough to judge anything.
  if (!shMid || (!nose && !hipMid)) {
    return { ok: false, body: null, issue: issue("no_person", "Step into view of the camera.", "I can't see you yet. Step in front of the camera.", null) };
  }

  // Body scale: shoulder-to-hip length, or a guess from the head.
  const torso = hipMid ? dist(shMid, hipMid) : nose ? dist(nose, shMid) * 2.4 : 0.3;

  // Display direction of image-left (raw camera x small).
  const towardLowX: Arrow = mirrored ? "right" : "left"; // where raw-low-x appears on screen
  const towardHighX: Arrow = mirrored ? "left" : "right";

  // 2. Facing the right way.
  // v0.153.0 (the run on 2026-12-24: Side Bend Right lost its placement four times in 30 s, "Turn to face the screen."
  // while the patient leaned): the shoulders' span is their real distance, not its level part, so a lean or a tilt of the
  // shoulders doesn't read as turning away (leaning 35° cut the level span by a fifth).
  // (Side on is still judged by the level span, as before: the shoulders' height difference there is no lean.)
  const shoulderSpan = lSh && rSh ? Math.abs(lSh.x - rSh.x) : 0;
  const widthRatio = torso > 0 ? shoulderSpan / torso : 0; // ~0.7-0.9 facing, <0.3 side on
  const facingRatio = torso > 0 && lSh && rSh ? dist(lSh, rSh) / torso : 0;
  // v0.153.0 (the owner: "there has to be some forgiveness … not possible for a person to be perfectly facing straight"):
  // once placed, every exercise allows more turn before the placement is lost than it needs to be placed.
  const placed = !!opts.placed;
  const facingFront = !!(lSh && rSh) && facingRatio > (placed ? FACING_PLACED : FACING_TO_PLACE);
  // v0.19.2 (run A-0FAC12A3): 0.35 asked for a near-perfect profile; seated in a swivel chair the owner
  // could not get past "Turn sideways". Side on is now under SIDE_ON_BELOW; a knee or a stand reads
  // fine from a slightly turned view.
  // "Either" keeps a gap between side on and facing (0.45-0.5): half turned can't be measured.
  const sideOn = !(lSh && rSh) || widthRatio < (setup.view === "side" ? (placed ? SIDE_ON_PLACED : SIDE_ON_BELOW) : 0.45);

  if (setup.view === "front" && !facingFront) {
    return { ok: false, body: null, issue: issue("face_front", "Turn to face the screen.", "Turn so your whole front faces the screen.", "turn") };
  }
  // Either way round: half turned is the one view that can't be measured.
  // v0.36.2 (run A-51BBDC07): with either view allowed, a turn read mid-rep (the body twists as an arm lifts) no longer
  // stops the exercise once the patient is placed: these facing issues are soft (tolerated while locked).
  const eitherSoft = setup.view === "either";
  if (setup.view === "either" && !facingFront && !sideOn) {
    return { ok: false, body: null, issue: { ...issue("face_front", "Turn to face the screen.", "Turn so your whole front faces the screen.", "turn"), soft: true } };
  }
  if (setup.view === "side" || (setup.view === "either" && sideOn)) {
    const which = setup.side === "right" ? "right" : setup.side === "left" ? "left" : null;
    if (!sideOn) {
      const say = which ? `Turn sideways, so your ${which} side faces the screen.` : "Turn sideways to the screen.";
      return { ok: false, body: null, issue: { ...issue("turn_side", say, say, "turn"), detail: `shoulder width/torso ${widthRatio.toFixed(2)}, side on below ${SIDE_ON_BELOW}`, soft: eitherSoft } };
    }
    if (which) {
      // The side nearer the camera is the one BlazePose sees best.
      const near = (s: string) => score(`${s}_shoulder`) + score(`${s}_elbow`) + score(`${s}_hip`) + score(`${s}_knee`);
      const other = which === "right" ? "left" : "right";
      // v0.155.0 (the run on 2026-12-27: after Right Leg Straighten the patient stayed with their right side to the
      // camera, and Left Leg Straighten placed them and said "all set" for 20 s; the side scores were 3.4 against 4.0,
      // under the 0.45 gap): the way the body points says it too. Side on, the nose and (seated) the knees point the way
      // the patient faces: towards the camera's high x with the right side to it, low x with the left. When that clearly
      // says the other side, and nothing says this one, it is the wrong side whatever the scores.
      const facing = facingSideOf(lm, A, torso);
      if ((facing === other) || near(other) > near(which) + 0.45) {
        const say = `Turn around, so your ${which} side faces the screen.`;
        return { ok: false, body: null, issue: { ...issue("wrong_side", say, say, "turn"), soft: eitherSoft } };
      }
    }
  }

  // v0.114.0 (run A-880C2AA6): facing the camera means square on, not turned 30-45° (that still reads as "facing" by
  // the shoulders' width). Soft: tolerated once placed (an arm lift turns the head and body a little), so it holds
  // the placement and is said only while placing (and when a re-check sees it, setupWatch.ts `away`).
  if (setup.view === "front" || (setup.view === "either" && facingFront && !sideOn)) {
    const turn = turnOf(lm, A);
    if (turn !== null && turn > TURNED_OVER) {
      return { ok: false, body: null, issue: { ...issue("turned_away", TURNED_LINE, TURNED_RETRY, "turn"),
        detail: `nose ${turn.toFixed(2)} shoulder widths off the shoulders' middle, over ${TURNED_OVER}`, soft: true } };
    }
  }

  // Which way the patient faces in a side view (+1 = raw +x).
  const facingSign = nose && shMid ? Math.sign(nose.x - shMid.x) || 1 : 1;

  // Arm and leg lengths from what is seen, else from the torso.
  const armOf = (s: string): number | null => {
    const sh = at(`${s}_shoulder`), el = at(`${s}_elbow`), wr = at(`${s}_wrist`);
    return sh && el && wr ? dist(sh, el) + dist(el, wr) : null;
  };
  // v0.96.1 (run A-635414C9: seated well back, backlit, a wrist guessed down by the knees made the arm three torsos long
  // and "move further from the camera" was said to someone already far back): a seen arm is kept to what a body allows.
  const armSeen = Math.max(armOf("left") ?? 0, armOf("right") ?? 0);
  const arm = !armSeen ? torso * 1.15 : hipMid ? Math.min(Math.max(armSeen, torso * ARM_MIN_TORSO), torso * ARM_MAX_TORSO) : armSeen;
  const shinOf = (s: string): number | null => {
    const kn = at(`${s}_knee`), an = at(`${s}_ankle`);
    return kn && an ? dist(kn, an) : null;
  };
  const shin = Math.max(shinOf("left") ?? 0, shinOf("right") ?? 0) || torso * 0.9;

  // 3. Top to bottom, with room for the movement.
  const f = extractMovementFeatures(frame);
  // v0.173.0 (Test 006, Left Knee Raise after a seated curl: "move back or tilt the camera down, so I can see your
  // feet" for 20 s before "Please stand up"): a standing exercise asks a seated patient to stand first; the framing
  // for the standing body comes after (standing changes where the head and feet are anyway).
  if (setup.posture === "standing" && f.isSeated) {
    return { ok: false, body: null, issue: { ...issue("stand_up", "Please stand up.", "Stand up tall before we start.", "stand"), soft: setup.reach === "squat" && placed } };
  }
  // v0.45.1 (run A-F5D18BAB, sit to stand): room to stand up was added above the head of a patient already standing,
  // which no placement could give ("move further from the camera, so I can see room to stand up", again and again).
  // Standing, the head is already as high as it goes: no extra room; the posture check then asks them to sit.
  const standRoom = f.isStanding ? 0 : 0.75;
  const headTop = (nose ? nose.y : shMid.y - torso * 0.45) - torso * 0.3;
  let needTop = headTop;
  // v0.97.0 (run A-635414C9, the owner: "they moved back enough that they could easily execute the right arm raise …
  // you kept forcing them to align to the figure"): the room the arm needs is up to how high this exercise takes it
  // (`reachDeg`), the hand's height above the shoulder (arm x -cos), not arms fully overhead.
  const armUp = (deg: number | undefined) => arm * Math.max(0, -Math.cos(((deg ?? 180) * Math.PI) / 180));
  if (setup.reach === "arm_up_forward" || setup.reach === "arm_up_side") needTop = Math.min(headTop, shMid.y - armUp(setup.reachDeg));
  if (setup.reach === "stand_up") needTop = headTop - torso * standRoom;
  const ownTop = needTop;
  // Head room for the protocol's later exercises (planSetup): asked for only until placed.
  for (const r of setup.room ?? []) {
    if (r === "stand_up") needTop = Math.min(needTop, headTop - torso * standRoom);
    if (r === "arm_up_forward" || r === "arm_up_side") needTop = Math.min(needTop, shMid.y - armUp(setup.reachDeg));
  }

  const lowest = (names: string[]): number | null => {
    const ys = names.map((n) => at(n)?.y).filter((v): v is number => typeof v === "number");
    return ys.length ? Math.max(...ys) : null;
  };
  let needBottom: number;
  let bottomMissing = false;
  if (setup.coverage === "upper_body") {
    const hy = lowest(["left_hip", "right_hip"]);
    needBottom = hy ?? shMid.y + torso;
    bottomMissing = hy === null;
  } else if (setup.coverage === "torso_and_hips" && setup.reach !== "leg_forward") {
    // v0.62.1 (run A-C6F01AAD, seated arms out): the hips and the top of the lap, not the feet (knees still need them). It asked for the feet,
    // and the lock then came on a flicker of guessed ankles while the patient was still moving back.
    const hy = lowest(["left_hip", "right_hip"]);
    needBottom = hy === null ? shMid.y + torso : hy + torso * LAP_BELOW_HIPS;
    bottomMissing = hy === null;
  } else {
    const ay = lowest(["left_ankle", "right_ankle"]);
    // Need the feet: if they are not seen, they are off the bottom.
    needBottom = ay ?? 1.06;
    bottomMissing = ay === null;
  }

  const M = 0.03;
  const span = needBottom - needTop;
  const topOut = needTop < (handsCut ? M + CUT_TOP_MARGIN : M);
  const bottomOut = needBottom > 1 - M || bottomMissing;
  const feetWord = setup.coverage === "upper_body" || (setup.coverage === "torso_and_hips" && setup.reach !== "leg_forward") ? "your hips" : "your feet";

  if (span > 1 - 2 * M || (topOut && bottomOut)) {
    const room = setup.reach === "stand_up" ? "room to stand up" : setup.reach.startsWith("arm") ? "your arms when you lift them" : feetWord;
    return {
      ok: false, body: null,
      issue: { ...issue("too_close", handsCut ? HANDS_CUT_LINE : `Move further from the camera, so I can see ${room}.`, "A little further back from the camera, please.", "back"), soft: !handsCut && (setup.reach === "stand_up" || setup.reach.startsWith("arm")) },
    };
  }
  // Once placed (v0.22.1, run A-D72C855F: "lots of interruptions on tilting the camera"): the head
  // leaving the top while standing up in sit to stand, room kept only for later exercises, and feet
  // an arm exercise doesn't use no longer stop the exercise.
  // v0.24.2 (the owner): moving back fixes it as well as tilting, so the words offer both.
  // v0.36.2 (run A-51BBDC07: standing up mid-session, the head rose and "move back, or tilt the camera up" stopped every
  // rep): room for the arms fully overhead is asked for while placing; once placed, the targets (just above the
  // shoulder) are still in view, so it no longer stops the exercise.
  const softTop = !handsCut && (setup.reach === "stand_up" || ownTop >= M || setup.reach.startsWith("arm"));
  // v0.159.0: every upper-body exercise (the curl's reach is "curl", so it wasn't here and lost its placement to the feet).
  const softBottom = setup.reach.startsWith("arm") || setup.coverage === "upper_body" || !!setup.forLater;
  if (topOut) {
    const what = setup.reach.startsWith("arm") ? "your raised arms" : setup.reach === "stand_up" ? "your head when you stand" : "your head";
    return { ok: false, body: null, issue: { ...issue("tilt_up", handsCut ? HANDS_CUT_LINE : `Move back a little, or tilt the camera up, so I can see ${what}.`, "Move back a little, or tilt the camera up.", "tilt_up"), soft: softTop } };
  }
  if (bottomOut) {
    return { ok: false, body: null, issue: { ...issue("tilt_down", `Move back a little, or tilt the camera down, so I can see ${feetWord}.`, "Move back a little, or tilt the camera down.", "tilt_down"), soft: softBottom } };
  }

  // 4. Not too far: the needed span (body plus the movement's reach)
  // should fill a fair part of the frame. Below this the joints get too
  // small for steady tracking (a torso of roughly 1/7 of the frame).
  // v0.97.0: judged by the body's own size (the joints are tracked well down to MIN_TORSO), not by how much of the
  // picture the outline fills: run A-635414C9's patient, torso 0.22 of the picture, was asked to come closer.
  if (torso < MIN_TORSO) {
    return { ok: false, body: null, issue: issue("too_far", "Come a little closer to the camera.", "A little closer to the camera, please.", "closer") };
  }

  // 5. Left and right: the body, plus where the movement reaches.
  const xs: number[] = [shMid.x];
  for (const k of ["left_shoulder", "right_shoulder", "left_hip", "right_hip", "nose", "left_knee", "right_knee", "left_ankle", "right_ankle"]) {
    const p = at(k);
    if (p) xs.push(p.x);
  }
  let needLeft = Math.min(...xs);
  let needRight = Math.max(...xs);
  if (setup.reach === "arm_up_side") {
    const lsx = lSh?.x ?? shMid.x, rsx = rSh?.x ?? shMid.x;
    const out = arm * Math.sin((Math.min(90, setup.reachDeg ?? 90) * Math.PI) / 180);
    if (setup.side !== "left") needLeft = Math.min(needLeft, Math.min(lsx, rsx) - out);    // patient's right arm: image-left
    if (setup.side !== "right") needRight = Math.max(needRight, Math.max(lsx, rsx) + out); // patient's left arm: image-right
  }
  if (setup.reach === "arm_up_forward" && sideOn) {
    // Side on the raised arm reaches out in front; facing the camera it
    // comes toward the lens and needs no room to the side.
    if (facingSign > 0) needRight = Math.max(needRight, shMid.x + arm);
    else needLeft = Math.min(needLeft, shMid.x - arm);
  }
  if (setup.reach === "leg_forward") {
    const kx = mid(at("left_knee"), at("right_knee"))?.x ?? shMid.x;
    if (facingSign > 0) needRight = Math.max(needRight, kx + shin);
    else needLeft = Math.min(needLeft, kx - shin);
  }

  const leftOut = needLeft < M * A;
  const rightOut = needRight > A * (1 - M);
  const cx = (needLeft + needRight) / 2;

  if ((leftOut && rightOut) || needRight - needLeft > A * (1 - 2 * M)) {
    return { ok: false, body: null, issue: issue("too_close_wide", "Move further from the camera, so your arms fit when you lift them.", "A little further back from the camera, please.", "back") };
  }
  // Off-centre by more than a fifth of the frame, or about to leave an edge.
  // v0.97.0: only when the body or its movement would leave the picture (off centre alone is measured fine).
  if (leftOut || rightOut) {
    const needHigherX = leftOut || (!rightOut && cx < A / 2);
    // Front view: say it in the patient's own terms. Facing the camera,
    // raw image-left is the patient's RIGHT, so to move to higher x they
    // step to their LEFT. Side view: say it in screen terms.
    const arrow = needHigherX ? towardHighX : towardLowX;
    if (setup.view === "front" || (setup.view === "either" && facingFront)) {
      const dir = needHigherX ? "left" : "right";
      return { ok: false, body: null, issue: issue(`move_${dir}`, `Take a small step to your ${dir}.`, `A little more to your ${dir}.`, arrow) };
    }
    const scr = arrow === "left" ? "left" : "right";
    return { ok: false, body: null, issue: issue(`shift_${scr}`, `Move a little toward the ${scr} side of the screen.`, `A little more toward the ${scr}.`, arrow) };
  }

  // 6. Seated / standing (f, above).
  // Leg extensions: a straightened knee reads "standing" from the knee angle (run A-D72C855F told a
  // patient doing Both Legs Straight to sit down). Seated, the thigh stays level; standing, it hangs down.
  const thighLevel = (() => {
    const h = mid(at("left_hip"), at("right_hip")), k = mid(at("left_knee"), at("right_knee"));
    if (!h || !k) return null;
    const len = dist(h, k);
    return len > 1e-3 ? (k.y - h.y) / len < 0.7 : null;
  })();
  if (setup.posture === "seated" && f.isStanding && !(setup.reach === "leg_forward" && thighLevel !== false)) {
    // v0.173.1 (Test 007: standing up in Sit to Stand lost the placement, "Please sit down on your chair", five times, and
    // the reps paused): for an exercise that stands up, standing once placed is the movement, tolerated (soft).
    return { ok: false, body: null, issue: { ...issue("sit_down", "Please sit down on your chair.", "Sit down on the chair before we start.", "sit"), soft: setup.reach === "stand_up" && placed } };
  }
  if (setup.posture === "standing" && f.isSeated) {
    return { ok: false, body: null, issue: { ...issue("stand_up", "Please stand up.", "Stand up tall before we start.", "stand"), soft: setup.reach === "squat" && placed } };
  }
  // v0.42.3 (the owner: "it can enforce the requirement"): when the whole body is wanted and the session needs one
  // posture, it must be SEEN before placement locks; with the legs not readable, nothing says they are seated or standing.
  // Soft once placed (a reading lost mid-movement doesn't stop the exercise).
  if (setup.coverage === "full_body" && setup.posture !== "either" && !f.isSeated && !f.isStanding) {
    const how = setup.posture === "seated" ? "sitting" : "standing";
    return { ok: false, body: null, issue: { ...issue("posture_unseen", `I can't tell yet that you're ${how}. Make sure your legs and feet are in the picture.`, "Your legs and feet in the picture, please.", null), soft: true } };
  }

  return { ok: true, issue: null, body: { cx: cx / A, top: needTop, bottom: needBottom } };
}

// ── Over time ───────────────────────────────────────────────

export const ISSUE_SETTLE_MS = 500;   // a new instruction must last this long to show
export const LOCK_STILL_MS = 1500;    // good + still this long to lock in
export const UNLOCK_AFTER_MS = 3000;
/** v0.97.0: a bad reading this short, while holding still to lock, doesn't start the lock over. */
export const BAD_GRACE_MS = 400;
/** v0.97.0: moving more than this share of the body's height starts the hold-still over. */
export const MOVED_SHARE = 0.2;  // once locked, a real problem must last this long

// Once locked in, these no longer interrupt the exercise: drifting a little
// off centre, or a little nearer or further, doesn't stop the camera from
// measuring. (They used to unlock after 1.2 s, so the slightest shift
// stopped the exercise and brought the guide back.) Only real problems
// (out of view, turned the wrong way, cut off by the frame, wrong posture)
// unlock, and only after UNLOCK_AFTER_MS.
export const TOLERATED_WHEN_LOCKED = new Set([
  "move_left", "move_right", "shift_left", "shift_right", "too_far", "hold_still",
]);

export type PositionState = "adjusting" | "hold_still" | "locked";

export type TrackedPosition = {
  state: PositionState;
  issue: PositionIssue | null;  // the steady instruction (null when good)
  progress: number;             // 0..1 toward locking in
};

const HOLD_STILL: PositionIssue = {
  id: "hold_still",
  say: "That's it. Hold still for a moment.",
  retry: "Hold still for a moment.",
  arrow: null,
};

export class PositionTracker {
  private shown: PositionIssue | null = null;
  private candidate: PositionIssue | null = null;
  private candidateSince = 0;
  private okSince: number | null = null;
  private anchor: PositionAssessment["body"] = null;
  private locked = false;
  private badSince: number | null = null;
  private badFrameSince: number | null = null;

  reset(): void {
    this.shown = null;
    this.candidate = null;
    this.okSince = null;
    this.anchor = null;
    this.locked = false;
    this.badSince = null;
    this.badFrameSince = null;
  }

  isLocked(): boolean {
    return this.locked;
  }

  /** The instruction being shown now (its id), if any. */
  showing(): string | null {
    return this.shown?.id ?? null;
  }

  update(a: PositionAssessment, nowMs: number): TrackedPosition {
    if (this.locked) {
      if (a.ok || (a.issue && (TOLERATED_WHEN_LOCKED.has(a.issue.id) || a.issue.soft))) {
        this.badSince = null;
        return { state: "locked", issue: null, progress: 1 };
      }
      this.badSince ??= nowMs;
      if (nowMs - this.badSince < UNLOCK_AFTER_MS) return { state: "locked", issue: null, progress: 1 };
      this.locked = false;
      this.okSince = null;
      this.shown = a.issue;
      this.candidate = a.issue;
      this.candidateSince = nowMs;
      return { state: "adjusting", issue: this.shown, progress: 0 };
    }

    // v0.97.0 (run A-635414C9: seated far back against bright light, single bad frames kept restarting the lock for
    // 30 s): a bad reading shorter than BAD_GRACE_MS while getting ready doesn't start it over.
    if (!a.ok && this.okSince !== null) {
      this.badFrameSince ??= nowMs;
      if (nowMs - this.badFrameSince < BAD_GRACE_MS) return { state: "hold_still", issue: HOLD_STILL, progress: Math.min(1, (nowMs - this.okSince) / LOCK_STILL_MS) };
    }
    if (a.ok) this.badFrameSince = null;
    if (!a.ok) {
      this.badFrameSince = null;
      this.okSince = null;
      this.anchor = null;
      // Debounce: switch to a different instruction only once it has lasted.
      if (!this.candidate || this.candidate.id !== a.issue?.id) {
        this.candidate = a.issue;
        this.candidateSince = nowMs;
      }
      if (!this.shown || this.shown.id === HOLD_STILL.id || nowMs - this.candidateSince >= ISSUE_SETTLE_MS) {
        this.shown = this.candidate;
      }
      return { state: "adjusting", issue: this.shown, progress: 0 };
    }

    // Good this frame: must stay good and still.
    // Moved (v0.97.0, run A-635414C9: the top edge, set by the hand's reach, jittered ±0.05 frame to frame and the lock
    // restarted for 9 s with the patient sitting still): the body's middle and centre line against a running average,
    // by a share of the body's height.
    let moved = false;
    if (this.anchor && a.body) {
      const span = Math.max(0.1, this.anchor.bottom - this.anchor.top);
      const tol = Math.max(0.05, span * MOVED_SHARE);
      const midA = (this.anchor.top + this.anchor.bottom) / 2, midB = (a.body.top + a.body.bottom) / 2;
      moved = Math.abs(a.body.cx - this.anchor.cx) > tol || Math.abs(midB - midA) > tol;
      if (!moved) {
        const k = 0.15;
        this.anchor = { cx: this.anchor.cx + (a.body.cx - this.anchor.cx) * k, top: this.anchor.top + (a.body.top - this.anchor.top) * k,
          bottom: this.anchor.bottom + (a.body.bottom - this.anchor.bottom) * k };
      }
    }
    if (this.okSince === null || moved) {
      this.okSince = nowMs;
      this.anchor = a.body;
    }
    this.candidate = null;
    this.shown = HOLD_STILL;
    const progress = Math.min(1, (nowMs - this.okSince) / LOCK_STILL_MS);
    if (progress >= 1) {
      this.locked = true;
      // v0.104.1: a bad spell from before (the last time it was locked) must not count: it unlocked on the first bad
      // frame after locking again, without UNLOCK_AFTER_MS.
      this.badSince = null;
      this.shown = null;
      return { state: "locked", issue: null, progress: 1 };
    }
    return { state: "hold_still", issue: HOLD_STILL, progress };
  }
}

// Set-ups that need the patient in the same place. Facing the camera,
// which arm moves doesn't change where to sit; side on, the side does.
// v0.44.2 (run A-12D1914B): "either" leaves the side out too; whether this patient's facing suits
// the new exercise is checked on the frame itself (FACING_ISSUES). Right then left arm raises facing
// the camera dropped the placement and said "Hold still for a moment" between them.
export function setupFamily(s: PositionSetup): string {
  // v0.54.0: within a station the placement already has room for every movement done there (`planSetup`), so moving
  // from arms out to arms forward keeps it (it was placed again for each movement).
  // v0.55.1 (run A-80B599BE): the station already says which way to face and which side, so the view and side (front
  // vs either, a leg's side vs "both" or "center") no longer count: it was placed again 4 times within a station.
  if (s.station) return [`station:${s.station}`, s.posture, s.coverage].join("|");
  return [s.view, s.view === "side" ? s.side : "", s.posture, s.coverage, s.reach].join("|");
}
export const FACING_ISSUES = new Set(["face_front", "turn_side", "wrong_side", "turned_away"]);
