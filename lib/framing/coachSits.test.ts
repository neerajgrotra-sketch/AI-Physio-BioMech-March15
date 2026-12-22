import { describe, it, expect } from "vitest";
import { coachSits } from "./useFramingIntelligence";

describe("v0.148.0: Leena's figure sits only on a posture known", () => {
  it("the run on 2026-12-22: nothing below the hips seen, the set-up assumed seated: she stands", () => {
    expect(coachSits(null, "either", null, null)).toBe(false);
  });
  it("what is seen comes first, then what the exercise needs, then their answer, then what the set-up saw", () => {
    expect(coachSits("standing", "seated", "seated", "seated")).toBe(false);
    expect(coachSits("seated", "either", null, null)).toBe(true);
    expect(coachSits(null, "seated", null, null)).toBe(true);
    expect(coachSits(null, "standing", "seated", null)).toBe(false);
    expect(coachSits(null, "either", "seated", "standing")).toBe(true);
    expect(coachSits(null, "either", null, "seated")).toBe(true);
  });
});
