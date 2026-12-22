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

/** `scoreFloor` (v0.104.1): the score a joint needs, in place of the placing one (armLost: what the measurement reads). */
/**
 * v0.118.0 (run A-22AEC991, the fourth): where the measured hand rests, below the shoulder by this many upper arms.
 * Seated with the hands in the lap the wrist is about 1.5-1.8 upper arms below the shoulder; this is the near end.
 */
export const REST_REACH = 1.5;

export function measurable(frame: PoseFrame | null, setup: PositionSetup, scoreFloor?: number, o: { rest?: boolean } = {}): Measurable | null {
  if (!judges(setup)) return null;
  if (!frame?.personDetected) return { ok: false, missing: ["nobody in view"], body: null };
  const W = frame.sourceWidth ?? 0, H = frame.sourceHeight ?? 0;
  const A = W > 0 && H > 0 ? W / H : 16 / 9;
  const lm = frame.landmarks as Record<string, { x: number; y: number; score?: number } | undefined>;
  // v0.100.0: the clinic's positioning spec may ask for more (never less: the numbers are clamped at these floors).
  const spec = setup.spec ?? POSITIONING_DEFAULTS;
  const SCORE = scoreFloor ?? Math.max(POSITION_MIN_SCORE, spec.minScore), E = Math.max(EDGE, spec.edge);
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
      // v0.118.0 (run A-22AEC991, the fourth): placing, the hand must have room where it rests too, not only where it
      // happens to be. The camera looked down on the patient from above (shoulders 60% of the way down, hips and resting
      // hands below the picture); a hand raised to the face for a second was "measurable", so they were placed, and
      // with the hand back at rest on the bottom edge the placement was lost and found again for the next four minutes.
      if (o.rest) {
        const restY = sh.y + upper * REST_REACH;
        if (restY > 1 - E) missing.push(`room below for the ${s} hand at rest`);
      }
    }
  }
  if (missing.length) return { ok: false, missing, body: null };
  return { ok: true, missing, body: { cx: (Math.min(...xs) + Math.max(...xs)) / 2 / A, top: Math.min(...ys), bottom: Math.max(...ys) } };
}

/** v0.104.1: an arm this far from straight down (degrees) is being lifted: the hands-cut watch's, not this check's. */
export const DOWN_WITHIN_DEG = 45;
/** v0.104.1: and the elbow at least this many shoulder widths below the shoulder (at rest about 0.75-0.8). */
export const DOWN_DROP_SW = 0.5;
/** v0.104.1: once placed, the score a joint needs to count as seen (the measurement's own, MIN_LANDMARK_SCORE). */
export const SEEN_SCORE = 0.35;

export type ArmLost = { sides: ("right" | "left")[]; missing: string[]; why: "unseen" | "room" | "small" };

/**
 * v0.104.1 (run A-22AEC991, the owner: "I moved back to the camera and she has no clue that I am out of calibration"):
 * once placed, being too close or the head leaving the top no longer stopped an arm exercise (soft issues, kept so a
 * patient standing up mid-set isn't stopped for framing). So nothing noticed when the patient stood up with the
 * shoulders at the top of the picture (no room left to lift), or came right up to the camera with the elbow on the
 * bottom edge and the hand in and out of the picture: the calibration asked for a lift it couldn't measure for 35 s.
 * Once placed, the same rule as placing (`measurable`) still holds, read while the arm is down (a lift is the hands-cut
 * watch's: handsCut.ts). Null when it can be measured, while an arm is lifted, or for set-ups this doesn't judge.
 */
export function armLost(frame: PoseFrame | null, setup: PositionSetup): ArmLost | null {
  if (!judges(setup) || !frame?.personDetected) return null;
  if (setup.coverage === "torso_and_hips" && !setup.reachDeg) return null; // side bends: the trunk
  const lm = frame.landmarks as Record<string, { x: number; y: number; score?: number } | undefined>;
  const W = frame.sourceWidth ?? 0, H = frame.sourceHeight ?? 0;
  const A = W > 0 && H > 0 ? W / H : 16 / 9;
  const sides = SIDES(setup.side);
  const lS = lm.left_shoulder, rS = lm.right_shoulder;
  const shW = lS && rS ? Math.abs(lS.x - rS.x) * A : null;
  for (const s of sides) {
    const sh = lm[`${s}_shoulder`], el = lm[`${s}_elbow`];
    if (!sh || !el || (sh.score ?? 0) < 0.5 || (el.score ?? 0) < 0.5) continue;
    const dx = (el.x - sh.x) * A, dy = el.y - sh.y;
    const fromDown = (Math.atan2(Math.abs(dx), dy) * 180) / Math.PI; // 0 straight down, 90 level, 180 up
    if (fromDown > DOWN_WITHIN_DEG) return null;
    // Facing the camera a forward raise points the arm at the lens: the elbow stays under the shoulder in the picture
    // but close to it (the upper arm looks short). Down means the elbow well below the shoulder.
    // v0.117.0 (run A-22AEC991): leaning right up to the camera, the shoulders doubled in width and the hanging upper
    // arm read "short", so it was taken for a forward raise and the lost hand never placed them again (45 s). A hand
    // below the bottom of the picture is an arm hanging down, not one pointing at the lens.
    const wr = lm[`${s}_wrist`];
    const handBelow = !!wr && wr.y > 1;
    if (shW !== null && dy < DOWN_DROP_SW * shW && !handBelow) return null;
  }
  // Once placed, a joint counts as seen at the score the measurement itself reads it at (extractMovementFeatures
  // MIN_LANDMARK_SCORE): a dip in the tracking that the reps don't mind doesn't place them again.
  const m = measurable(frame, setup, SEEN_SCORE);
  if (!m || m.ok) return null;
  const why = m.missing.some((x) => x.startsWith("room")) ? "room" : m.missing.some((x) => x.includes("bigger")) ? "small" : "unseen";
  const lostSides = sides.filter((s) => m.missing.some((x) => x.includes(s))) as ("right" | "left")[];
  return { sides: lostSides.length ? lostSides : sides, missing: m.missing, why };
}

/** What Leena says when the exercise can no longer be measured once placed. */
export function armLostLine(sides: ("right" | "left")[], why: ArmLost["why"] = "unseen"): { say: string; retry: string } {
  const arm = sides.length > 1 ? "both arms" : `your ${sides[0]} arm`;
  if (why === "room") return {
    say: `I need a little more room above you to see ${arm} lift. Please move back a little from the camera.`,
    retry: "A little further back, please.",
  };
  if (why === "small") return {
    say: "You're a little far from the camera now. Please come a little closer.",
    retry: "A little closer, please.",
  };
  // v0.118.0 (run A-22AEC991, the fourth): it was "I can't see your left arm properly any more. Please move back a
  // little, so I can see your whole left arm, down to your hand." (9.5 s): said four times, the patient had often sat
  // back before it ended. Seen by the camera, this is nearly always leaning in towards the screen.
  const hands = sides.length > 1 ? "both hands" : `your ${sides[0]} hand`;
  return {
    // v0.148.0 (the run on 2026-12-22: said to a patient standing up): words for either posture.
    say: `Move back a little, so I can see ${hands}.`,
    retry: `A little further back, so I can see ${hands}.`,
  };
}
