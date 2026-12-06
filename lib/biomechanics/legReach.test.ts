import { describe, expect, it } from "vitest";
import { CHECK_ABOVE_DEG, DOWN_DEG, STEEP_DEG, bothKnees, legDropDeg, seatedKneeDeg } from "@/lib/biomechanics/legReach";

// Points from run A-80B599BE's Both Legs Straight (x in true proportions, y in picture heights).
describe("legDropDeg and seatedKneeDeg (v0.55.1, run A-80B599BE: a knee read straight with the leg down)", () => {
  it("a leg straightened from a chair points forward; the falsely 'straight' far leg points down", () => {
    expect(legDropDeg({ x: 0.93, y: 0.62 }, { x: 0.53, y: 0.78 })!).toBeLessThan(30);          // straight, seated
    expect(legDropDeg({ x: 1.01, y: 0.62 }, { x: 0.97, y: 0.85 })!).toBeGreaterThan(STEEP_DEG); // reads ~165°
    expect(legDropDeg(null, null)).toBeNull();
  });
  it("a straight reading pointing down is read as down; everything else passes through", () => {
    expect(seatedKneeDeg(165, 80, 20)).toBe(DOWN_DEG);
    expect(seatedKneeDeg(165, 20, 20)).toBe(165);
    expect(seatedKneeDeg(165, null, 20)).toBe(165);                       // can't tell: unchanged
    expect(seatedKneeDeg(CHECK_ABOVE_DEG - 1, 85, 20)).toBe(CHECK_ABOVE_DEG - 1); // bent: unchanged
    // a limited patient's 130-140° knee on a sloping thigh (20°) slopes ~50°: still believed
    expect(seatedKneeDeg(135, 55, 20)).toBe(135);
    expect(seatedKneeDeg(null, 10, 20)).toBeNull();
    // both legs pointing down is standing (the seated guard's job): unchanged
    expect(seatedKneeDeg(175, 85, 85)).toBe(175);
  });
  it("both knees, each checked against the other (run A-80B599BE rep 7: right straight, left down)", () => {
    expect(bothKnees({ kneeAngleLeft: 160, kneeAngleRight: 176, legDropLeft: 78, legDropRight: 20 })).toEqual({ left: DOWN_DEG, right: 176 });
    expect(bothKnees({ kneeAngleLeft: 170, kneeAngleRight: 176, legDropLeft: 25, legDropRight: 20 })).toEqual({ left: 170, right: 176 });
  });
});
