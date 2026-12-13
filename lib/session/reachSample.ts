// ============================================================
// lib/session/reachSample.ts
// ============================================================
// v0.104.0 (docs/LEENA.md Part 8 M3): what the arm quick check (ReachCheck) reads from one frame, in one place, so
// the live session (SessionRunner) and the calibration replay (lib/testing/calibrationReplay.ts) feed it the same.
// It was written inline in SessionRunner's tick. Pure.
// ============================================================

import type { Arm3D } from "@/lib/biomechanics/world3d";
import { handOffset } from "@/lib/pose/reachGuide";
import type { ReachKind, ReachSample } from "@/lib/session/reachCheck";

type Feats = Record<string, unknown> | null | undefined;
const num = (f: Feats, k: string): number | null => {
  const v = f?.[k];
  return typeof v === "number" && Number.isFinite(v) ? v : null;
};
const keyOf = (kind: ReachKind, a: "right" | "left") =>
  kind === "side" ? `${a}ShoulderAbductionDeg` : `${a}ArmElevationDeg`;

/** The other arm's reading on the check's own scale (the wrong-arm and both-arms rules). */
export function oppositeOf(feats: Feats, kind: ReachKind, side: "right" | "left"): number | null {
  return num(feats, keyOf(kind, side === "left" ? "right" : "left"));
}

/**
 * One frame for the check: the arm's reading (`metric`) and the sample. A one-arm check reads that arm itself; a
 * both-arms check on a one-arm exercise reads the higher arm (v0.35.1); a both-arms exercise reads `exerciseMetric`
 * (its own metric, the lower arm). Form references are taken from an arm only while it is up (v0.35.1).
 */
export function reachSampleOf(o: {
  feats: Feats;
  frame: unknown;
  world3d: { right: Arm3D | null; left: Arm3D | null };
  kind: ReachKind;
  side: "right" | "left" | "both";
  /** The exercise's side ("right", "left", or both / none). */
  exerciseSide: string | null | undefined;
  target: number | null | undefined;
  /** The exercise's own metric this frame (both-arms exercises). */
  exerciseMetric: number | null;
  baselineReady: boolean;
}): { metric: number | null; sample: ReachSample } {
  const { feats, kind, side, world3d } = o;
  const sd = side === "both" ? null : side;
  const armSide = sd ?? "right";
  const straight = feats?.[armSide === "left" ? "leftElbowBent" : "rightElbowBent"] !== true;
  const elev3d = sd && kind === "forward" ? world3d[sd]?.elevDeg ?? null : null;
  const w3 = sd ? world3d[sd] : null;
  const armUp = (a: "right" | "left") => {
    const v = num(feats, keyOf(kind, a));
    return v !== null && v >= (o.target ?? 110) - 10;
  };
  const armForm = (a: "right" | "left") => armUp(a)
    ? { plane: world3d[a]?.planeDeg ?? null, elbow: world3d[a]?.elbowDeg ?? null } : { plane: null, elbow: null };
  const arms = { right: armForm("right"), left: armForm("left") };
  const metric = sd ? num(feats, keyOf(kind, sd))
    : o.exerciseSide !== "both"
      ? (() => {
          const a = num(feats, keyOf(kind, "right")), b = num(feats, keyOf(kind, "left"));
          return a === null && b === null ? null : Math.max(a ?? -Infinity, b ?? -Infinity);
        })()
      : o.exerciseMetric;
  return {
    metric,
    sample: {
      off: sd && kind === "forward" ? handOffset(o.frame as never, sd) : null, straight, elev3d,
      plane3d: w3?.planeDeg ?? null, elbow3d: w3?.elbowDeg ?? null, arms: sd ? undefined : arms,
      abd: {
        right: { elev: num(feats, "rightArmElevationDeg"), out: num(feats, "rightArmOutShare") },
        left: { elev: num(feats, "leftArmElevationDeg"), out: num(feats, "leftArmOutShare") },
      },
      other: sd ? oppositeOf(feats, kind, sd) : null,
      baselineReady: o.baselineReady,
    },
  };
}
