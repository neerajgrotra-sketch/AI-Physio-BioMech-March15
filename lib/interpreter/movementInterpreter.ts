import { nextPath, pathVerdict, nextAbdPath, abdVerdict, emptyAbdPath } from "@/lib/interpreter/liftPath";
import { nextRest, nextResettle, restSharePerFrame } from "@/lib/interpreter/restEstimate";
import { bothKnees } from "@/lib/biomechanics/legReach";
import { updateRepState } from "@/lib/interpreter/repStateMachine";
import type { MovementFeatures } from "@/lib/types/movement";
import type { CoachingCode } from "@/lib/types/coaching";
import type { ExercisePrescription, MetricSource } from "@/lib/types/exercise";
import type {
  RuntimeEvaluationResult,
  RuntimeFrameContext,
  RuntimeRepState
} from "@/lib/engine/runtimeTypes";

export type InterpreterOutput = RuntimeEvaluationResult & {
  primaryIssue: CoachingCode;
};

function buildResult(
  repState: RuntimeRepState,
  activeMetricValue: number | null,
  holdRemainingMs: number | null,
  primaryIssue: CoachingCode
): InterpreterOutput {
  return {
    repState,
    activeMetricValue,
    holdRemainingMs,
    isComplete: repState.phase === "complete",
    primaryIssue
  };
}

export function getMetricValue(
  features: MovementFeatures,
  metric: MetricSource
): number | null {
  switch (metric) {
    case "rightArmElevationDeg":
      return features.rightArmElevationDeg;

    case "leftArmElevationDeg":
      return features.leftArmElevationDeg;

    case "bilateralArmElevationDeg":
      return features.bilateralArmElevationDeg;

    case "rightShoulderAbductionDeg":
      return features.rightShoulderAbductionDeg;

    case "leftShoulderAbductionDeg":
      return features.leftShoulderAbductionDeg;

    case "bilateralShoulderAbductionDeg":
      return features.bilateralShoulderAbductionDeg;

    case "rightElbowAngleDeg":
      return features.rightElbowAngleDeg;

    case "leftElbowAngleDeg":
      return features.leftElbowAngleDeg;

    case "torsoLeanDeg":
      return features.torsoLeanDeg;

    case "shoulderTiltDeg":
      return features.shoulderTiltDeg;

    case "sideBendLeftDeg":
      return features.sideBendLeftDeg;

    case "sideBendRightDeg":
      return features.sideBendRightDeg;

    case "rightWristToShoulderDy":
      return features.rightWristToShoulderDy;

    case "leftWristToShoulderDy":
      return features.leftWristToShoulderDy;

    case "hipCenterY":
      return features.hipCenterY;

    case "hipHeightNormalized":
      return features.hipHeightNormalized;

    case "hipCenterVelocityY":
      return features.hipVelocityY;

    case "kneeToHipExtensionScore": {
      const left = features.kneeAngleLeft;
      const right = features.kneeAngleRight;

      if (left === null && right === null) return null;
      if (left === null) return right;
      if (right === null) return left;

      return (left + right) / 2;
    }

    case "rightKneeExtensionDeg":
      return features.kneeAngleRight;

    case "leftKneeExtensionDeg":
      return features.kneeAngleLeft;

    case "bilateralKneeExtensionDeg": {
      // Both legs must straighten: the lower of the two counts.
      // v0.55.1: a knee that reads straight with the leg pointing down isn't believed (legReach.ts).
      const { left: l, right: r } = bothKnees(features);
      if (l === null || r === null) return null;
      return Math.min(l, r);
    }

    case "rightWristAboveShoulder":
    case "leftWristAboveShoulder":
    default:
      return null;
  }
}

export function getEffectiveActiveMetricValue(
  features: MovementFeatures,
  prescription: ExercisePrescription
): number | null {
  if (
    prescription.side === "both" &&
    prescription.target.metric === "bilateralArmElevationDeg"
  ) {
    const left = features.leftArmElevationDeg;
    const right = features.rightArmElevationDeg;
    if (left === null || right === null) return null;
    return Math.min(left, right);
  }

  if (
    prescription.side === "both" &&
    prescription.target.metric === "bilateralShoulderAbductionDeg"
  ) {
    const left = features.leftShoulderAbductionDeg;
    const right = features.rightShoulderAbductionDeg;
    if (left === null || right === null) return null;
    return Math.min(left, right);
  }

  return getMetricValue(features, prescription.target.metric);
}

/** The other arm's elevation for a one-arm exercise (null if both arms, or not seen). */
function oppositeArm(features: MovementFeatures, prescription: ExercisePrescription): number | null {
  // v0.19.1: abduction watches the other arm's abduction angle, as the coach's wrong-arm
  // call does; the drop-based elevation rose 10° on the resting arm whenever the shoulders
  // tilted with the working arm high (run A-121F5771).
  if (isAbduction(prescription)) {
    if (prescription.side === "right") return features.leftShoulderAbductionDeg;
    if (prescription.side === "left") return features.rightShoulderAbductionDeg;
    return null;
  }
  if (prescription.side === "right") return features.leftArmElevationDeg;
  if (prescription.side === "left") return features.rightArmElevationDeg;
  return null;
}

/**
 * The other arm must stay where it was: it may not rise more than the
 * limit (maxOppositeArmElevationDeg, 35°) above where it rested when the
 * rep started. It used to be an absolute 35°, and a seated patient with
 * hands on the lap rests the other arm at 40-60°, so every rep failed
 * "keep the other arm still" at the moment it should have counted.
 */
function getIsolationOk(
  features: MovementFeatures,
  prescription: ExercisePrescription,
  oppositeRest: number | null
): boolean {
  const limit = prescription.qualityLimits?.maxOppositeArmElevationDeg;
  if (limit === undefined) return true;
  const opposite = oppositeArm(features, prescription);
  if (opposite === null) return true;
  return opposite <= Math.max(limit, (oppositeRest ?? 0) + limit);
}

// A forward raise may drift this far toward the side (0 = straight in
// front, 90 = straight out); beyond it the arm is going out to the side (a
// different exercise, abduction). In the owner's first 3D run, forward
// raises read 30-38° and sideways ones 80-90°; 60 sits clearly between
// (45 wrongly failed two forward reps).
// 0 = straight in front, 90 = straight out to the side. 75 accepts the slightly
// outward lift many patients have (was 60: the owner's run had holds wavering
// at 55-75° on genuine forward raises). Set from the Coach Lab (setMaxPlaneDeg).
export const MAX_PLANE_DEG_FLEXION = 75;
export const LEAN_ABOVE_REST = 12;
let maxPlaneDeg = MAX_PLANE_DEG_FLEXION;
export function setMaxPlaneDeg(deg: number): void { maxPlaneDeg = Math.max(30, Math.min(90, deg)); }
export const maxPlaneNow = () => maxPlaneDeg;

// v0.16.2: "forward" as this patient's camera sees each arm today. BlazePose's
// 3D estimate of the shoulder line swings with how the patient sits, so a
// forward raise read 61-66° one run and 83° (right) / 28° (left) the next
// (runs A-30156354, A-19D3F7EA). The range check ("lift it forward") gives
// each arm's forward reading; where it is above the usual (NOMINAL_FORWARD),
// the sideways limit moves up by the difference, by FORWARD_SHIFT_MAX at most,
// so a real side raise still fails. Set by the screen after the range check.
export const NOMINAL_FORWARD_DEG = 40;
export const FORWARD_SHIFT_MAX = 25;
const forwardRef: Record<"right" | "left", number | null> = { right: null, left: null };
export function setForwardRef(side: "right" | "left", deg: number | null): void { forwardRef[side] = deg; }
export const forwardRefNow = () => ({ ...forwardRef });
/** The sideways limit for one arm: the allowance, moved up by its forward reading today. */
export function planeLimitFor(side: "right" | "left"): number {
  const ref = forwardRef[side];
  const shift = ref === null ? 0 : Math.max(0, Math.min(FORWARD_SHIFT_MAX, ref - NOMINAL_FORWARD_DEG));
  return maxPlaneDeg + shift;
}
// v0.17.0, abduction: the arm should go out to the side. A plane reading well
// under this arm's sideways reading from its range check ("lift it out to the
// side") means it is drifting in front; without a range check, under
// ABDUCTION_MIN_PLANE. Coaching only for now (no rep fails on it) until real
// recordings show how sideways reads.
export const ABDUCTION_MIN_PLANE = 45;
export const ABDUCTION_FRONT_MARGIN = 40;
const sideRef: Record<"right" | "left", number | null> = { right: null, left: null };
export function setSideRef(side: "right" | "left", deg: number | null): void { sideRef[side] = deg; }
export const sideRefNow = () => ({ ...sideRef });
export function abductionInFront(side: "right" | "left", plane: number | null): boolean | null {
  if (plane === null) return null;
  const ref = sideRef[side];
  const limit = ref === null ? ABDUCTION_MIN_PLANE : Math.min(ABDUCTION_MIN_PLANE + 20, Math.max(25, ref - ABDUCTION_FRONT_MARGIN));
  return plane < limit;
}
const planeLimitForRx = (p: ExercisePrescription) =>
  p.side === "right" ? planeLimitFor("right") : p.side === "left" ? planeLimitFor("left") : Math.min(planeLimitFor("right"), planeLimitFor("left"));

/**
 * Forward raises facing the camera: what is wrong with the arm's form now,
 * if anything. "plane": going out to the side, not forward. "elbow": the
 * elbow is bent (the owner's test: lifting only the upper arm to the marker
 * with the forearm hanging down was accepted). The hold only runs while
 * there is no issue (repStateMachine).
 */
export type FormIssue = "plane" | "elbow" | null;
function liftPlane(features: MovementFeatures, prescription: ExercisePrescription): number | null {
  const m = prescription.target.metric;
  if (m !== "rightArmElevationDeg" && m !== "leftArmElevationDeg" && m !== "bilateralArmElevationDeg") return null;
  const r = features.rightArmPlaneDeg, l = features.leftArmPlaneDeg;
  if (prescription.side === "right") return r;
  if (prescription.side === "left") return l;
  return r === null || l === null ? (r ?? l) : Math.max(r, l);
}
// Whether the current lift went up out to the side (liftPath.ts), for the
// coach and the caption. Set each frame by the interpreter.
let pathSideways = false;
export const pathSidewaysNow = () => pathSideways;
// v0.18.0: abduction that went up in front (a forward raise): it won't count.
let abdFront = false;
export const abdFrontNow = () => abdFront;
const isAbduction = (p: ExercisePrescription) => {
  const m = p.target.metric;
  return m === "rightShoulderAbductionDeg" || m === "leftShoulderAbductionDeg" || m === "bilateralShoulderAbductionDeg";
};
function getFormIssue(features: MovementFeatures, prescription: ExercisePrescription, sidewaysPath = false, inFront = false): FormIssue {
  const m = prescription.target.metric;
  const flexion = m === "rightArmElevationDeg" || m === "leftArmElevationDeg" || m === "bilateralArmElevationDeg";
  // Abduction lifted in front: a forward raise, whatever the arm does at the top.
  if (isAbduction(prescription)) return inFront ? "plane" : null;
  if (!flexion) return null;
  // Went up out to the side: a side raise, whatever the arm does at the top.
  if (sidewaysPath) return "plane";
  const sides =
    prescription.side === "right" ? ["right"] : prescription.side === "left" ? ["left"] : ["right", "left"];
  const plane = (s: string) => (s === "right" ? features.rightArmPlaneDeg : features.leftArmPlaneDeg);
  const bent = (s: string) => (s === "right" ? features.rightElbowBent : features.leftElbowBent);
  if (sides.some((s) => { const p = plane(s); return p !== null && p !== undefined && p > planeLimitFor(s as "right" | "left"); })) return "plane";
  if (sides.some((s) => bent(s) === true)) return "elbow";
  return null;
}

function getBilateralParticipationOk(
  features: MovementFeatures,
  prescription: ExercisePrescription
): boolean {
  if (prescription.side !== "both") return true;

  // Each side of whatever joint this exercise measures.
  const metric = prescription.target.metric;
  const [left, right] =
    metric === "bilateralShoulderAbductionDeg"
      ? [features.leftShoulderAbductionDeg, features.rightShoulderAbductionDeg]
      : metric === "bilateralKneeExtensionDeg" || metric === "kneeToHipExtensionScore"
      ? (() => { const k = bothKnees(features); return [k.left, k.right]; })()
      : [features.leftArmElevationDeg, features.rightArmElevationDeg];

  if (left === null || right === null) return false;

  const participationThreshold = prescription.startThreshold;
  const leftActive = left > participationThreshold;
  const rightActive = right > participationThreshold;

  return leftActive && rightActive;
}

function getRaiseLowerPrimaryIssue(
  repState: RuntimeRepState,
  personDetected: boolean,
  balanceOk: boolean,
  isolationOk: boolean,
  bilateralParticipationOk: boolean,
  prescription: ExercisePrescription,
  activeMetricValue: number | null
): CoachingCode {
  const isActivePhase =
    repState.phase === "lifting" ||
    repState.phase === "top" ||
    repState.phase === "holding";

  if (!personDetected) return "person_not_detected";
  if (repState.phase === "complete") return "exercise_complete";
  if (repState.justCompletedRep) return "good_rep";

  if (repState.justFailedRep) {
    if (repState.lastRepEvaluation.reason === "failed_hold") {
      return "rep_failed_hold";
    }
    if (repState.lastRepEvaluation.reason === "failed_height") {
      return "rep_failed_height";
    }
    if (repState.lastRepEvaluation.reason === "failed_balance") {
      return "rep_failed_balance";
    }
    if (repState.lastRepEvaluation.reason === "failed_isolation") {
      return "rep_failed_isolation";
    }
    if (
      repState.lastRepEvaluation.reason === "failed_bilateral_participation"
    ) {
      return "rep_failed_bilateral_participation";
    }
  }

  if (repState.justCompletedHold) return "hold_complete";
  if (!balanceOk) return "keep_balanced";

  if (isActivePhase && prescription.side !== "both" && !isolationOk) {
    return "wrong_side_participation";
  }

  if (isActivePhase && prescription.side === "both" && !bilateralParticipationOk) {
    return "other_side_not_active";
  }

  if (
    repState.phase === "lifting" &&
    activeMetricValue !== null &&
    activeMetricValue < prescription.targetThreshold
  ) {
    return "lift_higher";
  }

  if (repState.phase === "top") return "hold_position";
  if (repState.phase === "holding") return "keep_holding";
  if (repState.phase === "lowering") return "lower_slowly";
  if (repState.phase === "ready") return "start_exercise";

  return "idle";
}

function interpretRaiseHoldLower(
  currentRepState: RuntimeRepState,
  features: MovementFeatures,
  prescription: ExercisePrescription,
  frameContext: RuntimeFrameContext
): InterpreterOutput {
  const activeMetricValue = getEffectiveActiveMetricValue(features, prescription);

  // v0.19.3 (run A-0FAC12A3): leaning back is judged against how this patient sits, not an absolute
  // 20°: seated against a reclined chair back the owner sat at 15-20° and seven leg reps failed "lost
  // balance". The lean at rest is learned while waiting between reps; a rep may lean LEAN_ABOVE_REST more.
  const maxTorsoLeanDeg = prescription.qualityLimits?.maxTorsoLeanDeg;
  let leanRest = currentRepState.leanRest ?? null;
  if (features.torsoLeanDeg !== null && currentRepState.phase === "ready") {
    leanRest = leanRest === null ? features.torsoLeanDeg : leanRest + (features.torsoLeanDeg - leanRest) * restSharePerFrame();
  }
  const leanLimit = maxTorsoLeanDeg === undefined ? undefined : Math.max(maxTorsoLeanDeg, (leanRest ?? 0) + LEAN_ABOVE_REST);
  const balanceOk =
    leanLimit === undefined ||
    features.torsoLeanDeg === null ||
    features.torsoLeanDeg <= leanLimit;

  // Where the other arm rests: learned slowly while waiting for a rep
  // (lib/interpreter/restEstimate.ts has the rule and its history).
  const opp = oppositeArm(features, prescription);
  let oppositeRest = currentRepState.oppositeRest ?? null;
  let oppositeResettle = currentRepState.oppositeResettle ?? null;
  const dtMs = currentRepState.lastTimestampMs !== undefined ? frameContext.timestampMs - currentRepState.lastTimestampMs : 0;
  if (oppositeRest === null) oppositeRest = opp;
  else if (currentRepState.phase === "ready") {
    oppositeRest = nextRest(oppositeRest, opp, restSharePerFrame());
    const rs = nextResettle(oppositeResettle, oppositeRest, opp, dtMs);
    oppositeResettle = rs.c;
    if (rs.adopt !== null) oppositeRest = rs.adopt;
  } else oppositeResettle = null;
  const isolationOk = getIsolationOk(features, prescription, oppositeRest);
  const bilateralParticipationOk = getBilateralParticipationOk(
    features,
    prescription
  );

  // Forward or out to the side, judged on the way up (liftPath.ts). One-arm
  // raises: the exercise arm's plane; both arms: the wider of the two.
  const liftPath = nextPath(currentRepState.liftPath ?? [], currentRepState.phase, activeMetricValue, liftPlane(features, prescription));
  const sideways = pathVerdict(liftPath, planeLimitForRx(prescription)) === "sideways";
  pathSideways = sideways;
  // Abduction: out to the side, or in front (liftPath.ts), judged per arm on the way up.
  let abdPath = currentRepState.abdPath ?? emptyAbdPath();
  let inFront = false;
  if (isAbduction(prescription)) {
    abdPath = nextAbdPath(abdPath, currentRepState.phase, activeMetricValue, {
      right: { elev: features.rightArmElevationDeg, out: features.rightArmOutShare ?? null, plane: features.rightArmPlaneDeg },
      left: { elev: features.leftArmElevationDeg, out: features.leftArmOutShare ?? null, plane: features.leftArmPlaneDeg },
    });
    inFront = abdVerdict(abdPath, prescription.side === "left" ? "left" : prescription.side === "both" ? "both" : "right") === "front";
  }
  abdFront = inFront;

  const updated = updateRepState(
    currentRepState,
    activeMetricValue,
    prescription,
    frameContext.timestampMs,
    balanceOk,
    isolationOk,
    bilateralParticipationOk,
    getFormIssue(features, prescription, sideways, inFront)
  );
  const repState = { ...updated, oppositeRest, oppositeResettle, leanRest, lastTimestampMs: frameContext.timestampMs, liftPath, abdPath };

  let holdRemainingMs: number | null = null;

  if (
    repState.phase === "holding" &&
    repState.enteredTopAtMs !== null &&
    prescription.hold.required
  ) {
    const held = frameContext.timestampMs - repState.enteredTopAtMs;
    holdRemainingMs = Math.max(0, prescription.hold.durationMs - held);
  }

  const primaryIssue = getRaiseLowerPrimaryIssue(
    repState,
    frameContext.personDetected,
    balanceOk,
    isolationOk,
    bilateralParticipationOk,
    prescription,
    activeMetricValue
  );

  return buildResult(repState, activeMetricValue, holdRemainingMs, primaryIssue);
}

function interpretRiseHoldLower(
  currentRepState: RuntimeRepState,
  features: MovementFeatures,
  prescription: ExercisePrescription,
  frameContext: RuntimeFrameContext
): InterpreterOutput {
  const activeMetricValue = getMetricValue(features, prescription.target.metric);

  const maxTorsoLeanDeg = prescription.qualityLimits?.maxTorsoLeanDeg;
  const balanceOk =
    maxTorsoLeanDeg === undefined ||
    features.torsoLeanDeg === null ||
    features.torsoLeanDeg <= maxTorsoLeanDeg;

  const repState: RuntimeRepState = {
    ...currentRepState,
    justCompletedRep: false,
    justFailedRep: false,
    justCompletedHold: false,
    lastRepEvaluation: { outcome: "none", reason: null }
  };

  if (!frameContext.personDetected) {
    return buildResult(repState, activeMetricValue, null, "person_not_detected");
  }

  if (repState.phase === "complete") {
    return buildResult(repState, activeMetricValue, null, "exercise_complete");
  }

  if (repState.phase === "ready" || repState.phase === "idle") {
    if (features.isSeated) {
      repState.phase = "lifting";
      return buildResult(repState, activeMetricValue, null, "start_exercise");
    }

    return buildResult(repState, activeMetricValue, null, "start_exercise");
  }

  if (repState.phase === "lifting") {
    if (!balanceOk) {
      return buildResult(repState, activeMetricValue, null, "keep_balanced");
    }

    if (features.isStanding) {
      repState.phase = prescription.hold.required ? "holding" : "lowering";
      repState.enteredTopAtMs = frameContext.timestampMs;
      repState.everReachedTarget = true;

      if (!prescription.hold.required) {
        repState.holdSatisfied = true;
      }

      return buildResult(
        repState,
        activeMetricValue,
        prescription.hold.required ? prescription.hold.durationMs : null,
        prescription.hold.required ? "hold_position" : "lower_slowly"
      );
    }

    return buildResult(repState, activeMetricValue, null, "lift_higher");
  }

  if (repState.phase === "holding") {
    if (!balanceOk) {
      return buildResult(repState, activeMetricValue, null, "keep_balanced");
    }

    // Sat back down before the hold finished: the rep fails on the hold.
    // (It used to pass on time alone, whatever the patient did.)
    if (features.isSeated) {
      repState.justFailedRep = true;
      repState.lastRepEvaluation = { outcome: "failed", reason: "failed_hold" };
      repState.phase = "ready";
      repState.enteredTopAtMs = null;
      repState.holdSatisfied = false;
      repState.everReachedTarget = false;
      return buildResult(repState, activeMetricValue, null, "rep_failed_hold");
    }

    const enteredAt = repState.enteredTopAtMs ?? frameContext.timestampMs;
    const heldFor = frameContext.timestampMs - enteredAt;
    const holdRemainingMs = Math.max(0, prescription.hold.durationMs - heldFor);

    if (holdRemainingMs <= 0) {
      repState.holdSatisfied = true;
      repState.justCompletedHold = true;
      repState.phase = "lowering";
      return buildResult(repState, activeMetricValue, 0, "hold_complete");
    }

    return buildResult(repState, activeMetricValue, holdRemainingMs, "keep_holding");
  }

  if (repState.phase === "lowering") {
    if (features.isSeated) {
      if (!repState.everReachedTarget) {
        repState.justFailedRep = true;
        repState.lastRepEvaluation = {
          outcome: "failed",
          reason: "failed_height"
        };
        repState.phase = "ready";
        repState.enteredTopAtMs = null;
        repState.holdSatisfied = false;
        repState.everReachedTarget = false;
        return buildResult(repState, activeMetricValue, null, "rep_failed_height");
      }

      if (prescription.hold.required && !repState.holdSatisfied) {
        repState.justFailedRep = true;
        repState.lastRepEvaluation = {
          outcome: "failed",
          reason: "failed_hold"
        };
        repState.phase = "ready";
        repState.enteredTopAtMs = null;
        repState.holdSatisfied = false;
        repState.everReachedTarget = false;
        return buildResult(repState, activeMetricValue, null, "rep_failed_hold");
      }

      if (!balanceOk) {
        repState.justFailedRep = true;
        repState.lastRepEvaluation = {
          outcome: "failed",
          reason: "failed_balance"
        };
        repState.phase = "ready";
        repState.enteredTopAtMs = null;
        repState.holdSatisfied = false;
        repState.everReachedTarget = false;
        return buildResult(repState, activeMetricValue, null, "rep_failed_balance");
      }

      repState.repCount += 1;
      repState.justCompletedRep = true;
      repState.lastRepEvaluation = { outcome: "success", reason: null };
      repState.phase =
        repState.repCount >= prescription.repTarget ? "complete" : "ready";
      repState.enteredTopAtMs = null;
      repState.holdSatisfied = false;
      repState.everReachedTarget = false;

      return buildResult(
        repState,
        activeMetricValue,
        null,
        repState.phase === "complete" ? "exercise_complete" : "good_rep"
      );
    }

    return buildResult(repState, activeMetricValue, null, "lower_slowly");
  }

  return buildResult(repState, activeMetricValue, null, "idle");
}

export function interpretMovement(
  currentRepState: RuntimeRepState,
  features: MovementFeatures,
  prescription: ExercisePrescription,
  frameContext: RuntimeFrameContext
): InterpreterOutput {
  switch (prescription.template) {
    case "rise_hold_lower":
      return interpretRiseHoldLower(
        currentRepState,
        features,
        prescription,
        frameContext
      );

    case "raise_hold_lower":
    default:
      return interpretRaiseHoldLower(
        currentRepState,
        features,
        prescription,
        frameContext
      );
  }
}
