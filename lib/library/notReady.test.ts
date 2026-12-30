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
