import { describe, expect, it } from "vitest";
import { MIN_MS, holdFor } from "@/lib/session/loadingHold";

describe("loading screen hold", () => {
  it("a fast load still shows the screen for the minimum; a slow one doesn't wait any longer", () => {
    expect(holdFor(300)).toBe(MIN_MS - 300);
    expect(holdFor(0)).toBe(MIN_MS);
    expect(holdFor(5000)).toBe(0);
    expect(holdFor(-10)).toBe(MIN_MS);
  });
});
