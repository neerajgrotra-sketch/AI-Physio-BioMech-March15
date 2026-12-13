import { describe, expect, it } from "vitest";
import { oppositeOf, reachSampleOf } from "./reachSample";

const feats = { rightArmElevationDeg: 120, leftArmElevationDeg: 30, rightShoulderAbductionDeg: 60, leftShoulderAbductionDeg: 95,
  rightArmOutShare: 0.3, leftArmOutShare: 0.8, rightElbowBent: false, leftElbowBent: true };
const world3d = { right: { elevDeg: 118, planeDeg: 35, elbowDeg: 165 }, left: { elevDeg: 25, planeDeg: 70, elbowDeg: 120 } };
const base = { feats, frame: { landmarks: {}, personDetected: true, timestamp: 0 }, world3d, target: 110, exerciseMetric: 77, baselineReady: true };

describe("what the quick check reads from a frame (v0.104.0, shared by the session and the replay)", () => {
  it("a one-arm check reads that arm, the other arm and its 3D form", () => {
    const { metric, sample } = reachSampleOf({ ...base, kind: "forward", side: "right", exerciseSide: "right" });
    expect(metric).toBe(120);
    expect(sample.other).toBe(30);
    expect(sample.plane3d).toBe(35);
    expect(sample.elev3d).toBe(118);
    expect(sample.straight).toBe(true);
    expect(sample.arms).toBeUndefined();
    expect(sample.abd?.left?.out).toBe(0.8);
  });
  it("out to the side reads the abduction angle, and no 3D elevation", () => {
    const { metric, sample } = reachSampleOf({ ...base, kind: "side", side: "left", exerciseSide: "left" });
    expect(metric).toBe(95);
    expect(sample.other).toBe(60);
    expect(sample.elev3d).toBeNull();
    expect(sample.straight).toBe(false);
  });
  it("a both-arms check on a one-arm exercise reads the higher arm; on a both-arms exercise, the exercise's own metric", () => {
    expect(reachSampleOf({ ...base, kind: "forward", side: "both", exerciseSide: "right" }).metric).toBe(120);
    expect(reachSampleOf({ ...base, kind: "forward", side: "both", exerciseSide: "both" }).metric).toBe(77);
  });
  it("form references only from an arm that is up", () => {
    const { sample } = reachSampleOf({ ...base, kind: "forward", side: "both", exerciseSide: "both" });
    expect(sample.arms?.right).toEqual({ plane: 35, elbow: 165 });
    expect(sample.arms?.left).toEqual({ plane: null, elbow: null });
  });
  it("the other arm on the check's scale", () => {
    expect(oppositeOf(feats, "side", "right")).toBe(95);
    expect(oppositeOf(null, "forward", "left")).toBeNull();
  });
});
