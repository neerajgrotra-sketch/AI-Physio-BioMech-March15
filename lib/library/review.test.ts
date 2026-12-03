import { describe, expect, it } from "vitest";
import { findAttempts, stageAfterReview, startingMark, verdicts, verdictText } from "@/lib/library/review";

// 10 frames a second: rest at 20°, three lifts.
function series(segments: Array<[number, number]>): { t: number[]; m: Array<number | null> } {
  const t: number[] = []; const m: Array<number | null> = [];
  let now = 0; let v = 20;
  for (const [to, frames] of segments) {
    for (let i = 1; i <= frames; i++) { t.push(now); m.push(v + ((to - v) * i) / frames); now += 100; }
    v = to;
  }
  return { t, m };
}

describe("findAttempts", () => {
  const { t, m } = series([[20, 5], [100, 10], [100, 10], [20, 10], [20, 5], [60, 8], [20, 8], [20, 5], [35, 2], [20, 2], [90, 10]]);
  it("finds each lift past the start line and back below the finish line, ignoring blips", () => {
    const found = findAttempts(t, m, 30, 25);
    expect(found).toHaveLength(3);
    expect(found[0].peak).toBe(100);
    expect(found[1].peak).toBeCloseTo(60);
    expect(found[2].toMs).toBe(t[t.length - 1]); // still up when the recording ends
  });
  it("splits two lifts when the arm comes half way down and rises again without passing the finish line", () => {
    const two = series([[20, 5], [100, 10], [60, 6], [100, 6], [20, 10]]);
    const found = findAttempts(two.t, two.m, 30, 25);
    expect(found).toHaveLength(2);
    expect(found[0].toMs).toBe(found[1].fromMs);
    // A small wobble at the top is not a new attempt.
    const wobble = series([[20, 5], [100, 10], [88, 3], [104, 3], [20, 10]]);
    expect(findAttempts(wobble.t, wobble.m, 30, 25)).toHaveLength(1);
  });
  it("skips missing readings", () => {
    const gaps = m.map((v, i) => (i % 7 === 3 ? null : v));
    expect(findAttempts(t, gaps, 30, 25)).toHaveLength(3);
  });
});

describe("verdicts", () => {
  const found = [{ fromMs: 1000, toMs: 3000, peak: 100, peakAtMs: 2000 }, { fromMs: 4000, toMs: 5000, peak: 60, peakAtMs: 4500 }];
  it("places each event on its attempt, just after counts too, and keeps the rest as extras", () => {
    const { per, extra } = verdicts(found, [
      { t: 2500, kind: "rep" }, { t: 5600, kind: "fail", reason: "failed_height" }, { t: 9000, kind: "rep" },
    ]);
    expect(per).toEqual([{ kind: "counted" }, { kind: "missed", reason: "failed_height" }]);
    expect(extra).toHaveLength(1);
    expect(verdictText(per[1])).toBe("Missed: too low");
  });
});

describe("stageAfterReview", () => {
  it("first review, second review, never back from a dataset", () => {
    expect(stageAfterReview("labelled", 0)).toBe("reviewed");
    expect(stageAfterReview("captured", 0)).toBe("reviewed");
    expect(stageAfterReview("reviewed", 1)).toBe("second_review");
    expect(stageAfterReview("second_review", 0)).toBe("second_review");
    expect(stageAfterReview("in_dataset", 1)).toBe("in_dataset");
  });
});

describe("startingMark", () => {
  it("starts from the physio's own marks, else the script's", () => {
    expect(startingMark(undefined, { reached: false, held: false, faults: ["bent_elbow"] }))
      .toEqual({ reached: false, held: false, faults: ["bent_elbow"], grade: null, comment: "" });
    expect(startingMark({ reached: true, held: true, faults: [], grade: "partial", comment: "ok" }, { reached: false, held: false, faults: [] }))
      .toMatchObject({ reached: true, grade: "partial", comment: "ok" });
    expect(startingMark({ reached: true, held: true, faults: [], grade: "nonsense", comment: null }, undefined).grade).toBeNull();
  });
});
