import { describe, it, expect } from "vitest";
import { StuckExplainer, STUCK_TRIED_MS, NOT_STARTED_MS, EXPLAIN_EVERY_MS, HOLD_LINES, NOT_STARTED_LINE, stuckRecord, type StuckInput } from "./stuckExplain";

const base: StuckInput = { tried: {}, holds: [], judged: false, peak: null, start: 105, target: 150 };
function run(x: StuckExplainer, t0: number, ms: number, f: (t: number) => Partial<StuckInput>) {
  const out = [];
  let t = t0;
  for (; t < t0 + ms; t += 100) { const e = x.update(t, { ...base, ...f(t) }); if (e) out.push({ t, ...e }); }
  return { t, out };
}

describe("v0.127.0 Leena explains when she can't get an exercise going (the owner's request)", () => {
  it("a hold keeping a trying patient from being counted: said and recorded after STUCK_TRIED_MS, again only after EXPLAIN_EVERY_MS", () => {
    const x = new StuckExplainer();
    // Trying all the time while calibration holds the reps.
    const { out } = run(x, 0, 45000, (t) => ({ holds: ["calibration"], tried: { calibration: t } }));
    expect(out.map((e) => e.t)).toEqual([STUCK_TRIED_MS, STUCK_TRIED_MS + EXPLAIN_EVERY_MS]);
    expect(out[0].say).toBe(HOLD_LINES.calibration);
    expect(stuckRecord(out[0])).toBe(`Couldn't get going: the patient tried 10 s while the reps were held by calibration not finished — said: "${HOLD_LINES.calibration}"`);
  });

  it("holds whose own flow already speaks are recorded, not said twice", () => {
    const x = new StuckExplainer();
    const { out } = run(x, 0, 12000, (t) => ({ holds: ["standing"], tried: { standing: t } }));
    expect(out).toHaveLength(1);
    expect(out[0].say).toBeNull();
    expect(stuckRecord(out[0])).toMatch(/standing in a seated exercise \(already being told/);
  });

  it("a hold that is no longer on isn't explained", () => {
    const x = new StuckExplainer();
    expect(run(x, 0, 20000, () => ({ holds: [], tried: { placement: 30000 } })).out.filter((e) => e.why === "placement")).toEqual([]);
  });

  it("the reps open and nothing counted or missed for NOT_STARTED_MS: said, with why in the record", () => {
    const x = new StuckExplainer();
    const { out } = run(x, 0, NOT_STARTED_MS + 500, () => ({ peak: 92 }));
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ why: "nothing_counted", say: NOT_STARTED_LINE });
    expect(out[0].record).toMatch(/never reached the start line \(highest 92°, start 105°\)/);
    const y = new StuckExplainer();
    expect(run(y, 0, NOT_STARTED_MS + 500, () => ({ peak: 140 })).out[0].record).toMatch(/passed the start line \(highest 140°\) but no attempt was finished \(target 150°\)/);
  });

  it("once a rep is counted or missed it isn't said (a rest between reps is not being stuck); time held doesn't count as open", () => {
    const x = new StuckExplainer();
    expect(run(x, 0, 120000, (t) => ({ judged: t === 20000 })).out).toEqual([]);
    const y = new StuckExplainer();
    expect(run(y, 0, 60000, (t) => ({ holds: t < 30000 ? ["placement"] : [] })).out).toEqual([]);
  });
});

describe("v0.127.0: one explanation at a time, never a string of them", () => {
  it("several holds on: the most basic is explained, once; the others are named in the record", () => {
    const x = new StuckExplainer();
    const { out } = run(x, 0, 25000, (t) => ({ holds: ["repHold", "calibration", "away"], tried: { repHold: t, calibration: t, away: t } }));
    expect(out).toHaveLength(1);
    expect(out[0].why).toBe("away");
    expect(out[0].record).toMatch(/\(also on: reps held by the session.*calibration not finished\)/);
  });

  it("a line is said at most SAY_MAX times in an exercise, then only recorded", () => {
    const x = new StuckExplainer();
    const { out } = run(x, 0, 140000, (t) => ({ holds: ["placement"], tried: { placement: t } }));
    expect(out.length).toBeGreaterThanOrEqual(4);
    expect(out.map((e) => !!e.say)).toEqual([true, true, ...out.slice(2).map(() => false)]);
    expect(stuckRecord(out[2])).toMatch(/not said again: said 2 times already\)$/);
  });
});
