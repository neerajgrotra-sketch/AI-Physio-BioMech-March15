import { emptyMovementFeatures } from "@/lib/biomechanics/extractMovementFeatures";
import type { MovementFeatures } from "@/lib/types/movement";

function average(values: Array<number | null>): number | null {
  const valid = values.filter((value): value is number => value !== null);
  if (valid.length === 0) return null;

  const total = valid.reduce((sum, value) => sum + value, 0);
  return Math.round((total / valid.length) * 10) / 10;
}

function average3(values: Array<number | null>): number | null {
  const valid = values.filter((value): value is number => value !== null);
  if (valid.length === 0) return null;
  const total = valid.reduce((sum, value) => sum + value, 0);
  return Math.round((total / valid.length) * 1000) / 1000;
}

function majorityBoolean(values: boolean[]): boolean {
  if (values.length === 0) return false;
  const trueCount = values.filter(Boolean).length;
  return trueCount >= Math.ceil(values.length / 2);
}

function majorityPosture(
  values: Array<MovementFeatures["posture"]>
): MovementFeatures["posture"] {
  if (values.length === 0) return "unknown";

  const counts: Record<MovementFeatures["posture"], number> = {
    unknown: 0,
    standing: 0,
    seated: 0
  };

  for (const value of values) {
    counts[value] += 1;
  }

  if (counts.standing >= counts.seated && counts.standing >= counts.unknown) {
    return "standing";
  }

  if (counts.seated >= counts.standing && counts.seated >= counts.unknown) {
    return "seated";
  }

  return "unknown";
}

const emptyFeatures = emptyMovementFeatures;

export function smoothMovementFeatures(history: MovementFeatures[]): MovementFeatures {
  if (history.length === 0) {
    return emptyFeatures();
  }

  return {
    posture: majorityPosture(history.map((item) => item.posture)),

    rightArmElevationDeg: average(history.map((item) => item.rightArmElevationDeg)),
    leftArmElevationDeg: average(history.map((item) => item.leftArmElevationDeg)),
    bilateralArmElevationDeg: average(
      history.map((item) => item.bilateralArmElevationDeg)
    ),

    rightUpperArmDrop: average3(history.map((item) => item.rightUpperArmDrop)),
    rightUpperArmReach: average3(history.map((item) => item.rightUpperArmReach)),
    leftUpperArmDrop: average3(history.map((item) => item.leftUpperArmDrop)),
    leftUpperArmReach: average3(history.map((item) => item.leftUpperArmReach)),
    shoulderWidthRatio: average3(history.map((item) => item.shoulderWidthRatio)),
    rightUpperArmDropSw: average3(history.map((item) => item.rightUpperArmDropSw)),
    rightUpperArmReachSw: average3(history.map((item) => item.rightUpperArmReachSw)),
    leftUpperArmDropSw: average3(history.map((item) => item.leftUpperArmDropSw)),
    leftUpperArmReachSw: average3(history.map((item) => item.leftUpperArmReachSw)),
    rightWristDrop: average3(history.map((item) => item.rightWristDrop)),
    leftWristDrop: average3(history.map((item) => item.leftWristDrop)),
    rightElbowOut: average3(history.map((item) => item.rightElbowOut)),
    leftElbowOut: average3(history.map((item) => item.leftElbowOut)),
    rightWristDropSw: average3(history.map((item) => item.rightWristDropSw)),
    leftWristDropSw: average3(history.map((item) => item.leftWristDropSw)),
    rightElbowOutSw: average3(history.map((item) => item.rightElbowOutSw)),
    leftElbowOutSw: average3(history.map((item) => item.leftElbowOutSw)),
    rightArmPlaneDeg: null,
    leftArmPlaneDeg: null,
    rightElbowBent: null,
    leftElbowBent: null,

    rightShoulderAbductionDeg: average(history.map((item) => item.rightShoulderAbductionDeg)),
    leftShoulderAbductionDeg: average(history.map((item) => item.leftShoulderAbductionDeg)),
    bilateralShoulderAbductionDeg: average(history.map((item) => item.bilateralShoulderAbductionDeg)),

    rightElbowAngleDeg: average(history.map((item) => item.rightElbowAngleDeg)),
    leftElbowAngleDeg: average(history.map((item) => item.leftElbowAngleDeg)),
    rightHipAngleDeg: average(history.map((item) => item.rightHipAngleDeg ?? null)),
    leftHipAngleDeg: average(history.map((item) => item.leftHipAngleDeg ?? null)),
    // v0.175.0 (Standing Elbow to Knee).
    rightKneeToLeftElbow: average(history.map((item) => item.rightKneeToLeftElbow ?? null)),
    leftKneeToRightElbow: average(history.map((item) => item.leftKneeToRightElbow ?? null)),
    handsUp: (() => { const v = history.map((item) => item.handsUp).filter((x): x is boolean => typeof x === "boolean");
      return v.length ? v.filter(Boolean).length * 2 >= v.length : null; })(),

    torsoLeanDeg: average(history.map((item) => item.torsoLeanDeg)),
    shoulderTiltDeg: average(history.map((item) => item.shoulderTiltDeg)),
    sideBendLeftDeg: average(history.map((item) => item.sideBendLeftDeg)),
    sideBendRightDeg: average(history.map((item) => item.sideBendRightDeg)),

    rightWristAboveShoulder: majorityBoolean(
      history.map((item) => item.rightWristAboveShoulder)
    ),
    leftWristAboveShoulder: majorityBoolean(
      history.map((item) => item.leftWristAboveShoulder)
    ),

    rightWristToShoulderDy: average(
      history.map((item) => item.rightWristToShoulderDy)
    ),
    leftWristToShoulderDy: average(
      history.map((item) => item.leftWristToShoulderDy)
    ),
    rightWristOverHead: average(history.map((item) => item.rightWristOverHead ?? null)),
    leftWristOverHead: average(history.map((item) => item.leftWristOverHead ?? null)),

    hipCenterY: average3(history.map((item) => item.hipCenterY)),  // v0.168.0: 3 decimals (sitDepth.ts needs them)
    hipHeightNormalized: average3(history.map((item) => item.hipHeightNormalized)),

    kneeAngleLeft: average(history.map((item) => item.kneeAngleLeft)),
    kneeAngleRight: average(history.map((item) => item.kneeAngleRight)),

    hipVelocityY: average(history.map((item) => item.hipVelocityY)),
    shoulderCenterY: average3(history.map((item) => item.shoulderCenterY)),
    torsoLength: average3(history.map((item) => item.torsoLength)),
    thighDrop: average3(history.map((item) => item.thighDrop)),
    legDropLeft: average3(history.map((item) => item.legDropLeft ?? null)),
    legDropRight: average3(history.map((item) => item.legDropRight ?? null)),
    legSeenLeft: average3(history.map((item) => item.legSeenLeft ?? null)),
    legSeenRight: average3(history.map((item) => item.legSeenRight ?? null)),

    isStanding: majorityBoolean(history.map((item) => item.isStanding)),
    isSeated: majorityBoolean(history.map((item) => item.isSeated))
  };
}
