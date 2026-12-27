import { describe, expect, it } from "vitest";
import { NoCountWatch, HARD_OPEN_MS } from "./noCountWatch";

/** Frames every 100 ms; `misses` at the given seconds, `reps` at others; reps open unless in `held` ([from, to] s). */
function run(w: NoCountWatch, o: { until: number; misses?: number[]; reps?: number[]; held?: [number, number][] }) {
  const ev: { t: number; kind: string }[] = [];
  const at = (list: number[] | undefined, t: number) => !!list?.some((s) => Math.round(s * 10) === Math.round(t * 10));
  for (let t = 0; t <= o.until; t = Math.round((t + 0.1) * 10) / 10) {
    const active = !o.held?.some(([a, b]) => t >= a && t < b);
    for (const e of w.update({ t: t * 1000, active, completed: at(o.reps, t), failed: at(o.misses, t), metric: 130, target: 150 })) ev.push({ t, kind: e.kind });
  }
  return ev;
}

describe("NoCountWatch: tries that keep not counting", () => {
  it("one tip at the fifth miss, then a skip once there are eight and 75 s open", () => {
    const misses = [5, 12, 20, 28, 36, 44, 52, 60, 70, 80];
    expect(run(new NoCountWatch(), { until: 90, misses })).toEqual([{ t: 36, kind: "tip" }, { t: 80, kind: "skip" }]);
  });
  it("a counted rep starts the count again: a set that gets there slowly is never skipped", () => {
    const misses = [5, 10, 15, 20, 25, 30, 40, 50, 60, 70, 80, 90, 100];
    const reps = [32, 62, 92];
    const ev = run(new NoCountWatch(), { until: 120, misses, reps });
    expect(ev.filter((e) => e.kind === "skip")).toEqual([]);
  });
  it("held time doesn't count: a breather or repositioning isn't time trying", () => {
    const misses = [2, 4, 6, 8, 10, 12, 14, 16];
    const ev = run(new NoCountWatch(), { until: 100, misses, held: [[17, 95]] });
    expect(ev.some((e) => e.kind === "skip")).toBe(false);
  });
  it("a burst of quick misses skips at fifteen, but not before 40 s open", () => {
    const misses = Array.from({ length: 20 }, (_, k) => 1 + k * 2.5);
    const ev = run(new NoCountWatch(), { until: 60, misses });
    const skip = ev.find((e) => e.kind === "skip")!;
    expect(skip.t).toBeGreaterThanOrEqual(HARD_OPEN_MS / 1000);
    expect(skip.t).toBeLessThan(60);
  });
  it("skips once, and nothing after", () => {
    const misses = Array.from({ length: 30 }, (_, k) => 3 + k * 4);
    expect(run(new NoCountWatch(), { until: 130, misses }).filter((e) => e.kind === "skip")).toHaveLength(1);
  });
});
