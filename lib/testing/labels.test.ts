import { describe, expect, it } from "vitest";
import { SCRIPTS, align, expectedOf, labelsFromScript, passCriteria, score, total } from "./labels";
import type { RecEvent } from "./recording";

const rep = (t: number): RecEvent => ({ t, kind: "rep" });
const fail = (t: number, reason: string): RecEvent => ({ t, kind: "fail", reason });
const PERFECT_NORMAL = [rep(1), fail(2, "failed_form"), rep(3), fail(4, "failed_straight_arm"), fail(5, "failed_height"),
  fail(6, "failed_hold"), fail(7, "failed_isolation"), rep(8)];

describe("labels record what was done; whether it counts follows for that patient", () => {
  it("a clean attempt to the patient's own target counts; short, unheld or flawed ones don't", () => {
    expect(expectedOf({ reached: true, held: true, faults: [] })).toEqual({ kind: "counted" });
    expect(expectedOf({ reached: false, held: true, faults: [] })).toEqual({ kind: "missed", faults: ["too_low"] });
    expect(expectedOf({ reached: true, held: false, faults: [] })).toEqual({ kind: "missed", faults: ["hold"] });
    expect(expectedOf({ reached: true, held: true, faults: ["trunk_lean"] })).toEqual({ kind: "missed", faults: ["trunk_lean"] });
  });

  it("two scripts: normal and limited mobility; both-arms runs skip the other-arm rep", () => {
    expect(labelsFromScript("x", "abduction", false).attempts).toHaveLength(8);
    expect(labelsFromScript("x", "abduction", true).attempts).toHaveLength(7);
    expect(labelsFromScript("x", "abduction_limited", true).attempts).toHaveLength(8); // no other-arm rep in it
    // the limited run is mostly clean reps to a lower personal target: they must count
    expect(SCRIPTS.abduction_limited.map(expectedOf).filter((e) => e.kind === "counted")).toHaveLength(4);
  });
});

describe("the scoreboard", () => {
  it("a perfect engine scores every attempt right", () => {
    const s = score(labelsFromScript("x", "abduction", false), PERFECT_NORMAL);
    expect(s).toMatchObject({ attempts: 8, found: 8, correct: 8, cleanFailed: 0, flawedPassed: 0, extras: 0 });
    expect(s.byFault.in_front).toEqual({ n: 1, caught: 1, named: 1 });
    expect(passCriteria(s).every((c) => c.ok !== false)).toBe(true);
  });

  it("a half-way lift the engine says nothing about is caught (not counted) but not found or named", () => {
    const events = PERFECT_NORMAL.filter((e) => e.t !== 5);
    const s = score(labelsFromScript("x", "abduction", false), events);
    expect(s.correct).toBe(8);
    expect(s.found).toBe(7);
    expect(s.byFault.too_low).toEqual({ n: 1, caught: 1, named: 0 });
  });

  it("an engine with a fixed, textbook target fails a limited patient's clean reps: the scoreboard shows it", () => {
    // limited run: clean reps to the personal target, but this engine calls each one too low
    const events = [fail(1, "failed_height"), rep(2) /* leaned to get there: passed */, fail(3, "failed_height"), fail(4, "failed_height"),
      fail(5, "failed_hold"), fail(6, "failed_height"), rep(7) /* shrugged: passed */, fail(8, "failed_height")];
    const s = score(labelsFromScript("x", "abduction_limited", false), events);
    expect(s.cleanFailed).toBe(4);
    expect(s.flawedPassed).toBe(2);
    const crit = passCriteria(s);
    expect(crit.find((c) => c.name.startsWith("clean attempts"))!.ok).toBe(false);
    expect(crit.find((c) => c.name.startsWith("trunk lean"))!.ok).toBe(false);
    expect(crit.find((c) => c.name.startsWith("shoulder hitch"))!.ok).toBe(null); // reported only
  });

  it("lines up around an extra event (a fidget the engine called a miss)", () => {
    const events = [rep(1), fail(1.5, "failed_height"), fail(2, "failed_form"), rep(3)];
    const { pairs, extras } = align(labelsFromScript("x", "abduction", false).attempts.slice(0, 3), events);
    expect(pairs.map((p) => p.got.kind)).toEqual(["counted", "missed", "counted"]);
    expect(extras).toHaveLength(1);
  });

  it("adds recordings up", () => {
    const a = score(labelsFromScript("a", "abduction", false), PERFECT_NORMAL);
    const b = score(labelsFromScript("b", "abduction_limited", false), [rep(1)]);
    const t = total([a, b]);
    expect(t.attempts).toBe(16);
    expect(t.byFault.too_low!.n).toBe(2);
  });
});
