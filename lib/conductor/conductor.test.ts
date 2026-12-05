import { describe, expect, it } from "vitest";
import { Conductor } from "./conductor";
import type { Goal } from "./goal";
import type { CoachMove } from "./move";
import { EMPTY_SAMPLE, type SessionState } from "./state";

const state = (t: number, metric: number | null = 20, held = false): SessionState =>
  ({ t, voice: { busy: false }, arm: { metric, sample: EMPTY_SAMPLE }, held });

class FakeGoal implements Goal {
  steps = 0;
  constructor(readonly id: string, readonly priority: number, private lastFor = 3, private move: CoachMove = { caption: id }) {}
  step(): CoachMove { this.steps++; return this.move; }
  done() { return this.steps >= this.lastFor; }
}

describe("conductor", () => {
  it("puts the highest-priority open goal in charge, and closes it once reached", () => {
    const log: string[] = [];
    const c = new Conductor((w) => log.push(w));
    const low = new FakeGoal("low", 10), high = new FakeGoal("high", 50, 2);
    c.open(low); c.open(high);
    expect(c.tick(state(0))?.caption).toBe("high");
    expect(c.tick(state(33))?.caption).toBe("high");
    expect(c.current).toBe("low");
    expect(c.tick(state(66))?.caption).toBe("low");
    expect(low.steps).toBe(1);
    expect(log).toContain("goal high reached");
    expect(log).toContain("low in charge");
  });

  it("checks a line against the latest state as it starts, and logs a dropped one", () => {
    const log: string[] = [];
    const c = new Conductor((w) => log.push(w));
    const line = { text: "And slowly down.", source: "reach" as const, kind: "down", validWhile: (s: SessionState) => (s.arm.metric ?? 0) >= 60 };
    c.open(new FakeGoal("g", 1, 99, { say: line }));
    c.tick(state(0, 120));
    const wanted = c.stillValid(line);
    expect(wanted()).toBe(true);
    c.tick(state(500, 30)); // the arm came down while the line waited
    expect(wanted()).toBe(false);
    expect(log.some((l) => l.includes("no longer fits") && l.includes("down"))).toBe(true);
  });

  it("does nothing with no goals, and clear closes them all", () => {
    const c = new Conductor();
    expect(c.tick(state(0))).toBeNull();
    c.open(new FakeGoal("a", 1));
    c.clear();
    expect(c.current).toBeNull();
    expect(c.tick(state(10))).toBeNull();
  });
});
