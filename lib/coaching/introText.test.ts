import { describe, it, expect } from "vitest";
import { dropGreeting, introLine } from "./introText";

describe("intro text", () => {
  it("drops a greeting at the start", () => {
    expect(dropGreeting("Welcome back! Let's keep it light.")).toBe("Let's keep it light.");
    expect(dropGreeting("Hi Leena, right arm forward.")).toBe("Right arm forward.");
    expect(dropGreeting("Good evening! Welcome back. Lift slowly.")).toBe("Lift slowly.");
    expect(dropGreeting("Right arm forward.")).toBe("Right arm forward.");
    expect(dropGreeting("Welcome back!")).toBe("");
  });
  it("run A-84145236: welcome back said once at most, never twice", () => {
    const said = introLine("Welcome back! Right arm forward, just above your shoulder, hold 2 seconds. Six easy lifts, nice and light.",
      "Welcome back! Let's keep it light: easy, steady lifts straight in front of you.");
    expect(said).not.toMatch(/welcome back/i);
    expect(said).toBe("Right arm forward, just above your shoulder, hold 2 seconds. Six easy lifts, nice and light. Let's keep it light: easy, steady lifts straight in front of you.");
  });
  it("leaves out a line the intro already says", () => {
    expect(introLine("Lift slowly. Keep it light.", "Keep it light.")).toBe("Lift slowly. Keep it light.");
  });
});
