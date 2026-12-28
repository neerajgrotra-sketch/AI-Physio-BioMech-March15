// ============================================================
// lib/library/videoOverlay.ts
// ============================================================
// What the review screen draws over a capture's video (v0.43.0, the owner: "show the actual angle measurements so the
// physio can see what the system is measuring and verify against their own instruments"). Pure, videoOverlay.test.ts.
//   `angleJoints(slug)`: where each exercise's measurement lives on the body: the joint the angle is drawn at and the
//   two body points that make its arms (arm raises: straight down and the upper arm, at the shoulder; knees: the thigh
//   and the shin, at the knee; side bends: upright and the hips-to-shoulders line, at the hips' middle).
//   `angleTone`: the readout's colour (under the start line, on the way, at the target).
// The number shown is always the engine's own measurement (the replayed metric), not the angle as drawn: the picture is
// flat and the engine works in true image proportions and, facing the camera, from the elbow's drop.
// ============================================================

import { ruleFor } from "@/lib/exercises/rulebook";

export type JointSpec = {
  /** The joint the arc is drawn at ("mid_hip" = the middle of the hips). */
  at: string;
  /** The first arm: a body point, or "down" / "up" (straight down / up from the joint). */
  from: string;
  /** The second arm: a body point. */
  to: string;
  label: string;
};

const side = (slug: string): Array<"left" | "right"> =>
  /bilateral|both/.test(slug) ? ["right", "left"] : /_left/.test(slug) ? ["left"] : ["right"];

export function angleJoints(slug: string): JointSpec[] {
  // Streamlining step 2f: the joints from the movement's file (`review.angles`, `camera.centered`).
  const rule = ruleFor(slug);
  const kind = rule?.review.angles.kind;
  if (kind === "arm")
    return side(slug).map((s) => ({ at: `${s}_shoulder`, from: "down", to: `${s}_elbow`, label: `${s} shoulder` }));
  if (kind === "knee" && rule?.camera.centered)
    return [{ at: "right_knee", from: "right_hip", to: "right_ankle", label: "knee" }];
  if (kind === "knee")
    return side(slug).map((s) => ({ at: `${s}_knee`, from: `${s}_hip`, to: `${s}_ankle`, label: `${s} knee` }));
  if (kind === "elbow")
    return side(slug).map((s) => ({ at: `${s}_elbow`, from: `${s}_shoulder`, to: `${s}_wrist`, label: `${s} elbow` }));
  if (kind === "hip")
    return side(slug).map((s) => ({ at: `${s}_hip`, from: `${s}_shoulder`, to: `${s}_knee`, label: `${s} hip` }));
  if (kind === "trunk")
    return [{ at: "mid_hip", from: "up", to: "mid_shoulder", label: "side bend" }];
  return [];
}

export type Tone = "below" | "rising" | "target" | "none";
export function angleTone(v: number | null, lines: { start: number; target: number }): Tone {
  if (v == null) return "none";
  // Knee and arm metrics rise towards the target; a target under the start (none today) would read the other way.
  const up = lines.target >= lines.start;
  if (up ? v >= lines.target : v <= lines.target) return "target";
  if (up ? v > lines.start : v < lines.start) return "rising";
  return "below";
}
