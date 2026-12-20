import { describe, expect, it } from "vitest";
import type { Frame } from "@/lib/session/scanQuality";
import { COOPERATIVE, simulate, type PatientScript, type SimResult } from "../simulator";
import { CAVEAT_LINE, DONE_LINE, FIX_LINES, LOOK_LINE, SWEEP_LINE, SetupCheckGoal, type SetupCheckOptions } from "./setupCheck";

// The set-up check (v0.138.0): can the camera measure this patient here? Played with the real voice.
type P = { x: number; y: number; score?: number };
const BODY: Record<string, P> = {
  nose: { x: 0.5, y: 0.2 }, left_eye: { x: 0.52, y: 0.18 }, right_eye: { x: 0.48, y: 0.18 },
  left_shoulder: { x: 0.58, y: 0.32 }, right_shoulder: { x: 0.42, y: 0.32 },
  left_elbow: { x: 0.6, y: 0.45 }, right_elbow: { x: 0.4, y: 0.45 },
  left_wrist: { x: 0.6, y: 0.56 }, right_wrist: { x: 0.4, y: 0.56 },
  left_hip: { x: 0.55, y: 0.58 }, right_hip: { x: 0.45, y: 0.58 },
  left_knee: { x: 0.55, y: 0.74 }, right_knee: { x: 0.45, y: 0.74 },
  left_ankle: { x: 0.55, y: 0.9 }, right_ankle: { x: 0.45, y: 0.9 },
};
const frame = (over: Record<string, Partial<P>> = {}, score = 0.92): Frame => ({
  landmarks: Object.fromEntries(Object.entries(BODY).map(([k, p]) => [k, { score, ...p, ...over[k] }])),
});
const STILL = frame();
const UP = frame({ left_wrist: { y: 0.08 }, right_wrist: { y: 0.08 }, left_elbow: { y: 0.18 }, right_elbow: { y: 0.18 } });
const WIDE = frame({ left_wrist: { x: 0.85, y: 0.32 }, right_wrist: { x: 0.15, y: 0.32 }, left_elbow: { x: 0.72, y: 0.32 }, right_elbow: { x: 0.28, y: 0.32 } });
const UP_CUT = frame({ left_wrist: { y: 0.0 }, right_wrist: { y: 0.0 }, left_elbow: { y: 0.1 }, right_elbow: { y: 0.1 } });
const LIGHT = { brightness: 130, contrast: 50, glare: 0 };

const PATIENT: PatientScript = { ...COOPERATIVE, rest: 95, peak: 95, liftOn: "never" };
const goal = (o: Partial<SetupCheckOptions> = {}) => new SetupCheckGoal({ group: "upper", why: "placed (exercise 1)", ...o });
const heard = (r: SimResult) => r.heard;
const end = (r: SimResult) => r.arm.at(-1)!.t;
const said = (r: SimResult, kind: string) => r.events.find((e) => e.event === "started" && e.kind === kind)?.text;

/** A patient who sweeps when asked: still until the sweep's ask has been said, then up, then wide, then down. */
const sweeper = (g: SetupCheckGoal, f: { up?: Frame; wide?: Frame } = {}) => {
  let from: number | null = null;
  return (t: number) => {
    if (g.stage !== "sweep") { from = null; return { frame: STILL, lighting: LIGHT }; }
    from ??= t;
    const dt = t - from;
    return { frame: dt < 6000 ? STILL : dt < 8000 ? f.up ?? UP : dt < 10000 ? f.wide ?? WIDE : STILL, lighting: LIGHT };
  };
};

describe("the set-up check", () => {
  it("a well placed patient: look, sweep, all set, in well under 30 s", () => {
    const g = goal();
    const r = simulate([g], PATIENT, { scan: sweeper(g) });
    expect(heard(r)).toEqual(["setup_look", "setup_sweep", "setup_done"]);
    expect(said(r, "setup_look")).toBe(LOOK_LINE);
    expect(said(r, "setup_sweep")).toBe(SWEEP_LINE);
    expect(said(r, "setup_done")).toBe(DONE_LINE);
    expect(g.done()).toBe(true);
    const rep = g.report(end(r));
    expect(rep.passed).toBe(true);
    expect(rep.ms).toBeLessThan(30000);
    expect(g.summaries).toHaveLength(1);
    // Nothing about range: it is not a range check.
    expect(r.events.some((e) => /comfortable range|range today/i.test(e.text ?? ""))).toBe(false);
  });

  it("no sweep for the legs, but the feet must be in the picture", () => {
    const noFeet = frame({ left_ankle: { y: 1.02 }, right_ankle: { y: 1.03 } });
    let feet = false;
    const g = goal({ group: "lower", feet: true });
    const r = simulate([g], PATIENT, { scan: () => {
      if (g.stage === "fix") feet = true;
      return { frame: feet ? STILL : noFeet, lighting: LIGHT };
    } });
    expect(heard(r)).toEqual(["setup_look", "setup_fix_feet", "setup_look", "setup_done"]);
    expect(said(r, "setup_fix_feet")).toBe(FIX_LINES.feet);
    expect(g.report(end(r)).passed).toBe(true);
    expect(g.report(end(r)).problems).toEqual(["feet"]);
  });

  it("hands cut off at the top: one fix, then carries on with it noted for the physio", () => {
    const g = goal();
    const r = simulate([g], PATIENT, { scan: sweeper(g, { up: UP_CUT }) });
    expect(heard(r)).toEqual(["setup_look", "setup_sweep", "setup_fix_cut_top", "setup_sweep", "setup_done"]);
    expect(said(r, "setup_fix_cut_top")).toBe(FIX_LINES.cut_top);
    expect(said(r, "setup_done")).toBe(CAVEAT_LINE);
    expect(g.report(end(r)).caveats).toEqual(["cut_top"]);
    expect(g.outcome()).toContain("hands cut off at the top");
  });

  it("a hand out of the picture's left is the patient's right: move to your left", () => {
    const g = goal({ tune: { retries: 0 } });
    const cut = frame({ left_wrist: { x: 0.85, y: 0.32 }, right_wrist: { x: 0.0, y: 0.32 } });
    simulate([g], PATIENT, { scan: sweeper(g, { wide: cut }) });
    expect(g.caveats()).toEqual(["cut_left"]);
    expect(FIX_LINES.cut_left).toMatch(/right hand.*your left/);
  });

  it("dark, and bright light behind them", () => {
    const dark = goal({ tune: { retries: 0, sweep: false } });
    simulate([dark], PATIENT, { scan: () => ({ frame: STILL, lighting: { brightness: 30, contrast: 20, glare: 0 } }) });
    expect(dark.caveats()).toContain("dark");
    const back = goal({ tune: { retries: 0, sweep: false } });
    simulate([back], PATIENT, { scan: () => ({ frame: STILL, lighting: { brightness: 140, contrast: 60, glare: 0.09 } }) });
    expect(back.caveats()).toEqual(["backlight"]);
  });

  it("clothing that blends in: every point found, but faintly, in good light", () => {
    const g = goal({ tune: { retries: 0, sweep: false } });
    simulate([g], PATIENT, { scan: () => ({ frame: frame({}, 0.6), lighting: LIGHT }) });
    expect(g.caveats()).toEqual(["clothing"]);
    const off = goal({ tune: { retries: 0, sweep: false, clothing: false } });
    simulate([off], PATIENT, { scan: () => ({ frame: frame({}, 0.6), lighting: LIGHT }) });
    expect(off.caveats()).toEqual([]);
  });

  it("never keeps the patient: out of time it ends with what is left", () => {
    const g = goal({ tune: { budgetMs: 12000 } });
    const r = simulate([g], PATIENT, { scan: () => ({ frame: null, lighting: LIGHT }) });
    expect(g.done()).toBe(true);
    const rep = g.report(end(r));
    expect(rep.outOfTime).toBe(true);
    expect(rep.passed).toBe(false);
    expect(heard(r).at(-1)).toBe("setup_done");
  });

  it("holds the reps throughout", () => {
    const g = goal();
    const holds: boolean[] = [];
    simulate([{ id: g.id, priority: g.priority, done: () => g.done(), outcome: () => g.outcome(),
      step: (s) => { const m = g.step(s); holds.push(!!m.holdReps); return m; } }], PATIENT, { scan: sweeper(g) });
    expect(holds.every(Boolean)).toBe(true);
  });
});
