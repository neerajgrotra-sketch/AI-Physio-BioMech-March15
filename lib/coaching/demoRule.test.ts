import { describe, expect, it } from "vitest";
import { DEMO_AWAY_DAYS, demoDue } from "./demoRule";

// docs/SESSION_SPEC.md: the demonstration for new exercises only (the first time, or after a few weeks away).
const now = new Date("2026-12-22T10:00:00Z");
const ago = (days: number) => new Date(now.getTime() - days * 86400000).toISOString();

describe("the demonstration rule (v0.145.0)", () => {
  it("the first time: shown", () => {
    expect(demoDue(undefined, now).show).toBe(true);
    expect(demoDue({ times: 0, lastAt: null }, now)).toEqual({ show: true, why: "new to this patient" });
  });
  it("done recently: not shown, and the reason says when", () => {
    expect(demoDue({ times: 3, lastAt: ago(2) }, now)).toEqual({ show: false, why: "done 3 times before, last 2 days ago" });
    expect(demoDue({ times: 1, lastAt: ago(0) }, now).why).toBe("done 1 time before, last today");
  });
  it("a few weeks away: shown again", () => {
    expect(demoDue({ times: 5, lastAt: ago(DEMO_AWAY_DAYS) }, now)).toEqual({ show: true, why: `last done ${DEMO_AWAY_DAYS} days ago` });
    expect(demoDue({ times: 5, lastAt: ago(DEMO_AWAY_DAYS - 1) }, now).show).toBe(false);
    expect(demoDue({ times: 5, lastAt: ago(10) }, now, 7).show).toBe(true);
  });
  it("a bad date: shown", () => {
    expect(demoDue({ times: 2, lastAt: "never" }, now).show).toBe(true);
  });
});
