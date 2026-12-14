import { describe, expect, it } from "vitest";
import { armUpLine, bendArmUp, leanOf, reachingArm } from "./bendArm";

describe("the side bend's reaching arm (v0.111.0)", () => {
  it("the arm opposite the lean reaches over", () => {
    expect(reachingArm("right")).toBe("left");
    expect(reachingArm("left")).toBe("right");
    expect(leanOf("sideBendRightDeg")).toBe("right");
    expect(leanOf("rightArmElevationDeg")).toBeNull();
  });
  it("up when its wrist is above its shoulder, down when below (run A-AF4BADA2's readings)", () => {
    expect(bendArmUp({ leftWristToShoulderDy: 0.12, rightWristToShoulderDy: -0.2 }, "right")).toBe(true);
    expect(bendArmUp({ leftWristToShoulderDy: -0.15, rightWristToShoulderDy: -0.2 }, "right")).toBe(false);
    expect(bendArmUp({ leftWristToShoulderDy: -0.15, rightWristToShoulderDy: 0.1 }, "left")).toBe(true);
  });
  it("unknown when the wrist isn't seen", () => {
    expect(bendArmUp({ leftWristToShoulderDy: null, rightWristToShoulderDy: -0.2 }, "right")).toBeNull();
  });
  it("names the arm", () => {
    expect(armUpLine("right")).toBe("Reach your left arm up and over your head as you lean.");
  });
});
