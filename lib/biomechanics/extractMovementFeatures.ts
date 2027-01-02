// ============================================================
// lib/biomechanics/extractMovementFeatures.ts
// ============================================================
// Turns one pose frame into the joint angles and body-state
// features the rep logic reads. Pure: no DOM, no React, no time.
// Tested by lib/biomechanics/extractMovementFeatures.test.ts.
//
// COORDINATES. PoseFrame landmarks are normalised separately by
// the video's width (x) and height (y), so one unit of x is not
// the same length as one unit of y. Angles computed straight from
// those numbers are wrong on any non-square camera (on a 16:9
// webcam a true 45° arm reads 29°, a true 135° reads 151°).
// toBodySpace() rescales x by width/height first, so every angle
// and distance below is measured in true image proportions, in
// units of the frame's height.
// ============================================================

import type { MovementFeatures } from "@/lib/types/movement";
import { legDropDeg, legSeen } from "@/lib/biomechanics/legReach";
import type { PoseFrame, PoseLandmark, PostureType } from "@/lib/types/pose";

// Below this BlazePose score a landmark is treated as not seen.
// BlazePose always returns all 33 points, guessing the hidden ones
// with a low score; using those guesses produced phantom angles.
export const MIN_LANDMARK_SCORE = 0.35;

type P = { x: number; y: number };

function toDegrees(radians: number): number {
  return (radians * 180) / Math.PI;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function dist(a: P, b: P): number {
  return Math.sqrt((a.x - b.x) ** 2 + (a.y - b.y) ** 2);
}

function mid(a: P, b: P): P {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

function average(values: Array<number | null>): number | null {
  const valid = values.filter((v): v is number => v !== null);
  if (valid.length === 0) return null;
  return round1(valid.reduce((sum, v) => sum + v, 0) / valid.length);
}

/** Interior angle at b of the path a-b-c, 0..180°. */
export function angleDeg(a: P, b: P, c: P): number | null {
  const abx = a.x - b.x;
  const aby = a.y - b.y;
  const cbx = c.x - b.x;
  const cby = c.y - b.y;

  const magAB = Math.sqrt(abx * abx + aby * aby);
  const magCB = Math.sqrt(cbx * cbx + cby * cby);
  if (magAB < 1e-6 || magCB < 1e-6) return null;

  const cosine = Math.max(-1, Math.min(1, (abx * cbx + aby * cby) / (magAB * magCB)));
  return round1(toDegrees(Math.acos(cosine)));
}

/**
 * Angle of the segment from -> to, measured from straight down.
 * 0° = hanging down, 90° = horizontal, 180° = straight up.
 * Screen y grows downward. This is how a goniometer reads shoulder
 * flexion (side view) and shoulder abduction (front view).
 */
/**
 * Side bend (v0.28.0): the hips-to-shoulders line's tilt toward the patient's LEFT, degrees from upright
 * (negative = toward the right). Which way is "left" comes from the anatomical left and right hips (or
 * shoulders), so a mirrored or unmirrored image reads the same. Needs both hips and both shoulders.
 */
export function sideBendDeg(lHip: P | null, rHip: P | null, lSh: P | null, rSh: P | null): number | null {
  if (!lHip || !rHip || !lSh || !rSh) return null;
  const hipMid = mid(lHip, rHip), shMid = mid(lSh, rSh);
  const across = lHip.x - rHip.x;                       // toward the patient's left, in image x
  const width = Math.abs(across);
  if (width < 1e-4) return null;
  const up = hipMid.y - shMid.y;                         // shoulders above hips: positive
  if (up <= 1e-4) return null;
  const lateral = (shMid.x - hipMid.x) * Math.sign(across);
  return round1(toDegrees(Math.atan2(lateral, up)));
}

export function angleFromDownDeg(from: P, to: P): number | null {
  const vx = to.x - from.x;
  const vy = to.y - from.y;
  const mag = Math.sqrt(vx * vx + vy * vy);
  if (mag < 1e-6) return null;
  const cosine = Math.max(-1, Math.min(1, vy / mag));
  return round1(toDegrees(Math.acos(cosine)));
}

/**
 * Landmarks in true image proportions: x is rescaled by
 * width/height so that x and y share one unit (the frame height).
 * Low-confidence landmarks are dropped.
 */
export function toBodySpace(frame: PoseFrame): Partial<Record<string, P>> {
  const w = frame.sourceWidth ?? 0;
  const h = frame.sourceHeight ?? 0;
  const xScale = w > 0 && h > 0 ? w / h : 1;

  const out: Partial<Record<string, P>> = {};
  for (const [name, lm] of Object.entries(frame.landmarks) as Array<[string, PoseLandmark | undefined]>) {
    if (!lm) continue;
    if (typeof lm.score === "number" && lm.score < MIN_LANDMARK_SCORE) continue;
    out[name] = { x: lm.x * xScale, y: lm.y };
  }
  return out;
}

/**
 * Upper-arm elevation (shoulder -> elbow) from straight down,
 * falling back to shoulder -> wrist when the elbow is not seen.
 * Shoulder flexion: valid from the SIDE (the arm moves toward a
 * front camera, which cannot see that). Shoulder abduction: valid
 * from the FRONT.
 */
function armElevationDeg(shoulder: P, elbow: P | null, wrist: P | null): number | null {
  const distal = elbow ?? wrist;
  if (!distal) return null;
  return angleFromDownDeg(shoulder, distal);
}

/**
 * Shoulder abduction from a front camera: the whole arm
 * (shoulder -> wrist) from straight down, falling back to the
 * elbow. With true proportions this is a plain angle; the old
 * shoulder-width workaround existed only because x and y were in
 * different units.
 */
//
// v0.53.3 (run A-A07B36C4): while the UPPER arm (shoulder -> elbow) is clearly down, it is the reading. With the elbow
// down and the hand resting up by the chest, the whole arm alone read 60-80°, "lifted": the quick check measured a
// resting arm as the patient's range, and reps opened with the arm at rest. Once the upper arm is up, the whole arm
// as before (taking the lower of the two at the top cost real reps a slightly bent elbow).
export const UPPER_ARM_DOWN_DEG = 45;
function shoulderAbductionDeg(shoulder: P, wrist: P | null, elbow: P | null): number | null {
  const whole = wrist ? angleFromDownDeg(shoulder, wrist) : null;
  const upper = elbow ? angleFromDownDeg(shoulder, elbow) : null;
  if (whole === null) return upper;
  if (upper === null) return whole;
  return upper < UPPER_ARM_DOWN_DEG ? Math.min(whole, upper) : whole;
}

/**
 * Seated or standing, from either leg.
 *
 * Side view: the knee angle tells it (about 90° seated, 170°+ standing).
 * Front view: a seated thigh points at the camera, so the 2D knee angle
 * looks straight. But the thigh then looks much shorter than the shin
 * (foreshortened), so the thigh/shin length ratio tells it instead:
 * about 1 standing, well under 0.6 seated.
 */
// Facing the camera, a seated thigh points at the lens and looks short next
// to the torso; a standing thigh looks about as long as the torso. The knee
// angle means nothing from the front (hip, knee and ankle line up when
// seated, reading ~170°, "standing": the guide kept standing up mid-exercise
// in the owner's runs), and the ankles are often out of frame.
export const SEATED_THIGH_TORSO = 0.45;
export const STANDING_THIGH_TORSO = 0.6;
export const SEATED_THIGH_DROP = 0.56;    // knee below hip, torso lengths
export const STANDING_THIGH_DROP = 0.62;
export const SEATED_KNEE_SPREAD = 1.6;   // knee width / hip width

export function inferPosture(
  kneeAngles: Array<number | null>,
  thighShinRatios: Array<number | null>,
  front?: { facing: boolean; thighTorso: number | null; thighDrop?: number | null; kneeSpread?: number | null }
): PostureType {
  const ratio = average(thighShinRatios);
  if (front?.facing) {
    // v0.18.0 (run A-556BBB87): seated with the knees apart (about twice the hip
    // width), the thigh's LENGTH read 0.6-0.65 torso lengths, "standing", for the
    // whole session. How far the knees sit BELOW the hips tells: 0.44-0.53 seated
    // there, a standing thigh hangs nearly straight down (0.65 in the test figures). Knees much
    // wider than the hips are a sitting position too.
    const d = front.thighDrop ?? null;
    if (d !== null) {
      if (d < SEATED_THIGH_DROP || (front.kneeSpread ?? 0) > SEATED_KNEE_SPREAD) return "seated";
      if (d > STANDING_THIGH_DROP) return "standing";
      return "unknown";
    }
    const t = front.thighTorso;
    if (t !== null) {
      if (t < SEATED_THIGH_TORSO) return "seated";
      if (t > STANDING_THIGH_TORSO && (ratio === null || ratio > 0.75)) return "standing";
      return "unknown";
    }
    // No knees in frame: only the thigh/shin ratio can tell, and only "seated".
    return ratio !== null && ratio < 0.55 ? "seated" : "unknown";
  }
  const knee = average(kneeAngles);
  if (knee === null && ratio === null) return "unknown";

  const seatedByKnee = knee !== null && knee < 120;
  const seatedByRatio = ratio !== null && ratio < 0.55;
  if (seatedByKnee || seatedByRatio) return "seated";

  const standingByKnee = knee !== null && knee > 155;
  const legLooksFull = ratio === null || ratio > 0.75;
  if (standingByKnee && legLooksFull) return "standing";

  return "unknown";
}

export function emptyMovementFeatures(): MovementFeatures {
  return {
    posture: "unknown",
    rightArmElevationDeg: null,
    leftArmElevationDeg: null,
    bilateralArmElevationDeg: null,
    rightUpperArmDrop: null,
    rightUpperArmReach: null,
    leftUpperArmDrop: null,
    leftUpperArmReach: null,
    shoulderWidthRatio: null,
    rightUpperArmDropSw: null,
    rightUpperArmReachSw: null,
    leftUpperArmDropSw: null,
    leftUpperArmReachSw: null,
    rightWristDrop: null,
    leftWristDrop: null,
    rightElbowOut: null,
    leftElbowOut: null,
    rightWristDropSw: null,
    leftWristDropSw: null,
    rightElbowOutSw: null,
    leftElbowOutSw: null,
    rightArmPlaneDeg: null,
    leftArmPlaneDeg: null,
    rightElbowBent: null,
    leftElbowBent: null,
    rightShoulderAbductionDeg: null,
    leftShoulderAbductionDeg: null,
    bilateralShoulderAbductionDeg: null,
    rightElbowAngleDeg: null,
    leftElbowAngleDeg: null,
    rightHipAngleDeg: null,
    leftHipAngleDeg: null,
    torsoLeanDeg: null,
    shoulderTiltDeg: null,
    sideBendLeftDeg: null,
    sideBendRightDeg: null,
    rightWristAboveShoulder: false,
    leftWristAboveShoulder: false,
    rightWristToShoulderDy: null,
    leftWristToShoulderDy: null,
    rightWristOverHead: null,
    leftWristOverHead: null,
    hipCenterY: null,
    hipHeightNormalized: null,
    kneeAngleLeft: null,
    kneeAngleRight: null,
    hipVelocityY: null,
    shoulderCenterY: null,
    torsoLength: null,
    thighDrop: null,
    legDropLeft: null,
    legDropRight: null,
    legSeenLeft: null,
    legSeenRight: null,
    isStanding: false,
    isSeated: false
  };
}

export function extractMovementFeatures(frame: PoseFrame): MovementFeatures {
  if (!frame.personDetected) return emptyMovementFeatures();

  const b = toBodySpace(frame);
  const get = (k: string): P | null => b[k] ?? null;

  const nose = get("nose");
  const lSh = get("left_shoulder");
  const rSh = get("right_shoulder");
  const lEl = get("left_elbow");
  const rEl = get("right_elbow");
  const lWr = get("left_wrist");
  const rWr = get("right_wrist");
  const lHip = get("left_hip");
  const rHip = get("right_hip");
  const lKn = get("left_knee");
  const rKn = get("right_knee");
  const lAn = get("left_ankle");
  const rAn = get("right_ankle");

  // ── Arms ──────────────────────────────────────────────────
  const rightArmElevationDeg = rSh ? armElevationDeg(rSh, rEl, rWr) : null;
  const leftArmElevationDeg = lSh ? armElevationDeg(lSh, lEl, lWr) : null;
  const bilateralArmElevationDeg = average([rightArmElevationDeg, leftArmElevationDeg]);

  // Upper-arm geometry in torso units, for the front-view flexion
  // estimate (see lib/biomechanics/flexionView.ts).
  const torsoMid = lHip && rHip ? mid(lHip, rHip) : null;
  const shMid0 = lSh && rSh ? mid(lSh, rSh) : null;
  const torsoLen = torsoMid && shMid0 ? dist(torsoMid, shMid0) : null;
  const perTorso = (v: number | null): number | null =>
    v === null || torsoLen === null || torsoLen < 1e-3 ? null : round3(v / torsoLen);
  const rightUpperArmDrop = rSh && rEl ? perTorso(rEl.y - rSh.y) : null;
  const rightUpperArmReach = rSh && rEl ? perTorso(dist(rSh, rEl)) : null;
  const leftUpperArmDrop = lSh && lEl ? perTorso(lEl.y - lSh.y) : null;
  const leftUpperArmReach = lSh && lEl ? perTorso(dist(lSh, lEl)) : null;
  const shoulderWidthRatio = lSh && rSh ? perTorso(Math.abs(lSh.x - rSh.x)) : null;
  const swLen = lSh && rSh ? Math.abs(lSh.x - rSh.x) : null;
  const perSw = (v: number | null): number | null =>
    v === null || swLen === null || swLen < 1e-3 ? null : round3(v / swLen);
  const rightUpperArmDropSw = rSh && rEl ? perSw(rEl.y - rSh.y) : null;
  const rightUpperArmReachSw = rSh && rEl ? perSw(dist(rSh, rEl)) : null;
  const leftUpperArmDropSw = lSh && lEl ? perSw(lEl.y - lSh.y) : null;
  const leftUpperArmReachSw = lSh && lEl ? perSw(dist(lSh, lEl)) : null;
  const rightWristDrop = rSh && rWr ? perTorso(rWr.y - rSh.y) : null;
  const leftWristDrop = lSh && lWr ? perTorso(lWr.y - lSh.y) : null;
  const rightElbowOut = rSh && rEl ? perTorso(Math.abs(rEl.x - rSh.x)) : null;
  const leftElbowOut = lSh && lEl ? perTorso(Math.abs(lEl.x - lSh.x)) : null;
  const rightWristDropSw = rSh && rWr ? perSw(rWr.y - rSh.y) : null;
  const leftWristDropSw = lSh && lWr ? perSw(lWr.y - lSh.y) : null;
  const rightElbowOutSw = rSh && rEl ? perSw(Math.abs(rEl.x - rSh.x)) : null;
  const leftElbowOutSw = lSh && lEl ? perSw(Math.abs(lEl.x - lSh.x)) : null;

  const rightShoulderAbductionDeg = rSh ? shoulderAbductionDeg(rSh, rWr, rEl) : null;
  const leftShoulderAbductionDeg = lSh ? shoulderAbductionDeg(lSh, lWr, lEl) : null;
  const bilateralShoulderAbductionDeg = average([rightShoulderAbductionDeg, leftShoulderAbductionDeg]);

  const rightElbowAngleDeg = rSh && rEl && rWr ? angleDeg(rSh, rEl, rWr) : null;
  const leftElbowAngleDeg = lSh && lEl && lWr ? angleDeg(lSh, lEl, lWr) : null;

  const rightWristAboveShoulder = !!(rWr && rSh && rWr.y < rSh.y);
  const leftWristAboveShoulder = !!(lWr && lSh && lWr.y < lSh.y);
  const rightWristToShoulderDy = rWr && rSh ? round3(rSh.y - rWr.y) : null;
  const leftWristToShoulderDy = lWr && lSh ? round3(lSh.y - lWr.y) : null;
  // v0.124.0: the wrist above the head, for a side bend's reach "up and over" (lib/exercises/bendArm.ts).
  const torsoH = lSh && rSh && lHip && rHip ? Math.abs((lHip.y + rHip.y) / 2 - (lSh.y + rSh.y) / 2) : 0;
  const overHead = (w: P | null) => (w && nose && torsoH > 0.02 ? round3((nose.y - w.y) / torsoH) : null);
  const rightWristOverHead = overHead(rWr);
  const leftWristOverHead = overHead(lWr);

  // ── Trunk ─────────────────────────────────────────────────
  // Shoulder tilt: how far the shoulder line is from level, 0..90°.
  // (It used to be the raw atan2, which reads ~180° when level.)
  const shoulderTiltDeg =
    lSh && rSh
      ? round1(toDegrees(Math.atan2(Math.abs(rSh.y - lSh.y), Math.abs(rSh.x - lSh.x))))
      : null;

  // Trunk lean: hip-centre -> shoulder-centre from vertical. Uses the
  // shoulders, not the nose, so looking up at a raised hand is not a lean.
  const hipMid = lHip && rHip ? mid(lHip, rHip) : lHip ?? rHip;
  const shoulderMid = lSh && rSh ? mid(lSh, rSh) : null;
  const trunkTop = shoulderMid ?? nose;
  // 0° when the hips are straight below the shoulders.
  const torsoLeanDeg = hipMid && trunkTop ? angleFromDownDeg(trunkTop, hipMid) : null;
  const sideBendLeftDeg = sideBendDeg(lHip, rHip, lSh, rSh);
  const sideBendRightDeg = sideBendLeftDeg === null ? null : round1(-sideBendLeftDeg);

  // ── Hips and knees ────────────────────────────────────────
  // Raw (frame-height) hip height, 0 top .. 1 bottom, kept to 3
  // decimals (it used to be rounded to 0.1 of the frame).
  const hipCenterY =
    lHip && rHip
      ? round3((frame.landmarks.left_hip!.y + frame.landmarks.right_hip!.y) / 2)
      : null;
  const hipHeightNormalized = hipCenterY;

  const kneeAngleLeft = lHip && lKn && lAn ? angleDeg(lHip, lKn, lAn) : null;
  // v0.162.0: the hip's angle between the trunk and the thigh (the knee raise reads 180 minus it).
  const rightHipAngleDeg = rSh && rHip && rKn ? angleDeg(rSh, rHip, rKn) : null;
  const leftHipAngleDeg = lSh && lHip && lKn ? angleDeg(lSh, lHip, lKn) : null;
  const kneeAngleRight = rHip && rKn && rAn ? angleDeg(rHip, rKn, rAn) : null;
  // v0.175.0 (Standing Elbow to Knee): each knee to the opposite elbow, in torso lengths (shoulders' middle to hips').
  const crossLen = shoulderMid && hipMid ? Math.hypot(shoulderMid.x - hipMid.x, shoulderMid.y - hipMid.y) : 0;
  // The hand must stay up by the head (the wrist above its elbow): an arm hanging down doesn't count, reading far.
  const up = (w: P | null, e: P | null) => (w && e ? w.y < e.y : null);
  const cross = (k: P | null, e: P | null, w: P | null) => (k && e && crossLen > 0.02
    ? (up(w, e) === false ? 3 : round3(Math.hypot(k.x - e.x, k.y - e.y) / crossLen)) : null);
  const rightKneeToLeftElbow = cross(rKn, lEl, lWr);
  const leftKneeToRightElbow = cross(lKn, rEl, rWr);
  const handsUp = up(rWr, rEl) === null || up(lWr, lEl) === null ? null : !!(up(rWr, rEl) && up(lWr, lEl));

  const ratio = (hip: P | null, knee: P | null, ankle: P | null): number | null => {
    if (!hip || !knee || !ankle) return null;
    const shin = dist(knee, ankle);
    return shin < 1e-3 ? null : dist(hip, knee) / shin;
  };

  // Thigh length per torso length, from knees that are really in the picture
  // (BlazePose guesses points beyond the frame's edge).
  const inFrame = (p: P | null) => (p && p.y <= 0.97 ? p : null);
  const thighTorso = (() => {
    if (torsoLen === null || torsoLen < 1e-3) return null;
    const th = [lHip && inFrame(lKn) ? dist(lHip, lKn!) : null, rHip && inFrame(rKn) ? dist(rHip, rKn!) : null];
    const a = average(th);
    return a === null ? null : round3(a / torsoLen);
  })();
  const facingFront = shoulderWidthRatio !== null && shoulderWidthRatio > 0.5;
  const thighDrop = (() => {
    if (torsoLen === null || torsoLen < 1e-3) return null;
    const d = [lHip && inFrame(lKn) ? lKn!.y - lHip.y : null, rHip && inFrame(rKn) ? rKn!.y - rHip.y : null];
    const a = average(d);
    return a === null ? null : round3(a / torsoLen);
  })();
  const kneeSpread = lHip && rHip && inFrame(lKn) && inFrame(rKn) && Math.abs(lHip.x - rHip.x) > 1e-3
    ? round3(Math.abs(lKn!.x - rKn!.x) / Math.abs(lHip.x - rHip.x)) : null;
  const posture = inferPosture(
    [kneeAngleLeft, kneeAngleRight],
    [ratio(lHip, inFrame(lKn), inFrame(lAn)), ratio(rHip, inFrame(rKn), inFrame(rAn))],
    { facing: facingFront, thighTorso, thighDrop, kneeSpread }
  );

  return {
    posture,
    rightArmElevationDeg,
    leftArmElevationDeg,
    bilateralArmElevationDeg,
    rightUpperArmDrop,
    rightUpperArmReach,
    leftUpperArmDrop,
    leftUpperArmReach,
    shoulderWidthRatio,
    rightUpperArmDropSw,
    rightUpperArmReachSw,
    leftUpperArmDropSw,
    leftUpperArmReachSw,
    rightWristDrop, leftWristDrop, rightElbowOut, leftElbowOut,
    rightWristDropSw, leftWristDropSw, rightElbowOutSw, leftElbowOutSw,
    rightArmPlaneDeg: null, leftArmPlaneDeg: null, rightElbowBent: null, leftElbowBent: null,
    rightShoulderAbductionDeg,
    leftShoulderAbductionDeg,
    bilateralShoulderAbductionDeg,
    rightElbowAngleDeg,
    leftElbowAngleDeg,
    rightHipAngleDeg,
    rightKneeToLeftElbow,
    leftKneeToRightElbow,
    handsUp,
    leftHipAngleDeg,
    torsoLeanDeg,
    shoulderTiltDeg,
    sideBendLeftDeg,
    sideBendRightDeg,
    rightWristAboveShoulder,
    leftWristAboveShoulder,
    rightWristToShoulderDy,
    leftWristToShoulderDy,
    rightWristOverHead,
    leftWristOverHead,
    hipCenterY,
    hipHeightNormalized,
    kneeAngleLeft,
    kneeAngleRight,
    hipVelocityY: null,
    shoulderCenterY: shMid0 ? round3(shMid0.y) : null,
    torsoLength: torsoLen === null ? null : round3(torsoLen),
    thighDrop,
    legDropLeft: legDropDeg(lHip, lAn),
    legDropRight: legDropDeg(rHip, rAn),
    legSeenLeft: legSeen(frame.landmarks.left_knee, frame.landmarks.left_ankle),
    legSeenRight: legSeen(frame.landmarks.right_knee, frame.landmarks.right_ankle),
    isStanding: posture === "standing",
    isSeated: posture === "seated"
  };
}
