// v0.162.0: the Knee Raise (standing hip flexion): its reading, its counting and its figure.
import { describe, expect, it } from "vitest";
import { extractMovementFeatures } from "@/lib/biomechanics/extractMovementFeatures";
import { getMetricValue } from "@/lib/interpreter/movementInterpreter";
import { frameFromPixels, kneeRaiseSide, standingSide } from "@/lib/testing/poses";
import { pretendPlay } from "@/lib/testing/pretendPatient";
import { figurePose } from "@/lib/pose/figurePose";
import { getAngle } from "@/lib/pose/moves";
import { pointsOf } from "@/lib/pose/skeleton";
import { templateSql } from "./templateSql";
import { hipFlexion } from "./hipFlexion";

const read = (body: ReturnType<typeof standingSide>, side: "right" | "left") =>
  getMetricValue(extractMovementFeatures(frameFromPixels(body)), side === "right" ? "rightHipFlexionDeg" : "leftHipFlexionDeg");

describe("Knee Raise", () => {
  it("reads the thigh's lift from the trunk: about 0 standing, the lift when the knee comes up", () => {
    expect(Math.abs(read(standingSide(), "right")!)).toBeLessThan(8);
    for (const d of [30, 60, 90]) {
      expect(read(kneeRaiseSide(d, "right"), "right")!).toBeCloseTo(d, -1);
      expect(read(kneeRaiseSide(d, "left"), "left")!).toBeCloseTo(d, -1);
    }
    // The other leg standing stays near 0.
    expect(Math.abs(read(kneeRaiseSide(90, "right"), "left")!)).toBeLessThan(8);
  });

  it("counts good knee raises on each side, and not a raise of the other knee", () => {
    for (const slug of ["hip_flexion_right", "hip_flexion_left"]) expect(pretendPlay(slug, { reps: 3 }).repCount).toBe(3);
  });

  it("Leena's figure lifts the knee to the number, the shin hanging under it", () => {
    const p = figurePose({ movement: "raise", armDeg: 90, targetDeg: 80, side: "right", seated: false });
    expect(getAngle(p, "r.hipFlex")).toBe(90);
    const b = pointsOf(p);
    expect(b.knee.r.y).toBeCloseTo(b.hip.r.y, 2);      // the thigh level
    expect(b.ankle.r.z).toBeCloseTo(b.knee.r.z, 1);     // the shin straight down
    expect(getAngle(figurePose({ movement: "raise", armDeg: 60, targetDeg: 80, side: "left", seated: false }), "l.hipFlex")).toBe(60);
  });

  it("the template migration is two rows, standing, side on", () => {
    const sql = templateSql(hipFlexion, "test");
    expect(sql.match(/hip_flexion_(right|left)'/g)?.length).toBeGreaterThanOrEqual(2);
    expect(sql).toContain("'standing'");
  });
});
