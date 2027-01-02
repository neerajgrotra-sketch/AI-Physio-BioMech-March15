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
  it("v0.170.0: demonstrates and wrong side are in force; only the exercise listed by hand is held back", async () => {
    const { MUST_HAVES, isReady } = await import("./notReady");
    const { allExercises } = await import("@/lib/exercises/behaviours");
    expect(MUST_HAVES).toEqual(["demo", "wrongSide"]);
    expect(allExercises().filter((e) => !isReady(e.slug)).map((e) => e.slug)).toEqual(["elbow_flexion_bilateral"]);
  });
  it("a must-have holds back every exercise where it doesn't work, saying why", async () => {
    const { isReady, whyNotReady } = await import("./notReady");
    const { allExercises } = await import("@/lib/exercises/behaviours");
    // v0.170.0: every one-side exercise catches the wrong side now, so "graded" is the example.
    const held = allExercises().filter((e) => !isReady(e.slug, ["graded"])).map((e) => e.slug);
    expect(held).toEqual(expect.arrayContaining(["standing_side_bend_left", "sit_to_stand"]));
    expect(held).not.toContain("shoulder_flexion_right");
    const { NOT_READY } = await import("./notReady");
    expect(allExercises().filter((e) => !(e.slug in NOT_READY) && !isReady(e.slug, ["wrongSide"])).map((e) => e.slug)).toEqual([]);
    expect(whyNotReady("sit_to_stand", ["graded"])).toMatch(/^Reps graded: /);
    expect(isReady("shoulder_abduction_bilateral", ["wrongSide"])).toBe(true);   // n/a: both arms move
  });
  it("v0.170.0: the must-haves in force hold back nothing beyond the exercises held back by hand", async () => {
    const { isReady, NOT_READY } = await import("./notReady");
    const { allExercises } = await import("@/lib/exercises/behaviours");
    expect(allExercises().filter((e) => !(e.slug in NOT_READY) && !isReady(e.slug)).map((e) => e.slug)).toEqual([]);
  });
});
