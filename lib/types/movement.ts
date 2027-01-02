export type MovementFeatures = {
  posture: "unknown" | "standing" | "seated";

  rightArmElevationDeg: number | null;
  leftArmElevationDeg: number | null;
  bilateralArmElevationDeg: number | null;

  // Raw upper-arm geometry for front-view flexion (lib/biomechanics/
  // flexionView.ts), in units of the torso length (shoulder centre to hip
  // centre), which does not change when the patient turns:
  //   *UpperArmDrop  = how far the elbow is BELOW the shoulder (negative above)
  //   *UpperArmReach = the upper arm's length as seen in the image
  //   shoulderWidthRatio = shoulder width / torso: ~0.7-0.9 facing the
  //   camera, under ~0.35 side on.
  rightUpperArmDrop: number | null;
  rightUpperArmReach: number | null;
  leftUpperArmDrop: number | null;
  leftUpperArmReach: number | null;
  shoulderWidthRatio: number | null;
  // The same drop and seen length per shoulder width: the fallback scale
  // when the hips are hidden (behind a desk), facing the camera.
  rightUpperArmDropSw: number | null;
  rightUpperArmReachSw: number | null;
  leftUpperArmDropSw: number | null;
  leftUpperArmReachSw: number | null;
  // For the form checks facing the camera (flexionView.ts): how far the
  // wrist is below the shoulder, and how far the elbow is out to the side
  // of the shoulder (always >= 0), per torso length and per shoulder width.
  rightWristDrop: number | null;
  leftWristDrop: number | null;
  rightElbowOut: number | null;
  leftElbowOut: number | null;
  rightWristDropSw: number | null;
  leftWristDropSw: number | null;
  rightElbowOutSw: number | null;
  leftElbowOutSw: number | null;
  // Set by flexionView.ts facing the camera, else null:
  //   *ArmPlaneDeg  0 = arm straight in front, 90 = straight out to the side
  //   *ElbowBent    the hand is well above where a straight arm would put it
  rightArmPlaneDeg: number | null;
  leftArmPlaneDeg: number | null;
  rightElbowBent: boolean | null;
  leftElbowBent: boolean | null;
  //   *ArmOutShare  how far the elbow is out to the side of the shoulder, in upper-arm lengths (2D,
  //                 facing the camera): ~0.9 when the arm is out to the side at shoulder height,
  //                 ~0.3-0.6 for a forward raise at the same height (v0.18.0, run A-556BBB87)
  rightArmOutShare?: number | null;
  leftArmOutShare?: number | null;

  // Shoulder abduction metrics — separate from flexion elevation.
  // The whole arm from straight down, measured from a front camera.
  // 0° = arm at rest (hanging down), ~90° = arm level with shoulder,
  // ~150° = arm fully overhead.
  rightShoulderAbductionDeg: number | null;
  leftShoulderAbductionDeg: number | null;
  bilateralShoulderAbductionDeg: number | null;

  rightElbowAngleDeg: number | null;
  leftElbowAngleDeg: number | null;
  /** v0.162.0 (the knee raise): the hip's interior angle, shoulder-hip-knee on the same side, 180 standing straight. */
  rightHipAngleDeg?: number | null;
  leftHipAngleDeg?: number | null;
  /** v0.175.0 (Standing Elbow to Knee): each knee to the opposite elbow, in torso lengths; about 2.3 standing with the
   *  hands behind the head, under 0.5 touching. */
  rightKneeToLeftElbow?: number | null;
  leftKneeToRightElbow?: number | null;
  /** v0.175.0: both wrists above their elbows (hands behind the head); null when not seen. */
  handsUp?: boolean | null;

  torsoLeanDeg: number | null;
  shoulderTiltDeg: number | null;
  /** v0.28.0: how far the trunk (hips to shoulders) bends sideways toward the patient's left / right, degrees from
   *  upright (negative when bending the other way). Facing the camera; from the anatomical left/right hips, so it
   *  doesn't depend on the mirror. */
  sideBendLeftDeg: number | null;
  sideBendRightDeg: number | null;

  rightWristAboveShoulder: boolean;
  leftWristAboveShoulder: boolean;

  rightWristToShoulderDy: number | null;
  leftWristToShoulderDy: number | null;
  /** v0.124.0: how far the wrist is above the nose, in torso lengths (shoulders' middle to hips' middle, picture
   *  height); null without the wrist, nose, shoulders or hips. Over the head is about 0.5 and more. */
  rightWristOverHead?: number | null;
  leftWristOverHead?: number | null;

  // LOWER BODY

  hipCenterY: number | null;
  hipHeightNormalized: number | null;

  kneeAngleLeft: number | null;
  kneeAngleRight: number | null;

  hipVelocityY: number | null;
  // Shoulder centre height (frame height, 0 top .. 1 bottom) and the torso
  // length (shoulder centre to hip centre, same units): standing up raises
  // the shoulders by most of a torso length, seen even when the knees are
  // out of the picture (logged on TRACE as shY; v0.11.0 guessed posture from it).
  shoulderCenterY: number | null;
  torsoLength: number | null;
  /** How far the knees sit below the hips, in torso lengths (knees in the picture): seated with the thigh level about 0-0.3, standing (thigh hanging) about 0.8-1. v0.53.2. */
  thighDrop: number | null;
  /** v0.55.1: how steeply each leg slopes from the hip to the ankle, degrees below horizontal (lib/biomechanics/legReach.ts):
   *  a leg straightened from a chair 0-40°, one hanging down 80-90°. */
  legDropLeft: number | null;
  legDropRight: number | null;
  /** v0.112.0: how clearly each leg's knee and ankle are seen (the lower of their scores), for both-legs extensions
   *  side on, where the far leg is mostly guessed (lib/biomechanics/legReach.ts). Optional: older callers lack it. */
  legSeenLeft?: number | null;
  legSeenRight?: number | null;

  isStanding: boolean;
  isSeated: boolean;
};
