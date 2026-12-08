import { describe, expect, it } from "vitest";
import { checkFrom, checkLines, cleanChecks } from "./calibrationRecord";
import type { ReachResult } from "./reachCheck";
import { poseAgrees } from "@/lib/vision/look";

const r: ReachResult = {
  peak: 118, peak3d: null, reached: true, skipped: null, small: false, rest: 22, offsets: [], bias: null,
  forwardRef: 45, straightRef: 160, refs: { right: { plane: 45, elbow: 160 } },
  attempts: [{ n: 1, outcome: "sideways", peak: 120, ms: 9000 }, { n: 2, outcome: "ok", peak: 118, ms: 16000 }],
  restStep: { arm: 22, other: 18, still: true, ms: 3400 }, lowered: "fully", refsRejected: null,
};
const meta = { at: "2026-12-08T10:00:00.000Z", station: "front", side: "right" as const, kind: "forward" as const, again: false, target: 110 };

describe("the calibration record (v0.71.0)", () => {
  it("says what was learned, the rest step, every lift and what each was judged", () => {
    const c = checkFrom(r, meta);
    expect(c.outcome).toBe("learned");
    const lines = checkLines(c);
    expect(lines[0]).toBe("Right arm forward: learned, comfortable range 118° (target 110°)");
    expect(lines[1]).toMatch(/Rest step: arm at 22°, other arm at 18°, still, 3.4 s/);
    expect(lines[2]).toBe("Lifts: 1. lifted out to the side instead of forward (peak 120°); 2. accepted (peak 118°)");
    expect(lines.join("\n")).toMatch(/Lowered: back to rest/);
  });

  it("two broken rules: not learned, and why", () => {
    const c = checkFrom({ ...r, skipped: "wrong_arm", peak: null, refs: {}, attempts: [{ n: 1, outcome: "wrong_arm", peak: null, ms: 1 }, { n: 2, outcome: "wrong_arm", peak: null, ms: 2 }] }, meta);
    expect(c.outcome).toBe("standard");
    expect(checkLines(c)[0]).toMatch(/not learned \(lifted the wrong arm twice\), the usual settings are used/);
  });

  it("the AI's view agrees or not with what was asked", () => {
    const pose = { arm_up: "right", direction: "out_to_side", elbow: "straight", posture: "seated", notes: "" } as const;
    expect(poseAgrees(pose, "right", "forward")).toBe(false);
    expect(poseAgrees({ ...pose, direction: "forward" }, "right", "forward")).toBe(true);
    expect(poseAgrees({ ...pose, arm_up: "unclear", direction: "unclear", elbow: "unclear" }, "right", "forward")).toBeNull();
  });

  it("cleans what the browser sends", () => {
    const c = { ...checkFrom(r, meta), look: { at: meta.at, pose: { arm_up: "right", direction: "bogus", elbow: "straight", posture: "seated", notes: "ok" }, agrees: true } };
    const out = cleanChecks([c, { side: "nope" }, null])!;
    expect(out).toHaveLength(1);
    expect(out[0].look!.pose.direction).toBe("unclear");
    expect(out[0].attempts.map((a) => a.outcome)).toEqual(["sideways", "ok"]);
    expect(cleanChecks([])).toBeUndefined();
  });
});
