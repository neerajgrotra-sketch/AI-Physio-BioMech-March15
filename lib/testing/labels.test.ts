import { describe, expect, it } from "vitest";
import { ABDUCTION_SCRIPT, align, labelsFromScript, passCriteria, score, total } from "./labels";
import type { RecEvent } from "./recording";

const rep = (t: number): RecEvent => ({ t, kind: "rep" });
const fail = (t: number, reason: string): RecEvent => ({ t, kind: "fail", reason });

describe("labels and the scoreboard (the abduction proof, part 1)", () => {
  it("the scripted run: 8 attempts one-arm, 7 for both arms", () => {
    expect(labelsFromScript("x", false).attempts).toHaveLength(8);
    expect(labelsFromScript("x", true).attempts).toHaveLength(7);
    expect(ABDUCTION_SCRIPT.filter((a) => a.kind === "counted")).toHaveLength(3);
  });

  it("a perfect engine scores every attempt right", () => {
    const events = [rep(1), fail(2, "failed_form"), rep(3), fail(4, "failed_straight_arm"), fail(5, "failed_height"),
      fail(6, "failed_hold"), fail(7, "failed_isolation"), rep(8)];
    const s = score(labelsFromScript("x", false), events);
    expect(s).toMatchObject({ attempts: 8, correct: 8, goodFailed: 0, badPassed: 0, faultsRight: 5, extras: 0 });
    expect(passCriteria(s).every((c) => c.ok)).toBe(true);
  });

  it("a half-way lift the engine says nothing about still counts as not counted (caught), without its reason", () => {
    const events = [rep(1), fail(2, "failed_form"), rep(3), fail(4, "failed_straight_arm"), /* no event for rep 5 */
      fail(6, "failed_hold"), fail(7, "failed_isolation"), rep(8)];
    const s = score(labelsFromScript("x", false), events);
    expect(s.correct).toBe(8);
    expect(s.byFault.too_low).toEqual({ n: 1, caught: 1, reasonRight: 0 });
  });

  it("scores the mistakes that matter: a forward lift counted, a good rep failed, a wrong reason", () => {
    const events = [rep(1), rep(2) /* forward counted! */, fail(3, "failed_hold") /* good rep failed */,
      fail(4, "failed_form") /* bent elbow, wrong reason */, fail(5, "failed_height"), fail(6, "failed_hold"), fail(7, "failed_isolation"), rep(8)];
    const s = score(labelsFromScript("x", false), events);
    expect(s.badPassed).toBe(1);
    expect(s.goodFailed).toBe(1);
    expect(s.byFault.bent_elbow).toEqual({ n: 1, caught: 1, reasonRight: 0 });
    const crit = passCriteria(s);
    expect(crit.find((c) => c.name.startsWith("lifted forward"))!.ok).toBe(false);
    expect(crit.find((c) => c.name.startsWith("good reps"))!.ok).toBe(false);
  });

  it("lines up around an extra event (a fidget the engine called a miss)", () => {
    const events = [rep(1), fail(1.5, "failed_height"), fail(2, "failed_form"), rep(3)];
    const { pairs, extras } = align(labelsFromScript("x", false).attempts.slice(0, 3), events);
    expect(pairs.map((p) => p.got.kind)).toEqual(["counted", "missed", "counted"]);
    expect(extras).toHaveLength(1);
  });

  it("adds recordings up", () => {
    const a = score(labelsFromScript("a", false), [rep(1)]);
    const b = score(labelsFromScript("b", true), [rep(1), fail(2, "failed_form")]);
    const t = total([a, b]);
    expect(t.attempts).toBe(15);
    expect(t.byFault.in_front!.n).toBe(2);
  });
});
