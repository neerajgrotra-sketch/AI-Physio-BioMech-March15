// ============================================================
// lib/interpreter/upright.ts — arm raises: the body stays upright (v0.135.0)
// ============================================================
// Run A-A80A615E (the owner: "there is no integrity of exercise maintained, user could do whatever they want"): four of
// the six reps counted in Left Arm Raise were side bends with the arm curled over the head. The arm read 126-152° up
// (the target 110°) and its plane "forward", so they counted; the shoulders were tilted 31-38° and the body leaned
// 9-14°. Counted raises in every earlier recording held the shoulders within about 15° (a few to 19°) and the body
// within 8°; the one at 29° (run A-635414C9) was the arm out diagonally with the body twisted, not a raise.
//
// An arm raise (forward or out to the side, one arm or both) now needs the body upright at the target: shoulders
// tilted no more than `uprightTiltDeg` and the body leaning sideways no more than `uprightLeanDeg` (both in the
// exercise's form settings, from the Coach Lab). Otherwise it is a form fault ("upright"): the hold waits for it like
// a drifting arm, Leena says "Keep your body upright…", and an attempt lowered that way misses as failed_balance.
// Unset (recordings made before): not judged, so they replay as they ran. Pure.
// ============================================================

import type { FormSettings } from "@/lib/interpreter/formSettings";

type Posture = { shoulderTiltDeg: number | null; torsoLeanDeg: number | null };

/** false: the body isn't upright; true: it is; null: not judged (off, or not seen). */
export function uprightOk(f: Posture | null | undefined, form: Pick<FormSettings, "uprightTiltDeg" | "uprightLeanDeg">): boolean | null {
  if (!f) return null;
  const tiltMax = form.uprightTiltDeg, leanMax = form.uprightLeanDeg;
  if (tiltMax === undefined && leanMax === undefined) return null;
  const tilt = f.shoulderTiltDeg, lean = f.torsoLeanDeg;
  if (tilt === null && lean === null) return null;
  if (tiltMax !== undefined && tilt !== null && Math.abs(tilt) > tiltMax) return false;
  if (leanMax !== undefined && lean !== null && Math.abs(lean) > leanMax) return false;
  return true;
}

export const UPRIGHT_LINE = "Keep your body upright, and lift from your shoulder.";
