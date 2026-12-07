// ============================================================
// lib/biomechanics/flexionView.ts
// ============================================================
// Arm elevation (shoulder flexion) that works whether the patient faces
// the camera or stands side on.
//
// SIDE ON the arm swings across the image, so the plain angle of the
// upper arm from straight down (extractMovementFeatures) is right.
//
// FACING THE CAMERA a forward raise moves the arm toward the lens, which
// a 2D camera cannot see: the arm only looks shorter. But the arm's
// HEIGHT is still visible. If L is the upper arm's true length, the
// elbow is L·cos(θ) below the shoulder at elevation θ, whatever the
// arm's direction (forward, sideways or between). So
//
//     θ = acos(drop / L)
//
// where drop is how far the elbow is below the shoulder (negative when
// above). L starts at a typical arm length (TYPICAL_ARM) and is then
// learned from the patient: facing the camera an arm only looks shorter
// than it is, so L is a high percentile of its seen length while it is in
// its lower half. If the hips are hidden, shoulder width is the scale. Both are measured in torso lengths, so stepping nearer or
// further from the camera changes nothing.
//
// Accuracy: best in the middle of the range (60°-130°), where the elbow's
// height changes fastest. Near 0° and 180° the height barely changes, so
// readings there are coarser (about ±10° near 160°).
//
// Pure apart from its own memory; one instance per exercise, reset
// between exercises, and the arm lengths again on each placement (v0.63.1). Used by useInferenceLoop and lib/testing/replay.ts,
// right after smoothing. Tested by flexionView.test.ts.
// ============================================================

import type { MovementFeatures } from "@/lib/types/movement";

export type FacingView = "front" | "side";

// Shoulder width / torso length: ~0.7-0.9 facing the camera, ~0.1-0.3 side on.
export const SIDE_BELOW = 0.35;
export const FRONT_ABOVE = 0.5;

const WINDOW = 900;       // seen-length samples kept (about 30 s at 30 fps)
const MIN_SAMPLES = 30;   // before this, the typical arm length is used
const PERCENTILE = 0.95;
const LOWER_HALF = 0.5;   // learn only while drop / seen length is above this
// A typical upper arm is about 0.6 torso lengths (shoulder centre to hip
// centre). Used until the patient's own is learned, so the angle is never
// blank at the start (it used to be null until learned, and with a hand
// resting on a desk it was never learned: no angle for the first minute).
export const TYPICAL_ARM = 0.6;
// A learned length is not trusted below this share of the typical one (an
// arm that never hangs straight down only ever looks shortened).
const MIN_SHARE_OF_TYPICAL = 0.9;
// v0.53.3 (run A-A07B36C4): nor above this share. Sitting too close at the start (hips hidden, then shoulder width
// as the scale), the left arm was learned at 0.95 torso lengths and the length only ever grows, so the whole
// exercise ran with it: the resting arm read 55° up and real lifts out to the side looked half as far out
// (judged "in front", every rep). Learned arms in every other recording: 0.54-0.73.
export const MAX_SHARE_OF_TYPICAL = 1.25;
// v0.63.1 (run A-C6F01AAD, resumed): the length is the recent window's percentile, not the longest ever seen, and
// it is learned again from scratch when the patient is placed or their resting position is taken again
// (`resetArms`). Up close during the stand question (the torso read short) it was learned at 0.75, the cap, and
// kept: seated and further back the arm read 0.53-0.65, so side lifts' out share read 0.57-0.62 against 0.62 and
// every rep of Left Arm Out was called "in front of you".

class ArmLength {
  private seen: number[] = [];
  private learned: number | null = null;

  /**
   * Learns from frames where the arm is in its lower half. Facing the
   * camera a forward arm only looks shorter than it is, so the longest it
   * is seen (a high percentile, to skip glitches) is its length: reached
   * whenever it hangs straight down.
   */
  observe(reach: number | null, drop: number | null): void {
    if (reach === null || drop === null || !(reach > 0)) return;
    if (drop < LOWER_HALF * reach) return;
    this.seen.push(reach);
    if (this.seen.length > WINDOW) this.seen.shift();
    if (this.seen.length < MIN_SAMPLES) return;
    const sorted = [...this.seen].sort((a, b) => a - b);
    const p = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * PERCENTILE))];
    this.learned = p;
  }

  /** The arm length to use: the learned one, else the typical one. */
  get(): number {
    return this.learned === null ? TYPICAL_ARM
      : Math.min(MAX_SHARE_OF_TYPICAL * TYPICAL_ARM, Math.max(this.learned, MIN_SHARE_OF_TYPICAL * TYPICAL_ARM));
  }

  isLearned(): boolean {
    return this.learned !== null;
  }
}

// Form checks facing the camera.
// Plane: the arm's direction around the body, from its sideways offset and
// the forward part left over (a 2D camera can't see forward directly):
// 0 = straight in front (flexion), 90 = straight out to the side
// (abduction). Judged only between 50° and 130° of elevation, where the
// two are clearly different.
export const PLANE_MIN_ELEV = 50;
export const PLANE_MAX_ELEV = 130;
// Bent elbow: a straight arm puts the wrist (1 + FOREARM) times as far from
// the shoulder's height as the elbow; a hand well above that means a bent
// elbow (the hand can reach a line while the upper arm hasn't).
export const FOREARM = 0.9;
export const BENT_MARGIN = 0.45; // upper-arm lengths

export function armForm(
  drop: number | null,
  wristDrop: number | null,
  out: number | null,
  length: number
): { planeDeg: number | null; elbowBent: boolean | null } {
  if (drop === null) return { planeDeg: null, elbowBent: null };
  const c = Math.max(-1, Math.min(1, drop / length));
  const elev = (Math.acos(c) * 180) / Math.PI;
  let planeDeg: number | null = null;
  if (out !== null && elev >= PLANE_MIN_ELEV && elev <= PLANE_MAX_ELEV) {
    const o = Math.min(1, out / length);
    const fwd = Math.sqrt(Math.max(0, 1 - c * c - o * o));
    planeDeg = Math.round(((Math.atan2(o, fwd) * 180) / Math.PI) * 10) / 10;
  }
  let elbowBent: boolean | null = null;
  if (wristDrop !== null && elev >= 30 && elev <= 150) {
    // Either way: the hand well above (forearm up) or well below (forearm
    // hanging, the upper arm lifted alone) where a straight arm puts it.
    elbowBent = Math.abs(drop * (1 + FOREARM) - wristDrop) > BENT_MARGIN * length;
  }
  return { planeDeg, elbowBent };
}

/** Elevation from straight down, from the elbow's drop and the arm's length. */
export function elevationFromDrop(drop: number, length: number): number {
  const c = Math.max(-1, Math.min(1, drop / length));
  return Math.round(((Math.acos(c) * 180) / Math.PI) * 10) / 10;
}

export class FlexionViewEstimator {
  private right = new ArmLength();
  private left = new ArmLength();
  private view: FacingView | null = null;
  // Shoulder width / torso length while both are seen, to convert the
  // per-shoulder-width readings when the hips are hidden.
  private swPerTorso: number | null = null;

  reset(): void {
    this.resetArms();
    this.view = null;
    this.swPerTorso = null;
  }

  /** v0.63.1: learn the arm lengths again (placed, or the resting position taken again); the view is kept. */
  resetArms(): void {
    this.right = new ArmLength();
    this.left = new ArmLength();
  }

  /** The upper-arm length in use (torso lengths): learned, else typical. */
  armLength(side: "right" | "left"): number {
    return (side === "right" ? this.right : this.left).get();
  }

  /** Whether the patient's own arm length has been learned yet. */
  armLearned(side: "right" | "left"): boolean {
    return (side === "right" ? this.right : this.left).isLearned();
  }

  /** The view the last frame was judged to be in. */
  currentView(): FacingView | null {
    return this.view;
  }

  /**
   * Updates which way the patient faces (with hysteresis, so a slight
   * turn does not flip it) and, unless side on, replaces the arm
   * elevation fields on `f` with the drop-based estimate. In place.
   */
  apply(f: MovementFeatures): void {
    const w = f.shoulderWidthRatio;
    // Hips hidden (behind a desk): convert the per-shoulder-width readings
    // to torso lengths with the ratio seen while both were visible.
    if (w !== null && this.view !== "side") {
      this.swPerTorso = this.swPerTorso === null ? w : this.swPerTorso + (w - this.swPerTorso) * 0.05;
    }
    const k = this.swPerTorso;
    const pick = (t: number | null, sw: number | null) => (t !== null ? t : sw !== null && k !== null ? Math.round(sw * k * 1000) / 1000 : null);
    const rDrop = pick(f.rightUpperArmDrop, f.rightUpperArmDropSw);
    const rReach = pick(f.rightUpperArmReach, f.rightUpperArmReachSw);
    const lDrop = pick(f.leftUpperArmDrop, f.leftUpperArmDropSw);
    const lReach = pick(f.leftUpperArmReach, f.leftUpperArmReachSw);

    if (w === null) {
      const bothShoulders = f.rightUpperArmDropSw !== null || f.leftUpperArmDropSw !== null;
      if (bothShoulders) {
        // Both shoulders seen but no hips: keep the view, or assume facing.
        this.view ??= "front";
      } else if (f.rightUpperArmReach !== null || f.leftUpperArmReach !== null) {
        // One shoulder hidden: the other is behind the body, so side on.
        this.view = "side";
      }
    } else if (this.view === null) {
      this.view = w < (SIDE_BELOW + FRONT_ABOVE) / 2 ? "side" : "front";
    } else if (this.view === "front" && w < SIDE_BELOW) {
      this.view = "side";
    } else if (this.view === "side" && w > FRONT_ABOVE) {
      this.view = "front";
    }

    if (this.view !== "front") return; // side on: the plain angle is right

    this.right.observe(rReach, rDrop);
    this.left.observe(lReach, lDrop);
    const est = (drop: number | null, arm: ArmLength): number | null =>
      drop === null ? null : elevationFromDrop(drop, arm.get());
    f.rightArmElevationDeg = est(rDrop, this.right);
    f.leftArmElevationDeg = est(lDrop, this.left);
    const rf = armForm(rDrop, pick(f.rightWristDrop, f.rightWristDropSw), pick(f.rightElbowOut, f.rightElbowOutSw), this.right.get());
    const lf = armForm(lDrop, pick(f.leftWristDrop, f.leftWristDropSw), pick(f.leftElbowOut, f.leftElbowOutSw), this.left.get());
    f.rightArmPlaneDeg = rf.planeDeg;
    f.rightElbowBent = rf.elbowBent;
    f.leftArmPlaneDeg = lf.planeDeg;
    f.leftElbowBent = lf.elbowBent;
    const share = (out: number | null, arm: ArmLength) => (out === null ? null : Math.round((out / arm.get()) * 100) / 100);
    f.rightArmOutShare = share(pick(f.rightElbowOut, f.rightElbowOutSw), this.right);
    f.leftArmOutShare = share(pick(f.leftElbowOut, f.leftElbowOutSw), this.left);
    const both = [f.rightArmElevationDeg, f.leftArmElevationDeg].filter((v): v is number => v !== null);
    f.bilateralArmElevationDeg = both.length
      ? Math.round((both.reduce((a, b) => a + b, 0) / both.length) * 10) / 10
      : null;
  }
}
