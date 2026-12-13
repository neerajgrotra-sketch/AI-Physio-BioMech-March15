// ============================================================
// lib/positioning/measurable.ts
// ============================================================
// v0.98.0 (docs/LEENA.md Part 7, "intelligence advises, never blocks"): can the camera measure THIS exercise from
// this frame? Only what the measurement itself reads: the joints the angle is worked out from, inside the picture,
// big enough to track, and room for the hand where the exercise takes it. Not the head, not the hips of an arm raise
// (arm elevation is shoulder to elbow against straight down; facing the camera the drop is scaled by the shoulder
// width when the hips are hidden), not where the body sits in the picture.
//
// assessPosition (positionCoach.ts) still gives the best framing; when its only complaint is about framing
// (`ADVISORY`) and this says the exercise can be measured, placement goes ahead and the complaint becomes advice.
// Arm raises (forward, out to the side) and side bends; knees and sit to stand keep assessPosition's rules.
// ============================================================

import type { PoseFrame } from "@/lib/types/pose";
import { POSITION_MIN_SCORE, type PositionSetup } from "./positionCoach";
import { POSITIONING_DEFAULTS } from "./positioningSpec";

/** Framing complaints that never stop a session the camera can measure. */
export const ADVISORY = new Set([
  "too_close", "too_close_wide", "tilt_up", "tilt_down", "move_left", "move_right", "shift_left", "shift_right",
]);
/** A joint this close to the picture's edge (share of width / height) counts as out of it. */
export const EDGE = 0.02;
/** The upper arm (shoulder to elbow, picture heights) must be at least this long to be tracked well (a torso of ~0.12). */
export const MIN_UPPER_ARM = 0.065;
/** Shoulder to hand, in upper-arm lengths (the hand target uses the same, reachGuide.ts). */
export const HAND_REACH = 1.9;

export type Measurable = {
  ok: boolean;
  /** What is missing, in plain words for the log ("the right wrist", "room for the right hand"). */
  missing: string[];
  /** The measured joints' box, for the tracker's stillness check. */
  body: { cx: number; top: number; bottom: number } | null;
};

/** The setups this judges; others return null (assessPosition alone decides). */
export function judges(setup: PositionSetup): boolean {
  return setup.reach === "arm_up_forward" || setup.reach === "arm_up_side";
}

const SIDES = (side: string | undefined): ("right" | "left")[] =>
  side === "right" ? ["right"] : side === "left" ? ["left"] : ["right", "left"];

export function measurable(frame: PoseFrame | null, setup: PositionSetup): Measurable | null {
  if (!judges(setup)) return null;
  if (!frame?.personDetected) return { ok: false, missing: ["nobody in view"], body: null };
  const W = frame.sourceWidth ?? 0, H = frame.sourceHeight ?? 0;
  const A = W > 0 && H > 0 ? W / H : 16 / 9;
  const lm = frame.landmarks as Record<string, { x: number; y: number; score?: number } | undefined>;
  // v0.100.0: the clinic's positioning spec may ask for more (never less: the numbers are clamped at these floors).
  const spec = setup.spec ?? POSITIONING_DEFAULTS;
  const SCORE = Math.max(POSITION_MIN_SCORE, spec.minScore), E = Math.max(EDGE, spec.edge);
  const MIN_ARM = Math.max(MIN_UPPER_ARM * 0.6, spec.minUpperArm);
  const inside = (k: string) => {
    const p = lm[k];
    return !!p && (p.score ?? 0) >= SCORE && p.x >= E && p.x <= 1 - E && p.y >= E && p.y <= 1 - E;
  };
  const at = (k: string) => ({ x: lm[k]!.x * A, y: lm[k]!.y });
  const missing: string[] = [];
  const need = (k: string) => { if (!inside(k)) missing.push(`the ${k.replace("_", " ")}`); };

  const bend = setup.coverage === "torso_and_hips" && !setup.reachDeg; // a side bend: the trunk's line
  need("left_shoulder"); need("right_shoulder");
  if (bend) { need("left_hip"); need("right_hip"); }
  const sides = bend ? [] : SIDES(setup.side);
  for (const s of sides) { need(`${s}_elbow`); need(`${s}_wrist`); }
  if (missing.length) return { ok: false, missing, body: null };

  const lSh = at("left_shoulder"), rSh = at("right_shoulder");
  const shMid = { x: (lSh.x + rSh.x) / 2, y: (lSh.y + rSh.y) / 2 };
  const xs = [lSh.x, rSh.x], ys = [lSh.y, rSh.y];

  if (bend) {
    const lHip = at("left_hip"), rHip = at("right_hip");
    xs.push(lHip.x, rHip.x); ys.push(lHip.y, rHip.y);
    const torso = Math.hypot((lHip.x + rHip.x) / 2 - shMid.x, (lHip.y + rHip.y) / 2 - shMid.y);
    if (torso < 0.12) missing.push("a bigger body (come a little closer)");
    // The lean moves the shoulders sideways about half a torso at most, and the head stays above them.
    if (shMid.y - torso * 0.6 < 0) missing.push("room above the shoulders");
  } else {
    const deg = ((setup.reachDeg ?? 180) * Math.PI) / 180;
    const nose = inside("nose") ? at("nose") : null;
    for (const s of sides) {
      const sh = s === "right" ? rSh : lSh, el = at(`${s}_elbow`), wr = at(`${s}_wrist`);
      xs.push(el.x, wr.x); ys.push(el.y, wr.y);
      const upper = Math.hypot(el.x - sh.x, el.y - sh.y);
      if (upper < MIN_ARM) { missing.push(`a bigger ${s} arm (come a little closer)`); continue; }
      const reach = upper * HAND_REACH;
      // Where the hand gets to: up by cos, out (to its own side for abduction, forward side on) by sin.
      const handY = sh.y + reach * Math.cos(deg);
      let handX = sh.x;
      if (setup.reach === "arm_up_side") {
        const out = Math.sign(sh.x - shMid.x) || (s === "right" ? -1 : 1);
        handX = sh.x + out * reach * Math.sin(Math.min(deg, Math.PI / 2));
      } else if (nose && Math.abs(lSh.x - rSh.x) < upper) {
        // Side on: forward is the way the nose points.
        handX = sh.x + Math.sign(nose.x - shMid.x) * reach * Math.sin(Math.min(deg, Math.PI / 2));
      }
      if (handY < E || handX < E * A || handX > A * (1 - E)) missing.push(`room for the ${s} hand`);
      ys.push(handY); xs.push(handX);
    }
  }
  if (missing.length) return { ok: false, missing, body: null };
  return { ok: true, missing, body: { cx: (Math.min(...xs) + Math.max(...xs)) / 2 / A, top: Math.min(...ys), bottom: Math.max(...ys) } };
}
