import { describe, expect, it } from "vitest";
import { NOT_READY, isReady } from "./notReady";

describe("exercises not ready (v0.167.2)", () => {
  it("Both Arms Bicep Curl is kept out until both arms can be seen; others are in", () => {
    expect(isReady("elbow_flexion_bilateral")).toBe(false);
    expect(NOT_READY.elbow_flexion_bilateral).toMatch(/far arm/);
    expect(isReady("elbow_flexion_right")).toBe(true);
    expect(isReady(null)).toBe(true);
  });
});

describe("engine step 1: the owner's must-haves", () => {
  it("v0.171.0: demonstrates, wrong side, graded and the head shake are in force; only the exercise listed by hand is held back", async () => {
    const { MUST_HAVES, isReady } = await import("./notReady");
    const { allExercises } = await import("@/lib/exercises/behaviours");
    expect(MUST_HAVES).toEqual(["demo", "wrongSide", "graded", "gesture"]);
    expect(allExercises().filter((e) => !isReady(e.slug)).map((e) => e.slug)).toEqual(["elbow_flexion_bilateral"]);
  });
  it("a must-have holds back every exercise where it doesn't work, saying why", async () => {
    const { isReady, whyNotReady } = await import("./notReady");
    const { allExercises } = await import("@/lib/exercises/behaviours");
    // v0.171.0: everything offered is graded now, so "bothTogether" is the example.
    const held = allExercises().filter((e) => !isReady(e.slug, ["bothTogether"])).map((e) => e.slug);
    expect(held).toEqual(expect.arrayContaining(["sit_to_stand"]));
    expect(held).not.toContain("shoulder_flexion_right");
    const { NOT_READY } = await import("./notReady");
    expect(allExercises().filter((e) => !(e.slug in NOT_READY) && !isReady(e.slug, ["wrongSide"])).map((e) => e.slug)).toEqual([]);
    expect(whyNotReady("sit_to_stand", ["bothTogether"])).toMatch(/^Both sides together: /);
    expect(isReady("shoulder_abduction_bilateral", ["wrongSide"])).toBe(true);   // n/a: both arms move
  });
  it("v0.170.0: the must-haves in force hold back nothing beyond the exercises held back by hand", async () => {
    const { isReady, NOT_READY } = await import("./notReady");
    const { allExercises } = await import("@/lib/exercises/behaviours");
    expect(allExercises().filter((e) => !(e.slug in NOT_READY) && !isReady(e.slug)).map((e) => e.slug)).toEqual([]);
  });
});
