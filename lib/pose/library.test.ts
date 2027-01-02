// docs/LEENA_SKELETON.md, PR B: the moves in lib/pose/library/ were made in the move lab (scripts/remake-figures.cjs
// drives its page); each must load, play and stay inside normal range.
import { readFileSync, readdirSync } from "fs";
import { join } from "path";
import { describe, expect, it } from "vitest";
import { ANGLES, fromJSON, getAngle, lengthOf, poseAt, toJSON } from "./moves";
import { pointsOf } from "./skeleton";

const DIR = join(__dirname, "library");
const files = readdirSync(DIR).filter((f) => f.endsWith(".json"));

describe("the move library", () => {
  it("holds the exercise figures and Leena's four gestures", () => {
    expect(files.sort()).toEqual(["arm-out-to-side.json", "arm-raise-forward.json", "bicep-curl.json", "cross-knee-raise.json", "elbow-to-knee.json", "gesture-cheer.json", "gesture-point.json",
      "gesture-talk.json", "gesture-wave.json", "knee-raise.json", "mini-squat.json", "seated-knee-extension.json", "side-bend-right.json", "sit-to-stand.json"]);
  });

  for (const f of files) {
    it(`${f}: loads, plays inside normal range, starts and ends at rest, and saves back the same`, () => {
      const text = readFileSync(join(DIR, f), "utf8");
      const r = fromJSON(text);
      if (!("move" in r)) throw new Error(r.error);
      const m = r.move;
      expect(m.keys.length).toBeGreaterThanOrEqual(3);
      expect(lengthOf(m)).toBeGreaterThan(2000);
      for (let t = 0; t <= lengthOf(m); t += 100) {
        const p = poseAt(m, t, false);
        for (const a of ANGLES) {
          const v = getAngle(p, a.path);
          expect(v).toBeGreaterThanOrEqual(a.min - 1e-9); expect(v).toBeLessThanOrEqual(a.max + 1e-9);
        }
        expect(Number.isFinite(pointsOf(p).head.y)).toBe(true);
      }
      // A demonstration loops: its last key is its first.
      expect(m.keys[m.keys.length - 1].pose).toEqual(m.keys[0].pose);
      expect(toJSON(m).trim()).toBe(text.trim());
    });
  }
});
