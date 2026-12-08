import { describe, expect, it } from "vitest";
import { angleRows, angleValues, elbowSource, readout, workedSides } from "./angleSet";

describe("the angles shown for checking against an instrument (v0.74.0)", () => {
  it("shows both shoulders and the worked arm's elbow for a one-arm raise", () => {
    const rows = angleRows("shoulder_flexion_left");
    expect(rows.map((r) => r.key)).toEqual(["right_shoulder", "left_shoulder", "left_elbow"]);
    expect(rows.filter((r) => r.counted).map((r) => r.key)).toEqual(["left_shoulder"]);
    expect(rows[0].label).toBe("Right shoulder (forward)");
    expect(angleRows("shoulder_abduction_right")[1].label).toBe("Left shoulder (out to side)");
  });
  it("shows both elbows for both arms", () => {
    const rows = angleRows("shoulder_abduction_bilateral");
    expect(rows.map((r) => r.key)).toEqual(["right_shoulder", "left_shoulder", "right_elbow", "left_elbow"]);
    expect(rows.filter((r) => r.counted)).toHaveLength(2);
  });
  it("shows both knees for knee exercises and sit to stand, and the trunk for side bends", () => {
    expect(angleRows("knee_extension_right").map((r) => [r.key, r.counted])).toEqual([["right_knee", true], ["left_knee", false]]);
    expect(angleRows("sit_to_stand").every((r) => r.counted)).toBe(true);
    expect(angleRows("standing_side_bend_alternating").map((r) => r.key)).toEqual(["trunk"]);
    expect(angleRows("unknown")).toEqual([]);
    expect(workedSides("knee_extension_bilateral")).toEqual(["right", "left"]);
  });
  it("reads each row from the features, null when not seen (never 0)", () => {
    const f = { rightArmElevationDeg: 92.4, leftArmElevationDeg: null, rightElbowAngleDeg: 150, leftShoulderAbductionDeg: 12 };
    expect(angleValues("shoulder_flexion_right", f)).toEqual([92.4, null, 150]);
    expect(angleValues("shoulder_flexion_right", null)).toEqual([null, null, null]);
    expect(angleValues("shoulder_abduction_right", f)).toEqual([null, 12, 150]);
    expect(angleValues("knee_extension_left", { kneeAngleRight: 95, kneeAngleLeft: 172 })).toEqual([95, 172]);
    expect(angleValues("standing_side_bend_left", { sideBendLeftDeg: -8 })).toEqual([-8]);
  });
  it("prefers the 3D elbow, and says which it used", () => {
    const w3 = { right: { elbowDeg: 168 }, left: null };
    expect(angleValues("shoulder_flexion_right", { rightElbowAngleDeg: 150 }, w3)[2]).toBe(168);
    expect(elbowSource(w3, "right")).toBe("3D");
    expect(elbowSource(w3, "left")).toBe("2D");
  });
  it("writes readings in whole degrees, the trunk with its direction", () => {
    const [sh] = angleRows("shoulder_flexion_right");
    const [trunk] = angleRows("standing_side_bend_left");
    expect(readout(sh, 92.6)).toBe("93°");
    expect(readout(sh, null)).toBe("—");
    expect(readout(trunk, 12.2)).toBe("12° left");
    expect(readout(trunk, -7.8)).toBe("8° right");
    expect(readout(trunk, 0.2)).toBe("0° upright");
  });
});

describe("row notes", () => {
  it("marks each elbow 3D or 2D, and nothing else", async () => {
    const { rowNotes } = await import("./angleSet");
    expect(rowNotes(angleRows("shoulder_flexion_bilateral"), { right: true, left: false })).toEqual([null, null, "3D", "2D"]);
    expect(rowNotes(angleRows("knee_extension_right"), null)).toEqual([null, null]);
  });
});

describe("short labels", () => {
  it("keeps the panel narrow", () => {
    expect(angleRows("shoulder_abduction_bilateral").map((r) => r.short)).toEqual(["R shoulder side", "L shoulder side", "R elbow", "L elbow"]);
    expect(angleRows("shoulder_flexion_left")[0].short).toBe("R shoulder fwd");
  });
});
