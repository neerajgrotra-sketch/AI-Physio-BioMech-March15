import { describe, it, expect } from "vitest";
import { countdownLine } from "./countdown";
import { waitFor, FETCH_TIMEOUT_MS, MAX_WAIT_MS } from "./naturalEngine";

describe("v0.23.3 voice fixes", () => {
  it("the countdown is one line", () => {
    expect(countdownLine(3, true)).toBe("Hold… 3… 2… 1.");
    expect(countdownLine(2, false)).toBe("2… 1.");
  });
  it("long lines wait longer for the natural voice", () => {
    expect(waitFor("Hold… 3… 2… 1.")).toBe(FETCH_TIMEOUT_MS);
    expect(waitFor("x".repeat(280))).toBeGreaterThan(8000);
    expect(waitFor("x".repeat(2000))).toBe(MAX_WAIT_MS);
  });
});
