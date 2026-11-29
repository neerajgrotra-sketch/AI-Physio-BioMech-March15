import { afterEach, describe, expect, it } from "vitest";
import { planeLimitFor, setForwardRef, MAX_PLANE_DEG_FLEXION, FORWARD_SHIFT_MAX, abductionInFront, setSideRef } from "@/lib/interpreter/movementInterpreter";
import { bentBelow, setStraightRef, STRAIGHT_ELBOW_DEG, BENT_FLOOR } from "@/lib/biomechanics/world3d";

afterEach(() => { for (const s of ["right", "left"] as const) { setForwardRef(s, null); setSideRef(s, null); setStraightRef(s, null); } });

describe("each arm's form references from the range check (v0.16.2)", () => {
  it("no range check: the plain limits", () => {
    expect(planeLimitFor("right")).toBe(MAX_PLANE_DEG_FLEXION);
    expect(bentBelow("left")).toBe(STRAIGHT_ELBOW_DEG);
  });
  it("forward reading high today: the sideways limit moves up, never by more than the cap", () => {
    setForwardRef("right", 61);
    expect(planeLimitFor("right")).toBe(MAX_PLANE_DEG_FLEXION + 21);
    setForwardRef("right", 120);
    expect(planeLimitFor("right")).toBe(MAX_PLANE_DEG_FLEXION + FORWARD_SHIFT_MAX);
    setForwardRef("left", 28); // reads more forward than usual: no tighter than the allowance
    expect(planeLimitFor("left")).toBe(MAX_PLANE_DEG_FLEXION);
  });
  it("straight arm reading low today: bent is judged under it, but a hanging forearm still fails", () => {
    setStraightRef("left", 143.6);
    expect(bentBelow("left")).toBeCloseTo(118.6, 1);
    setStraightRef("left", 120);
    expect(bentBelow("left")).toBe(BENT_FLOOR);
    setStraightRef("right", 170);
    expect(bentBelow("right")).toBe(STRAIGHT_ELBOW_DEG);
  });

  it("abduction (v0.17.0): drifting in front, judged against the arm's own sideways reading", () => {
    expect(abductionInFront("right", 30)).toBe(true);   // no range check: under 45
    expect(abductionInFront("right", 80)).toBe(false);
    setSideRef("left", 70);                              // sideways reads 70 today
    expect(abductionInFront("left", 35)).toBe(false);    // within 40 of it
    expect(abductionInFront("left", 25)).toBe(true);
    expect(abductionInFront("left", null)).toBe(null);
  });
});
