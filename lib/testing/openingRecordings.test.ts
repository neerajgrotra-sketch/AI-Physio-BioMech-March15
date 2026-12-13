import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SETUP_LINES } from "@/lib/conductor/goals/setup";
import { loadRecording, replayOpening } from "./openingReplay";

// The opening (lib/conductor/goals/setup.ts) replayed over real recordings' frames. Recordings are never committed
// (lib/testing/recordings/README.md); pull them first, or these are skipped.
const A635_0B = "lib/testing/recordings/A-635414C9-0b-shoulder_flexion_right.json.gz";

describe("the opening over real recordings", () => {
  it.skipIf(!existsSync(A635_0B))("v0.96.1, run A-635414C9 (seated far back, the sun behind): seated, no 'sit down', no long silence", () => {
    const r = replayOpening(loadRecording(A635_0B));
    const said = r.lines.map((l) => l.text);
    expect(said.some((s) => /sit down/i.test(s))).toBe(false);
    expect(said.filter((s) => s.includes(SETUP_LINES.offerSoft)).length).toBe(1);
    expect(r.goal.choice).toBe("seated");
    expect(r.goal.done()).toBe(true);
    // Never more than 20 s without a word while the opening runs.
    const ts = r.lines.map((l) => l.t);
    for (let i = 1; i < ts.length; i++) expect(ts[i] - ts[i - 1]).toBeLessThan(20000);
  });
});
