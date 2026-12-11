import { describe, expect, it } from "vitest";
import { coachRows, heldMs, LineWatch, linesLine, stageLine, tickAngle, verdictLine, type CoachInfo } from "./coachReadout";

const base: CoachInfo = {
  phase: "ready", repCount: 2, repTarget: 6, lines: { start: 38, target: 90, finish: 33 }, stretch: null, ceiling: null,
  held: null, holdNeed: 2000, last: null, changes: [],
};

describe("the coach's lines beside the angles (v0.75.0)", () => {
  it("times the hold: running while holding, banked while paused, none elsewhere", () => {
    expect(heldMs({ phase: "holding", enteredTopAtMs: 1000 }, 2400)).toBe(1400);
    expect(heldMs({ phase: "top", enteredTopAtMs: 1000, heldBeforeSlipMs: 600 }, 5000)).toBe(600);
    expect(heldMs({ phase: "lifting", enteredTopAtMs: null }, 5000)).toBeNull();
  });
  it("says the stage, the rep under way and the hold against the hold asked for", () => {
    expect(stageLine(base)).toBe("Ready · rep 3 of 6");
    expect(stageLine({ ...base, phase: "holding", held: 1400 })).toBe("Holding 1.4 / 2.0 s · rep 3 of 6");
    expect(stageLine({ ...base, phase: "top", held: 600 })).toBe("Hold paused 0.6 / 2.0 s · rep 3 of 6");
    expect(stageLine({ ...base, phase: "complete", repCount: 6 })).toBe("Set done · 6 of 6");
    expect(stageLine({ ...base, repCount: 6, phase: "lowering" })).toBe("Coming down · rep 6 of 6");
  });
  it("gives each rep's verdict with its peak", () => {
    expect(verdictLine({ t: 0, ok: true, reason: null, peak: 97.4, rep: 3 })).toBe("✓ Rep 3 counted · peak 97°");
    expect(verdictLine({ t: 0, ok: false, reason: "failed_height", peak: 82, rep: 2 })).toBe("✕ Missed: too low · peak 82°");
    expect(verdictLine({ t: 0, ok: false, reason: "failed_form", peak: null, rep: 2 }, { failed_form: "out to the side" })).toBe("✕ Missed: out to the side");
  });
  it("notes each move of a line, and only for a while", () => {
    const w = new LineWatch();
    w.update(0, { start: 38, target: 90, finish: 33 });
    w.update(100, { start: 38.2, target: 90, finish: 33 });
    expect(w.recent(100)).toEqual([]);
    w.update(3000, { start: 47, target: 90, finish: 45 });
    w.update(8000, { start: 47, target: 85, finish: 45 });
    expect(w.recent(8000)).toEqual(["start 38° → 47°, finish 33° → 45°", "target 90° → 85°"]);
    expect(w.recent(15000)).toEqual(["target 90° → 85°"]);
    expect(w.recent(30000)).toEqual([]);
  });
  it("lists the panel rows: the lines, stretch and ceiling when set, the stage, the last verdict, the moves", () => {
    expect(linesLine(base.lines)).toBe("start 38° · target 90° · finish 33°");
    const rows = coachRows({ ...base, stretch: 110, ceiling: 120, last: { t: 0, ok: false, reason: "failed_hold", peak: 92, rep: 2 }, changes: ["target 90° → 85°"] });
    expect(rows.map((r) => r.tone)).toEqual(["lines", "extra", "stage", "bad", "change"]);
    expect(rows[1].text).toBe("stretch 110° · ceiling 120°");
    expect(coachRows(base).map((r) => r.tone)).toEqual(["lines", "stage"]);
  });
  it("puts a tick at the value along the limb's side of the reference line", () => {
    const rad = Math.PI / 180;
    expect(tickAngle(Math.PI / 2, -60 * rad, 90, 1)).toBeCloseTo(0);
    expect(tickAngle(Math.PI / 2, 60 * rad, 90, -1)).toBeCloseTo(Math.PI);
    expect(tickAngle(Math.PI / 2, 1 * rad, 90, -1)).toBeCloseTo(0);
  });
});

describe("verdicts with their peak", () => {
  it("keeps the attempt's peak from when it starts rising, and gives each verdict once", async () => {
    const { VerdictWatch } = await import("./coachReadout");
    const w = new VerdictWatch();
    const r = (o: Partial<{ justCompletedRep: boolean; justFailedRep: boolean; repCount: number; reason: string | null }> = {}) => ({
      justCompletedRep: !!o.justCompletedRep, justFailedRep: !!o.justFailedRep, repCount: o.repCount ?? 0, lastRepEvaluation: { reason: o.reason ?? null },
    });
    w.update(0, "ready", 30, r());
    w.update(1, "lifting", 50, r());
    w.update(2, "top", 96, r());
    w.update(3, "holding", 94, r());
    expect(w.update(4, "lowering", 93, r({ justCompletedRep: true, repCount: 1 }))).toEqual({ t: 4, ok: true, reason: null, peak: 96, rep: 1 });
    expect(w.update(5, "lowering", 60, r({ repCount: 1 }))).toBeNull();
    // Re-armed from lowering: a new attempt, its own peak.
    w.update(6, "lifting", 55, r({ repCount: 1 }));
    w.update(7, "lifting", 82, r({ repCount: 1 }));
    expect(w.update(8, "lowering", 70, r({ justFailedRep: true, repCount: 1, reason: "failed_height" }))).toMatchObject({ ok: false, reason: "failed_height", peak: 82 });
    expect(w.last?.peak).toBe(82);
  });
});
