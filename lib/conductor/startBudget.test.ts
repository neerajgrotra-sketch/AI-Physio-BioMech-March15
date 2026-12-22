import { describe, expect, it } from "vitest";
import { HOLD_LIMIT_MS, MAX_STEP_MS, StartBudget, TOTAL_LIMIT_MS, type BudgetInput, type HoldKind } from "./startBudget";

/** Runs the budget frame by frame (33 ms) for `ms`, returning every release in order with its time. */
function run(b: StartBudget, from: number, ms: number, s: Partial<BudgetInput> & { holds: HoldKind[] }) {
  const out: { t: number; h: HoldKind }[] = [];
  for (let t = from; t <= from + ms; t += 33) {
    for (const h of b.update(t, { key: "0", placed: true, safety: false, ...s }).release) out.push({ t, h });
  }
  return out;
}

describe("the start budget (v0.99.0, docs/LEENA.md Part 7 A2)", () => {
  it("releases a hold once its own limit runs out, once", () => {
    const b = new StartBudget();
    const r = run(b, 0, HOLD_LIMIT_MS.scan + 5000, { holds: ["scan"] });
    expect(r.map((x) => x.h)).toEqual(["scan"]);
    expect(r[0].t).toBeGreaterThanOrEqual(HOLD_LIMIT_MS.scan);
    expect(r[0].t).toBeLessThan(HOLD_LIMIT_MS.scan + 100);
    expect(b.releaseLine("scan")).toMatch(new RegExp(`Released the body scan after ${HOLD_LIMIT_MS.scan / 1000}\\.\\d s \\(its ${HOLD_LIMIT_MS.scan / 1000} s ran out\\)`));
  });

  it("keeps reporting a released hold that is still active (the release didn't take)", () => {
    const b = new StartBudget();
    run(b, 0, HOLD_LIMIT_MS.scan + 100, { holds: ["scan"] });
    const u = b.update(HOLD_LIMIT_MS.scan + 200, { key: "0", placed: true, safety: false, holds: ["scan"] });
    expect(u.release).toEqual([]);
    expect(u.overdue).toEqual(["scan"]);
  });

  it("never times the footing or safety: the clock waits while not placed or while a safety check is open", () => {
    const b = new StartBudget();
    expect(run(b, 0, 10 * 60_000, { holds: ["calibration"], placed: false })).toEqual([]);
    expect(run(b, 10 * 60_000, 10 * 60_000, { holds: ["calibration"], safety: true })).toEqual([]);
    expect(b.spentMs.calibration).toBe(0);
  });

  it("a stall or a hidden tab counts as one short step, not its whole length", () => {
    const b = new StartBudget();
    b.update(0, { key: "0", placed: true, safety: false, holds: ["calibration"] });
    b.update(10 * 60_000, { key: "0", placed: true, safety: false, holds: ["calibration"] });
    expect(b.spentMs.calibration).toBe(MAX_STEP_MS);
  });

  it("the total releases whatever is still holding", () => {
    const b = new StartBudget();
    run(b, 0, 80_000, { holds: ["calibration"] });               // 80 s of calibration (under its 90)
    const r = run(b, 80_033, 45_000, { holds: ["after_calibration"] }); // 40 s more: total 120 s
    expect(r.map((x) => x.h)).toEqual(["after_calibration"]);
    expect(r[0].t).toBeLessThan(80_033 + (TOTAL_LIMIT_MS - 80_000) + 200);
    expect(b.releaseLine("after_calibration")).toMatch(/total of 120 s/);
  });

  it("starts over for the next exercise", () => {
    const b = new StartBudget();
    run(b, 0, HOLD_LIMIT_MS.scan + 100, { holds: ["scan"] });
    expect(b.wasReleased("scan")).toBe(true);
    b.update(40_000, { key: "1", placed: true, safety: false, holds: [] });
    expect(b.wasReleased("scan")).toBe(false);
    expect(b.totalMs).toBe(0);
  });

  it("says what held the start", () => {
    const b = new StartBudget();
    expect(b.summary()).toBe("Nothing held the start");
    run(b, 0, 10_000, { holds: ["scan"] });
    expect(b.summary()).toMatch(/^Held by the body scan 10\.\d s$/);
  });
});
