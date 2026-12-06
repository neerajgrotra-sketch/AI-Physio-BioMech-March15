import { describe, expect, it } from "vitest";
import { cappedTarget, ceilingFor, ceilingReading, cleanPrecautions, movementOfSlug, overCeiling, precautionLine } from "./precautions";

const P = cleanPrecautions([
  { movement: "shoulder_flexion", side: "right", maxDeg: 120, note: "  6 weeks   post repair " },
  { movement: "shoulder_flexion", side: "both", maxDeg: 140, until: "2026-12-01" },
  { movement: "shoulder_abduction", side: "both", maxDeg: "90" },
  { movement: "knee", side: "right", maxDeg: 10 },
  { movement: "side_bend", side: "left", maxDeg: 5 },
]);

describe("precautions", () => {
  it("cleans: unknown movements dropped, degrees clamped, notes tidied", () => {
    expect(P).toHaveLength(4);
    expect(P[0].note).toBe("6 weeks post repair");
    expect(P[2].maxDeg).toBe(90);
    expect(P[3].maxDeg).toBe(20); // at least MIN_CEILING
    expect(cleanPrecautions("nope")).toEqual([]);
  });
  it("knows the movement and side of an exercise", () => {
    expect(movementOfSlug("shoulder_flexion_right")).toEqual({ movement: "shoulder_flexion", side: "right" });
    expect(movementOfSlug("shoulder_abduction_bilateral")).toEqual({ movement: "shoulder_abduction", side: "both" });
    expect(movementOfSlug("standing_side_bend_alternating")).toEqual({ movement: "side_bend", side: "both" });
    expect(movementOfSlug("standing_side_bend_left")).toEqual({ movement: "side_bend", side: "left" });
    expect(movementOfSlug("knee_extension_right")).toBeNull();
  });
  it("takes the lowest ceiling in force for the exercise's side", () => {
    expect(ceilingFor(P, "shoulder_flexion_right", "2026-11-20")?.maxDeg).toBe(120);
    expect(ceilingFor(P, "shoulder_flexion_left", "2026-11-20")?.maxDeg).toBe(140);
    expect(ceilingFor(P, "shoulder_flexion_left", "2026-12-05")).toBeNull(); // ended
    expect(ceilingFor(P, "shoulder_flexion_bilateral", "2026-12-05")?.maxDeg).toBe(120); // a one-side precaution guards both-arms raises
    expect(ceilingFor(P, "shoulder_abduction_left", "2026-12-05")?.maxDeg).toBe(90);
    expect(ceilingFor(P, "standing_side_bend_right", "2026-12-05")).toBeNull();
  });
  it("reads the guarded side, the higher arm in both-arms exercises", () => {
    const f = { rightArmElevationDeg: 100, leftArmElevationDeg: 130 };
    expect(ceilingReading(f, "shoulder_flexion_right")).toBe(100);
    expect(ceilingReading(f, "shoulder_flexion_bilateral")).toBe(130);
    expect(overCeiling(f, "shoulder_flexion_bilateral", 120)).toBe(true);
    expect(overCeiling(f, "shoulder_flexion_right", 120)).toBe(false);
    expect(overCeiling({ rightArmElevationDeg: 122 }, "shoulder_flexion_right", 120)).toBe(false); // on the line
    expect(overCeiling({ rightArmElevationDeg: null }, "shoulder_flexion_right", 120)).toBe(false);
    expect(overCeiling(f, "shoulder_flexion_right", null)).toBe(false);
  });
  it("caps the target at the ceiling, when that leaves room above the start", () => {
    expect(cappedTarget(150, 30, 120)).toBe(120);
    expect(cappedTarget(100, 30, 120)).toBe(100);
    expect(cappedTarget(150, 30, 35)).toBe(150);
    expect(cappedTarget(null, 30, 120)).toBeNull();
  });
  it("says it in a line for the physio", () => {
    expect(precautionLine(P[0])).toBe("Shoulder, arm forward (right): no higher than 120°, 6 weeks post repair");
  });
});
