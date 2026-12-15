import { describe, expect, it } from "vitest";
import { CHECK_ABOVE_DEG, DOWN_DEG, STEEP_DEG, SEEN_CLEAR, bilateralKneeDeg, bothKnees, hiddenLeg, legDropDeg, legSeen, seatedKneeDeg } from "@/lib/biomechanics/legReach";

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
    expect(bothKnees({ kneeAngleLeft: 160, kneeAngleRight: 176, legDropLeft: 78, legDropRight: 20 })).toEqual({ left: DOWN_DEG, right: 176, hidden: null });
    expect(bothKnees({ kneeAngleLeft: 170, kneeAngleRight: 176, legDropLeft: 25, legDropRight: 20 })).toEqual({ left: 170, right: 176, hidden: null });
  });
});

describe("the hidden far leg (v0.112.0, run A-AF4BADA2: both legs straight, the far one guessed bent)", () => {
  const f = (l: number | null, r: number | null, sl: number | null, sr: number | null) =>
    ({ kneeAngleLeft: l, kneeAngleRight: r, legDropLeft: 15, legDropRight: 30, legSeenLeft: sl, legSeenRight: sr });
  it("a leg seen much less clearly than the other is left out, and the seen leg counts", () => {
    expect(hiddenLeg(f(168, 101, 0.92, 0.41))).toBe("right");
    expect(bilateralKneeDeg(f(168, 101, 0.92, 0.41))).toBe(168);
    expect(bilateralKneeDeg(f(168, null, 0.92, 0.3))).toBe(168);
  });
  it("a far leg seen clearly still counts: one leg down fails", () => {
    expect(hiddenLeg(f(130, 60, 0.95, SEEN_CLEAR + 0.1))).toBeNull();
    expect(bilateralKneeDeg(f(130, 60, 0.95, 0.8))).toBe(60);
  });
  it("without scores (older features) both legs count as before", () => {
    expect(hiddenLeg(f(168, 101, null, null))).toBeNull();
    expect(bilateralKneeDeg(f(168, 101, null, null))).toBe(101);
    expect(bilateralKneeDeg(f(168, null, null, null))).toBeNull();
  });
  it("legSeen is the lower of the knee's and ankle's scores", () => {
    expect(legSeen({ score: 0.9 }, { score: 0.4 })).toBe(0.4);
    expect(legSeen(undefined, { score: 0.4 })).toBeNull();
  });
});
