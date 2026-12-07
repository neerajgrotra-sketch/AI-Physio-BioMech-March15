import { describe, expect, it } from "vitest";
import { showPoint } from "@/lib/pose/skeletonShow";

describe("showPoint: the skeleton draws only what is seen (v0.62.1)", () => {
  it("drops guessed points and points beyond the picture", () => {
    expect(showPoint({ x: 0.5, y: 0.5, score: 0.95 })).toBe(true);
    expect(showPoint({ x: 0.5, y: 0.5, visibility: 0.9 })).toBe(true);
    expect(showPoint({ x: 0.5, y: 0.5 })).toBe(true);
    expect(showPoint({ x: 0.5, y: 0.9, score: 0.36 })).toBe(false); // a flickering knee
    expect(showPoint({ x: 0.5, y: 1.16, score: 0.6 })).toBe(false); // a hip guessed below the picture
    expect(showPoint({ x: 0.5, y: 1.01, score: 0.9 })).toBe(true);
    expect(showPoint(null)).toBe(false);
  });
});
