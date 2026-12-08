import { describe, expect, it } from "vitest";
import { armLine, changeLine, cleanLearned, restLine } from "@/lib/session/learned";
import type { ReachResult } from "@/lib/session/reachCheck";

const base: ReachResult = {
  peak: 128.4, peak3d: null, reached: true, skipped: null, small: false, rest: 22.2, offsets: [], bias: null,
  forwardRef: null, straightRef: null, refs: { left: { plane: 40, elbow: 160 } },
  attempts: [], restStep: null, lowered: null, refsRejected: null,
};

describe("What Leena learned (v0.55.0)", () => {
  it("each arm check in a line, saying what was seen", () => {
    expect(armLine("left", "side", base, 100)).toBe("Left arm out to the side: comfortable range 128° (target 100° reached), resting at 22°; form references taken.");
    expect(armLine("right", "forward", { ...base, peak: 58, small: true, refs: {} }, 110, true))
      .toBe("Right arm forward (re-check): comfortable range 58° (target 110°), resting at 22°; only small lifts, taken as today's range; no form references (the usual settings are used).");
    expect(armLine("left", "side", { ...base, skipped: "no_lift", peak: null, refs: {} }, 100)).toMatch(/^Left arm out to the side: no lift seen; the usual form settings are used/);
  });
  it("resting positions and changes", () => {
    expect(restLine("Right Arm Raise", 24.6)).toBe("Right Arm Raise: resting position 25°.");
    expect(restLine("Right Arm Raise", 31, "you sat down")).toBe("Right Arm Raise: resting position 31° (taken again: you sat down).");
    expect(changeLine({ kind: "recheck", why: "back_changed", diffs: ["posture"], detail: "back after 20 s away; changed: posture", line: "x" }))
      .toBe("Noticed back after 20 s away; changed: posture: re-checked.");
  });
  it("saved entries are cleaned", () => {
    expect(cleanLearned(null)).toBeNull();
    expect(cleanLearned([{ kind: "nope", text: "x" }, { kind: "arm", text: "  " }])).toBeNull();
    const c = cleanLearned([{ kind: "rest", text: "a".repeat(400), station: "front", at: "2026-12-06T10:00:00Z" }]);
    expect(c![0].text).toHaveLength(200);
    expect(cleanLearned(Array.from({ length: 80 }, (_, i) => ({ kind: "change", text: `t${i}` })))!).toHaveLength(60);
  });
});
