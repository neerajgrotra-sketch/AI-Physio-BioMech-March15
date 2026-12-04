import { describe, expect, it } from "vitest";
import { angleJoints, angleTone } from "./videoOverlay";

describe("video overlay (v0.43.0)", () => {
  it("draws each exercise's angle at its joint", () => {
    expect(angleJoints("shoulder_flexion_left")).toEqual([{ at: "left_shoulder", from: "down", to: "left_elbow", label: "left shoulder" }]);
    expect(angleJoints("shoulder_abduction_bilateral").map((j) => j.at)).toEqual(["right_shoulder", "left_shoulder"]);
    expect(angleJoints("knee_extension_right")[0]).toMatchObject({ at: "right_knee", from: "right_hip", to: "right_ankle" });
    expect(angleJoints("standing_side_bend_left")[0].at).toBe("mid_hip");
    expect(angleJoints("something_else")).toEqual([]);
  });
  it("colours the readout by the lines", () => {
    const lines = { start: 30, target: 90 };
    expect(angleTone(20, lines)).toBe("below");
    expect(angleTone(60, lines)).toBe("rising");
    expect(angleTone(95, lines)).toBe("target");
    expect(angleTone(null, lines)).toBe("none");
  });
});
