import { describe, expect, it } from "vitest";
import { guidePhase } from "@/lib/session/guidePhase";

describe("guidePhase (v0.55.1, run A-80B599BE: no sit-to-stand demonstration)", () => {
  it("seated, not yet rising, is 'ready' for the guide in sit to stand", () => {
    expect(guidePhase("sit_to_stand", "lifting", 91, 100)).toBe("ready");
    expect(guidePhase("sit_to_stand", "lifting", null, 100)).toBe("ready");
  });
  it("rising, holding, lowering, and every other exercise are unchanged", () => {
    expect(guidePhase("sit_to_stand", "lifting", 130, 100)).toBe("lifting");
    expect(guidePhase("sit_to_stand", "holding", 175, 100)).toBe("holding");
    expect(guidePhase("sit_to_stand", "lowering", 120, 100)).toBe("lowering");
    expect(guidePhase("knee_extension_right", "lifting", 95, 105)).toBe("lifting");
  });
});
