// ============================================================
// lib/exercises/bendArm.ts
// ============================================================
// v0.111.0 (run A-AF4BADA2, the owner: "users discovered that Leena did not care if the arm was up or not"): a side
// bend is a reach up and over. Leaning to the right, the LEFT arm reaches over the head (the template's words: "Reach
// your left arm up and over…"), and the other way round. Side Bend Right's reps 4-6 counted with both wrists below
// the shoulders (the wrist 0.11-0.26 picture heights under its shoulder); the good reps had it 0.05-0.25 above.
// The hold runs only while the reaching wrist is above its shoulder; a lean done without it fails as failed_form.
// ============================================================

import type { MovementFeatures } from "@/lib/types/movement";

/** How far above its shoulder the reaching wrist must be, in picture heights (0 = level with it). */
export const ARM_UP_DY = 0;

/** The arm that reaches over when leaning to this side: the other one. */
export function reachingArm(lean: "left" | "right"): "left" | "right" {
  return lean === "left" ? "right" : "left";
}

/** The side a side bend leans to, from its counted metric (null for other exercises). */
export function leanOf(metric: string): "left" | "right" | null {
  return metric === "sideBendLeftDeg" ? "left" : metric === "sideBendRightDeg" ? "right" : null;
}

/** Whether the reaching arm is up: true / false, or null when its wrist or shoulder isn't seen (never a fault:
 *  a hand overhead can leave the top of the picture). */
export function bendArmUp(f: Pick<MovementFeatures, "leftWristToShoulderDy" | "rightWristToShoulderDy">, lean: "left" | "right"): boolean | null {
  const dy = reachingArm(lean) === "left" ? f.leftWristToShoulderDy : f.rightWristToShoulderDy;
  if (dy === null || dy === undefined) return null;
  return dy >= ARM_UP_DY;
}

/** v0.124.0 (run A-C6F01AAD): over the head, the wrist this many torso lengths above the nose. Full reaches in our
 *  recordings held 0.6-0.9 (every one still counts); the run's hand-by-the-ear side bends 0.07-0.5 (none count). */
export const OVER_HEAD = 0.55;

/** Whether the reaching hand is over the head: true / false, or null when it can't be read (never a fault). */
export function bendArmOver(f: Pick<MovementFeatures, "leftWristOverHead" | "rightWristOverHead">, lean: "left" | "right", min = OVER_HEAD): boolean | null {
  const v = overHeadOf(f, lean);
  if (v === null) return null;
  return v >= min;
}

/** The reaching hand's height over the head (torso lengths above the nose), or null. */
export function overHeadOf(f: Pick<MovementFeatures, "leftWristOverHead" | "rightWristOverHead">, lean: "left" | "right"): number | null {
  const v = reachingArm(lean) === "left" ? f.leftWristOverHead : f.rightWristOverHead;
  return v === null || v === undefined || !Number.isFinite(v) ? null : v;
}

/** The arm check an exercise's settings ask for: over the head (its Watch for tick), above the shoulder (the clinic's
 *  Coach Lab setting), or none. Null when it can't be read. */
export function bendArmOk(f: Pick<MovementFeatures, "leftWristOverHead" | "rightWristOverHead" | "leftWristToShoulderDy" | "rightWristToShoulderDy">,
  lean: "left" | "right", form: { bendArmUp: boolean; bendArmOver?: boolean; bendOverMin?: number; bendOverLine?: number }): boolean | null {
  if (form.bendArmOver) return bendArmOver(f, lean, form.bendOverMin ?? form.bendOverLine ?? OVER_HEAD);
  if (form.bendArmUp) return bendArmUp(f, lean);
  return true;
}

/** What the coach says when the reaching arm is down. */
export function armUpLine(lean: "left" | "right"): string {
  return `Reach your ${reachingArm(lean)} arm up and over your head as you lean.`;
}
