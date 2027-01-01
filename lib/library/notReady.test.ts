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
  it("with none chosen, only the exercises listed by hand are held back", async () => {
    const { MUST_HAVES, isReady } = await import("./notReady");
    const { allExercises } = await import("@/lib/exercises/behaviours");
    expect(MUST_HAVES).toEqual([]);
    expect(allExercises().filter((e) => !isReady(e.slug)).map((e) => e.slug)).toEqual(["elbow_flexion_bilateral"]);
  });
  it("a must-have holds back every exercise where it doesn't work, saying why", async () => {
    const { isReady, whyNotReady } = await import("./notReady");
    const { allExercises } = await import("@/lib/exercises/behaviours");
    const held = allExercises().filter((e) => !isReady(e.slug, ["wrongSide"])).map((e) => e.slug);
    expect(held).toEqual(expect.arrayContaining(["hip_flexion_right", "hip_flexion_left"]));
    expect(held).not.toContain("shoulder_flexion_right");
    expect(held).not.toContain("knee_extension_left");   // v0.168.0: the far leg is caught now
    expect(whyNotReady("hip_flexion_left", ["wrongSide"])).toBe("Wrong side caught: no check: side on the far leg is hidden");
  });
});
