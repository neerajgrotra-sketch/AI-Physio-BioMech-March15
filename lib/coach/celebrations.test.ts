import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { CELEBRATIONS, achievementOf, pickCelebration, type Celebration } from "./celebrations";

describe("celebration sounds (v0.164.0)", () => {
  it("every listed file is in public/sounds/celebrate, a real audio file", () => {
    for (const c of CELEBRATIONS) {
      const p = join(__dirname, "..", "..", "public", "sounds", "celebrate", c.file);
      expect(existsSync(p), c.file).toBe(true);
      expect(readFileSync(p).length).toBeGreaterThan(10_000);
    }
  });

  it("the last exercise beats a perfect set, which beats a finished set", () => {
    expect(achievementOf({ lastExercise: true, misses: 3 })).toBe("final");
    expect(achievementOf({ lastExercise: false, misses: 0 })).toBe("perfect");
    expect(achievementOf({ lastExercise: false, misses: 2 })).toBe("set");
  });

  it("finished sets rotate through their sounds, never the same twice running", () => {
    let last: string | null = null;
    const played: string[] = [];
    for (let n = 0; n < 12; n++) {
      const c: Celebration = pickCelebration("set", n, last)!;
      expect(c.for).toBe("set");
      expect(c.file).not.toBe(last);
      played.push(c.file); last = c.file;
    }
    expect(new Set(played).size).toBe(CELEBRATIONS.filter((c) => c.for === "set").length);
  });

  it("each achievement gets its own sound, and borrows the next one down when it has none", () => {
    expect(pickCelebration("perfect", 0, null)!.for).toBe("perfect");
    expect(pickCelebration("final", 0, null)!.for).toBe("final");
    const onlySets: Celebration[] = [{ file: "a.wav", for: "set", label: "a" }, { file: "b.wav", for: "set", label: "b" }];
    expect(pickCelebration("final", 0, null, onlySets)!.for).toBe("set");
    expect(pickCelebration("perfect", 0, "a.wav", onlySets)!.file).toBe("b.wav");
    expect(pickCelebration("set", 0, null, [])).toBeNull();
  });
});
