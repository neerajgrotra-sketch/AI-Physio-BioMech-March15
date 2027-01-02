// ============================================================
// lib/pose/figurePose.ts
// ============================================================
// The guide figure's pose from the move library (docs/LEENA_SKELETON.md, PR C). Each of the six figures is a move
// made in the move lab (lib/pose/library/*.json): its first key is the rest, its `peak` key the target. The figure's
// one number (`armDeg`: the patient's reading during a rep, or the demonstration's) sets the driven joint exactly, and
// carries the rest of the body the same share of the way from rest to the peak. So what the body does is data; this
// file only says which joint each figure follows. Pure.
// ============================================================

import type { Figure } from "@/lib/exercises/movements/guide";
import { SEATED, STANDING, mirrorPose, type Pose, type SideAngles } from "./skeleton";
import { ANGLES, fromJSON, getAngle, poseAt, setAngle, type Move } from "./moves";
import armRaise from "./library/arm-raise-forward.json";
import armOut from "./library/arm-out-to-side.json";
import curl from "./library/bicep-curl.json";
import knee from "./library/seated-knee-extension.json";
import stand from "./library/sit-to-stand.json";
import bend from "./library/side-bend-right.json";
import raise from "./library/knee-raise.json";
import squat from "./library/mini-squat.json";
import cross from "./library/elbow-to-knee.json";

const load = (j: unknown): Move => {
  const r = fromJSON(JSON.stringify(j));
  if (!("move" in r)) throw new Error(`figurePose: a library move doesn't load: ${r.error}`);
  return r.move;
};

/** How each figure follows its number: the move, the key that is the target, and the joint the number sets. */
type Follow = {
  move: Move;
  peak: number;
  /** "angle": the number is the joint's angle (`toAngle` converts it); "progress": the number is 0..1 of the way. */
  mode: "angle" | "progress";
  /** "progress": the key it starts from (default the first); v0.175.0: the elbow to knee starts with the hands up. */
  from?: number;
  joint?: string;
  toAngle?: (armDeg: number) => number;
  /** Joints that lead, going their own share of the way (`share`); the rest go the driven joint's share. The side
   *  bend's reaching arm leads: it is up by half the target (today's drawing) while the trunk is still bending. */
  lead?: { joints: string[]; share: (armDeg: number, targetDeg: number) => number };
  /** Joints copied to the other side for "both". */
  both?: (keyof SideAngles)[];
};

export const FOLLOW: Record<Figure, Follow> = {
  forward: { move: load(armRaise), peak: 1, mode: "angle", joint: "r.shoulderFlex", both: ["shoulderFlex", "shoulderAbd", "shoulderER", "elbowFlex"] },
  side: { move: load(armOut), peak: 1, mode: "angle", joint: "r.shoulderAbd", both: ["shoulderFlex", "shoulderAbd", "shoulderER", "elbowFlex"] },
  curl: { move: load(curl), peak: 1, mode: "angle", joint: "r.elbowFlex", both: ["shoulderFlex", "shoulderAbd", "shoulderER", "elbowFlex"] },
  // The knee figure's number is the knee's interior angle (90 bent .. 180 straight).
  knee: { move: load(knee), peak: 1, mode: "angle", joint: "r.kneeFlex", toAngle: (d) => 180 - d, both: ["kneeFlex"] },
  stand: { move: load(stand), peak: 2, mode: "progress" },
  // The side bend's number is the trunk's tilt; the arm goes up first, done by half the target (today's drawing).
  bend: { move: load(bend), peak: 1, mode: "angle", joint: "trunk.side",
    lead: { joints: ["l.shoulderFlex", "l.shoulderAbd", "l.shoulderER", "l.elbowFlex"], share: (d, t) => d / Math.max(1, t * 0.5) } },
  // v0.162.0 (step E): the standing knee raise, the first figure made only in the lab. The number is the hip's flexion.
  raise: { move: load(raise), peak: 1, mode: "angle", joint: "r.hipFlex" },
  // v0.174.0: the mini squat, made as a move (feet planted, hips down and back, arms forward). Its number is 0..1 of
  // the way down to the target.
  squat: { move: load(squat), peak: 1, mode: "progress" },
  // v0.175.0: the standing elbow to knee, from the hands behind the head (key 1) to the knee and elbow together (key 3; v0.175.1: key 2 keeps the hand by the head on the way).
  cross: { move: load(cross), peak: 3, mode: "progress", from: 1 },
};

const ARM: (keyof SideAngles)[] = ["shoulderFlex", "shoulderAbd", "shoulderER", "elbowFlex"];
const LEG: (keyof SideAngles)[] = ["hipFlex", "hipAbd", "hipER", "kneeFlex"];

/** Straight-line blend (not eased: the patient's reading, not a demonstration, sets the pace). */
function lerp(a: Pose, b: Pose, t: number): Pose {
  let out: Pose = {};
  for (const d of ANGLES) out = setAngle(out, d.path, getAngle(a, d.path) + (getAngle(b, d.path) - getAngle(a, d.path)) * t);
  return out;
}

/** Seated or standing, whatever the move was made as: the legs (and any resting arm) from that posture. */
function posture(p: Pose, seated: boolean, made: Move["posture"]): Pose {
  if ((made === "seated") === seated) return p;
  const to = seated ? SEATED : STANDING, from = seated ? STANDING : SEATED;
  const out: Pose = { ...p, r: { ...p.r }, l: { ...p.l } };
  // v0.163.0: a standing move's hip shift (the side bend's) stays standing: seated, the hips stay on the chair.
  if (seated && out.pelvis?.x) out.pelvis = { ...out.pelvis, x: 0 };
  for (const k of ["r", "l"] as const) {
    for (const j of LEG) out[k]![j] = to[k]?.[j] ?? 0;
    if (ARM.every((j) => Math.abs((p[k]?.[j] ?? 0) - (from[k]?.[j] ?? 0)) < 1e-6)) for (const j of ARM) out[k]![j] = to[k]?.[j] ?? 0;
  }
  return out;
}

export type FigureIn = {
  movement: Figure;
  armDeg: number;
  /** Both arms (or knees): the left one's own number. */
  armDegLeft?: number;
  targetDeg: number;
  side: "right" | "left" | "both";
  seated: boolean;
};

/** The figure's pose for its number. */
export function figurePose(i: FigureIn): Pose {
  const f = FOLLOW[i.movement];
  const m = f.move, rest = m.keys[0].pose, peak = m.keys[Math.min(f.peak, m.keys.length - 1)].pose;
  let p: Pose;
  if (f.mode === "progress") {
    const t = Math.max(0, Math.min(1, i.armDeg));
    const a = m.keys[f.from ?? 0].at;
    p = poseAt(m, a + t * (m.keys[f.peak].at - a), false);
  } else {
    const v = (f.toAngle ?? ((d: number) => d))(i.armDeg);
    const v0 = getAngle(rest, f.joint!), v1 = getAngle(peak, f.joint!);
    const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
    const share = v1 === v0 ? 1 : (v - v0) / (v1 - v0);
    p = setAngle(lerp(rest, peak, clamp01(share)), f.joint!, v);
    if (f.lead) {
      const led = lerp(rest, peak, clamp01(f.lead.share(i.armDeg, i.targetDeg)));
      for (const j of f.lead.joints) p = setAngle(p, j, getAngle(led, j));
    }
    if (i.side === "both" && f.both) {
      const vl = (f.toAngle ?? ((d: number) => d))(i.armDegLeft ?? i.armDeg);
      const left: Pose = setAngle(lerp(rest, peak, Math.max(0, Math.min(1, v1 === v0 ? 1 : (vl - v0) / (v1 - v0)))), f.joint!, vl);
      p = { ...p, l: { ...p.l } };
      for (const j of f.both) p.l![j] = left.r?.[j] ?? 0;
    }
  }
  // (Sit to stand has its own legs: it is seated, then standing.)
  if (f.mode === "angle") p = posture(p, i.seated, m.posture);
  // The library's moves are right-sided: the left side is the mirror image.
  return i.side === "left" ? mirrorPose(p) : p;
}
