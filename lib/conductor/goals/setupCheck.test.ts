import { describe, expect, it } from "vitest";
import type { Frame } from "@/lib/session/scanQuality";
import { readBody } from "@/lib/session/setupWatch";
import { COOPERATIVE, simulate, type PatientScript, type SimResult } from "../simulator";
import { CAVEAT_LINE, CHANGED_LINE, DONE_LINE, QUIET_MAX_MS, FIX_LINES, LEGS_SEATED_LINE, LEGS_STANDING_LINE, LOOK_LINE, SWEEP_LINE, SetupCheckGoal, type SetupCheckOptions } from "./setupCheck";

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

/** Between two poses, a fraction k of the way (a real body moves smoothly: the tracking check counts leaps). */
const lerp = (a: Frame, b: Frame, k: number): Frame => ({
  landmarks: Object.fromEntries(Object.keys(a!.landmarks).map((key) => {
    const p = a!.landmarks[key]!, q = b!.landmarks[key]!;
    return [key, { x: p.x + (q.x - p.x) * k, y: p.y + (q.y - p.y) * k, score: q.score }];
  })),
});
/** Key poses at times (ms), moved between smoothly over 600 ms. */
const path = (keys: [number, Frame][]) => (dt: number): Frame => {
  let i = 0;
  while (i + 1 < keys.length && dt >= keys[i + 1][0]) i++;
  const [t0, f0] = keys[i];
  const prev = i ? keys[i - 1][1] : f0;
  return lerp(prev, f0, Math.min(1, (dt - t0) / 600));
};
/** A patient who sweeps when asked: still until the sweep's ask has been said, then up, then wide, then down. */
const sweeper = (g: SetupCheckGoal, f: { up?: Frame; wide?: Frame } = {}) => {
  let from: number | null = null;
  const move = path([[0, STILL], [6000, f.up ?? UP], [8000, f.wide ?? WIDE], [10000, STILL]]);
  return (t: number) => {
    if (g.stage !== "sweep") { from = null; return { frame: STILL, lighting: LIGHT }; }
    from ??= t;
    return { frame: move(t - from), lighting: LIGHT };
  };
};
const LEFT_UP = frame({ left_ankle: { y: 0.84 } });
const RIGHT_UP = frame({ right_ankle: { y: 0.84 } });
/** A patient who lifts one foot, then the other, when asked. */
const lifter = (g: SetupCheckGoal, still: Frame = STILL) => {
  let from: number | null = null;
  const move = path([[0, still], [5000, LEFT_UP], [6500, still], [7500, RIGHT_UP], [9000, still]]);
  return (t: number) => {
    if (g.stage !== "sweep") { from = null; return { frame: still, lighting: LIGHT }; }
    from ??= t;
    return { frame: move(t - from), lighting: LIGHT };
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

  it("leg positions: the feet must be in the picture, then a foot lift", () => {
    const noFeet = frame({ left_ankle: { y: 1.02 }, right_ankle: { y: 1.03 } });
    let feet = false;
    // v0.146.0: a fix, then the leg lift, needs more than the 30 s default (see "no time left for the movement").
    const g = goal({ group: "lower", feet: true, tune: { budgetMs: 45000 } });
    const lift = lifter(g);
    const r = simulate([g], PATIENT, { scan: (t) => {
      if (g.stage === "fix") feet = true;
      return feet ? lift(t) : { frame: noFeet, lighting: LIGHT };
    } });
    expect(heard(r)).toEqual(["setup_look", "setup_fix_feet", "setup_look", "setup_legs", "setup_done"]);
    expect(said(r, "setup_legs")).toBe(LEGS_SEATED_LINE);
    expect(said(r, "setup_fix_feet")).toBe(FIX_LINES.feet);
    expect(g.report(end(r)).passed).toBe(true);
    expect(g.report(end(r)).problems).toEqual(["feet"]);
  });

  it("hands cut off at the top: one fix, then carries on with it noted for the physio", () => {
    // v0.142.0: a fix after the sweep needs FIX_ROOM_MS left, so this one runs with a longer limit than the 30 s default.
    const g = goal({ tune: { budgetMs: 45000 } });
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

  it("dark, and bright light behind them, when it costs the points", () => {
    const faint = frame({}, 0.7);
    const dark = goal({ tune: { retries: 0, sweep: false } });
    simulate([dark], PATIENT, { scan: () => ({ frame: faint, lighting: { brightness: 30, contrast: 20, glare: 0 } }) });
    expect(dark.caveats()).toContain("dark");
    const back = goal({ tune: { retries: 0, sweep: false } });
    simulate([back], PATIENT, { scan: () => ({ frame: faint, lighting: { brightness: 140, contrast: 60, glare: 0.09 } }) });
    expect(back.caveats()).toEqual(["backlight"]);
  });

  it("run A-C6F01AAD: a white wall blown out, but every point seen clearly: nothing to fix", () => {
    const g = goal({ tune: { sweep: false } });
    const r = simulate([g], PATIENT, { scan: () => ({ frame: frame({}, 1), lighting: { brightness: 160, contrast: 80, glare: 0.09 } }) });
    expect(heard(r)).toEqual(["setup_look", "setup_done"]);
    expect(g.report(end(r)).passed).toBe(true);
  });

  it("a wait for the room's look still leaves time for the body check", () => {
    const g = goal({ tune: { budgetMs: 30000, sweep: false }, lookExpected: true });
    simulate([g], PATIENT, { scan: (t) => ({ frame: frame({}, 1), lighting: LIGHT, lookBusy: t < 9000 }) });
    expect(g.report(0).outOfTime).toBe(false);
    expect(g.caveats()).toEqual([]);
  });

  it("v0.146.0 (R13): from its first line to the end of its last, within its time limit; the wait for the room's look before it is silent", () => {
    const g = goal({ tune: { budgetMs: 30000 }, lookExpected: true });
    const r = simulate([g], PATIENT, { scan: (t) => ({ frame: null, lighting: LIGHT, lookBusy: t < 9000 }), maxMs: 60000 });
    expect(g.done()).toBe(true);
    const first = r.events.find((e) => e.event === "started")!.t;
    expect(first).toBeGreaterThanOrEqual(9000);
    expect(end(r) - first).toBeLessThanOrEqual(30000);
    expect(g.caveats()).toContain("not_seen");
  });

  it("v0.146.0 (run on 2026-12-22): a slow room look and a slow voice still leave the sweep its time, and it is judged", () => {
    const g = goal({ tune: { budgetMs: 30000 }, lookExpected: true });
    const sw = sweeper(g);
    const r = simulate([g], PATIENT, { scan: (t) => ({ ...sw(t), lookBusy: t < 5200 }), maxMs: 60000 });
    expect(heard(r)).toEqual(["setup_look", "setup_sweep", "setup_done"]);
    expect(said(r, "setup_done")).toBe(DONE_LINE);
    expect(g.report(end(r)).outOfTime).toBe(false);
  });

  it("v0.146.0: a sweep asked for and not seen is never \"All set\"; no time left for it, it is left out and noted", () => {
    // Asked, and the patient never reaches up: noted.
    const g = goal();
    const r = simulate([g], PATIENT, { scan: () => ({ frame: STILL, lighting: LIGHT }) });
    expect(heard(r)).toEqual(["setup_look", "setup_sweep", "setup_done"]);
    expect(said(r, "setup_done")).toBe(CAVEAT_LINE);
    expect(g.caveats()).toEqual(["no_sweep"]);
    // A fix first, in a 30 s limit: no time left for the sweep, so it isn't asked for, and that is noted too.
    let ok = false;
    const h = goal();
    const r2 = simulate([h], PATIENT, { scan: () => { if (h.stage === "fix") ok = true; return { frame: ok ? STILL : frame({ left_ankle: {}, nose: { score: 0.1 }, left_wrist: { score: 0.1 }, right_wrist: { score: 0.1 }, left_elbow: { score: 0.1 }, right_elbow: { score: 0.1 } }), lighting: LIGHT }; } });
    expect(heard(r2)).not.toContain("setup_sweep");
    expect(said(r2, "setup_done")).toBe(CAVEAT_LINE);
    expect(h.caveats()).toContain("no_sweep");
  });

  it("clothing that blends in: every point found, but faintly, in good light", () => {
    const g = goal({ tune: { retries: 0, sweep: false } });
    simulate([g], PATIENT, { scan: () => ({ frame: frame({}, 0.6), lighting: LIGHT }) });
    expect(g.caveats()).toEqual(["clothing"]);
    const off = goal({ tune: { retries: 0, sweep: false, clothing: false } });
    simulate([off], PATIENT, { scan: () => ({ frame: frame({}, 0.6), lighting: LIGHT }) });
    expect(off.caveats()).toEqual([]);
  });

  it("standing, the leg check lifts the heels", () => {
    const g = goal({ group: "lower", feet: true, standing: true });
    const r = simulate([g], PATIENT, { scan: lifter(g) });
    expect(said(r, "setup_legs")).toBe(LEGS_STANDING_LINE);
    expect(g.report(end(r)).passed).toBe(true);
    expect(g.trackNotes[0]).toMatch(/legs: stayed on the body/);
  });

  it("points that leap off the arms during the sweep: a plain wall and more light, then noted", () => {
    const g = goal({ tune: { retries: 1, budgetMs: 45000 } });
    const smooth = sweeper(g);
    // Every few frames the right wrist flickers to the picture's far corner (the tracker on the background), and back.
    let n = 0;
    const r = simulate([g], PATIENT, { scan: (t) => {
      const v = smooth(t);
      if (g.stage !== "sweep" || ++n % 9) return v;
      return { ...v, frame: frame({ ...Object.fromEntries(Object.entries(v.frame!.landmarks).map(([k, p]) => [k, p!])), right_wrist: { x: 0.05, y: 0.95 } }) };
    } });
    expect(heard(r)).toContain("setup_fix_tracking_arms");
    expect(said(r, "setup_fix_tracking_arms")).toBe(FIX_LINES.tracking_arms);
    expect(g.report(end(r)).caveats).toEqual(["tracking_arms"]);
    expect(g.trackNotes[0]).toMatch(/jumped/);
  });

  it("the room first: waits for the AI look, says its remark, then the body", () => {
    const g = goal({ tune: { sweep: false }, lookExpected: true });
    let busy = true;
    const r = simulate([g], PATIENT, { scan: (t) => {
      if (busy && t > 4000) { busy = false; expect(g.remark("There's a rug by your feet. Could you move it aside?")).toBe(true); }
      return { frame: STILL, lighting: LIGHT, lookBusy: busy };
    } });
    expect(heard(r)).toEqual(["setup_room", "setup_look", "setup_done"]);
    const room = r.events.find((e) => e.event === "started" && e.kind === "setup_room")!;
    expect(room.t).toBeGreaterThanOrEqual(4000);
    // A remark once the body is being checked is not taken (said the usual way instead).
    expect(g.remark("late")).toBe(false);
  });

  it("the AI look never answers: the check starts anyway after ENV_WAIT_MS", () => {
    const g = goal({ tune: { sweep: false }, lookExpected: true });
    const r = simulate([g], PATIENT, { scan: () => ({ frame: STILL, lighting: LIGHT, lookBusy: true }) });
    const look = r.events.find((e) => e.event === "started" && e.kind === "setup_look")!;
    expect(look.t).toBeGreaterThanOrEqual(10000);
    expect(look.t).toBeLessThan(11000);
    expect(g.done()).toBe(true);
  });

  it("an expected look that is never sent (its limits): the body goes ahead after 1.5 s", () => {
    const g = goal({ tune: { sweep: false }, lookExpected: true });
    const r = simulate([g], PATIENT, { scan: () => ({ frame: STILL, lighting: LIGHT, lookBusy: false }) });
    const look = r.events.find((e) => e.event === "started" && e.kind === "setup_look")!;
    expect(look.t).toBeGreaterThanOrEqual(1500);
    expect(look.t).toBeLessThan(2500);
  });

  it("v0.142.0 (R13): no fix is asked without time left to act on it; the physio is told instead", () => {
    const g = goal({ tune: { budgetMs: 15000, sweep: false } });
    const r = simulate([g], PATIENT, { scan: () => ({ frame: frame({}, 0.6), lighting: LIGHT }) });
    expect(heard(r).some((k) => k.startsWith("setup_fix"))).toBe(false);
    expect(g.caveats()).toEqual(["clothing"]);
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

  // v0.143.0 (step 2, docs/SESSION_SPEC.md R13: a returning patient in the same scene is checked silently, 5 s or less).
  describe("a returning patient at the same position as last time", () => {
    const LAST = { body: readBody({ personDetected: true, ...STILL } as never, "seated", true)!, at: "2026-12-20T10:00:00Z" };
    const quiet = (o: Partial<SetupCheckOptions> = {}) => goal({ known: LAST, lookExpected: true, ...o });

    it("the same: nothing said, done within 5 s, and the report says so", () => {
      const g = quiet();
      const r = simulate([g], PATIENT, { scan: () => ({ frame: STILL, lighting: LIGHT, lookBusy: true }) });
      expect(heard(r)).toEqual([]);
      expect(g.done()).toBe(true);
      const rep = g.report(end(r));
      expect(rep).toMatchObject({ passed: true, quiet: true, changed: null });
      expect(end(r)).toBeLessThanOrEqual(5000);
      expect(g.outcome()).toMatch(/same as last time/);
    });

    it("closer to the camera than last time: \"Things look a little different today\", then the full check", () => {
      const big = frame(Object.fromEntries(Object.entries(BODY).map(([k, p]) => [k, { x: 0.5 + (p.x - 0.5) * 1.4, y: 0.32 + (p.y - 0.32) * 1.4 }])));
      const g = quiet();
      const sw = sweeper(g, {});
      const r = simulate([g], PATIENT, { scan: (t) => (g.stage === "sweep" ? sw(t) : { frame: big, lighting: LIGHT }) });
      expect(heard(r)[0]).toBe("setup_look");
      expect(said(r, "setup_look")).toBe(CHANGED_LINE);
      const rep = g.report(end(r));
      expect(rep.quiet).toBe(false);
      expect(rep.changed).toMatch(/closer/);
      expect(end(r)).toBeLessThanOrEqual(30000);
    });

    it("the same body but too dark today: the full check, with its fix", () => {
      const dim = frame({}, 0.6);
      const g = quiet({ tune: { sweep: false } });
      const r = simulate([g], PATIENT, { scan: () => ({ frame: dim, lighting: { brightness: 30, contrast: 10, glare: 0 } }) });
      expect(said(r, "setup_look")).toBe(CHANGED_LINE);
      expect(g.report(end(r)).changed).toMatch(/dark/);
    });

    it("no steady reading of the body: the full check by QUIET_MAX_MS", () => {
      const g = quiet({ tune: { sweep: false } });
      const r = simulate([g], PATIENT, { scan: () => ({ frame: null, lighting: LIGHT }) });
      const first = r.events.find((e) => e.event === "started" && e.kind === "setup_look");
      expect(first?.text).toBe(CHANGED_LINE);
      expect(first!.t).toBeLessThanOrEqual(QUIET_MAX_MS + 1000);
      expect(g.report(end(r)).changed).toMatch(/no steady reading/);
    });

    it("the AI look has something to say about the room: it is said, then the full check", () => {
      const g = quiet({ tune: { sweep: false } });
      expect(g.remark("There's a rug by your feet; mind you don't trip.")).toBe(true);
      const r = simulate([g], PATIENT, { scan: () => ({ frame: STILL, lighting: LIGHT }) });
      expect(heard(r).slice(0, 2)).toEqual(["setup_room", "setup_look"]);
      expect(g.report(end(r)).quiet).toBe(false);
    });
  });
});
