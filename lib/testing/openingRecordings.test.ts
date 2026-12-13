import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { replayOpening } from "./openingReplay";
import { loadRecording } from "./loadRecording";

// The opening (lib/conductor/goals/setup.ts) replayed over real recordings' frames. Recordings are never committed
// (lib/testing/recordings/README.md); pull them first, or these are skipped.
const A635_0B = "lib/testing/recordings/A-635414C9-0b-shoulder_flexion_right.json.gz";

describe("the opening over real recordings", () => {
  it.skipIf(!existsSync(A635_0B))("v0.97.0, run A-635414C9 (seated far back, the sun behind): placed as soon as measurable, no figure, no 'sit down'", () => {
    const r = replayOpening(loadRecording(A635_0B));
    const said = r.lines.map((l) => l.text);
    expect(said.some((s) => /sit down|outline/i.test(s))).toBe(false);
    expect(r.goal.choice).toBe("seated");
    expect(r.goal.done()).toBe(true);
    // Seated in the chair, in view and still, from about 28 s: placed within 3 s of that.
    const placed = r.logs.find((l) => l.text.startsWith("placed:"))!;
    expect(placed.t).toBeLessThan(31000);
    expect(r.logs.some((l) => l.text.startsWith("said they can stand"))).toBe(true);
  });
});
