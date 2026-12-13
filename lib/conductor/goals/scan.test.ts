import { describe, expect, it } from "vitest";
import { SCAN_AGAIN_LINE, SCAN_DONE_LINE, SCAN_START_LINE, SCAN_POINTS, type Frame } from "@/lib/session/scanQuality";
import { MAX_STILL_RESTARTS, SCAN_STILL_LINE } from "@/lib/session/scanHold";
import { COOPERATIVE, simulate, type PatientScript, type SimResult } from "../simulator";
import { RETRY_MS, SCAN_MS, ScanGoal } from "./scan";

// The station's spoken body scan on the conductor, played with the real voice against patients and cameras.
const frameOf = (score: (k: string) => number): Frame => ({
  landmarks: Object.fromEntries([...SCAN_POINTS.lower, ...SCAN_POINTS.upper].map((k, i) => [k, {
    x: k.startsWith("left") ? 0.55 : 0.45, y: 0.2 + (i % 8) * 0.08, score: score(k),
  }])),
});
const GOOD = frameOf(() => 0.92);
const NO_LEGS = frameOf((k) => (/knee|ankle/.test(k) ? 0.1 : 0.92));
const LIGHT = { brightness: 120, contrast: 50 };

const STILL: PatientScript = { ...COOPERATIVE, rest: 95, peak: 95, liftOn: "never" };
const goal = (o: Partial<ConstructorParameters<typeof ScanGoal>[0]> = {}) =>
  new ScanGoal({ group: "lower", why: "placed, side:right (exercise 1)", ...o });

const started = (r: SimResult, kind: string) => r.events.filter((e) => e.event === "started" && e.kind === kind);
const ended = (r: SimResult, kind: string) => r.events.filter((e) => e.event === "ended" && e.kind === kind);
const scanStarts = (r: SimResult) => r.moves.filter((m) => m.ev.kind === "scan_start");
const scanEnds = (r: SimResult) => r.moves.filter((m) => m.ev.kind === "scan_end");

describe("the station scan on the conductor", () => {
  it("asks, scans once the ask has been said, then says it's done", () => {
    const g = goal();
    const r = simulate([g], STILL, { scan: () => ({ frame: GOOD, lighting: LIGHT }) });
    expect(r.heard).toEqual(["scan_ask", "scan_done"]);
    expect(started(r, "scan_ask")[0].text).toBe(SCAN_START_LINE);
    expect(started(r, "scan_done")[0].text).toBe(SCAN_DONE_LINE);
    // The scan begins after "hold still" has been heard to the end (it used to start with the line and end inside it).
    expect(scanStarts(r)[0].t).toBeGreaterThanOrEqual(ended(r, "scan_ask")[0].t);
    expect(scanEnds(r)[0].t - scanStarts(r)[0].t).toBeGreaterThanOrEqual(SCAN_MS);
    expect(g.summaries).toHaveLength(1);
    expect(g.summaries[0].rating).toBe("good");
    expect(g.done()).toBe(true);
    expect(r.log.some((l) => l.includes("goal scan reached: good"))).toBe(true);
  });

  it("holds the reps from the first frame to the end", () => {
    const g = goal();
    const holds: boolean[] = [];
    simulate([{ ...g, id: g.id, priority: g.priority, done: () => g.done(), outcome: () => g.outcome(),
      step: (s) => { const m = g.step(s); holds.push(!!m.holdReps); return m; } }], STILL,
      { scan: () => ({ frame: GOOD, lighting: LIGHT }) });
    expect(holds.length).toBeGreaterThan(50);
    expect(holds.every(Boolean)).toBe(true);
  });

  it("a patient who moves the knee during the scan hears 'keep still', and the scan starts again", () => {
    // Straightens the knee 2 s into the scan (the ask takes about 5.7 s to say).
    const mover: PatientScript = { ...STILL, peak: 150, liftOn: { atMs: 8000 }, liftMs: 800, holdMaxMs: 60000 };
    const g = goal();
    const r = simulate([g], mover, { scan: () => ({ frame: GOOD, lighting: LIGHT }) });
    expect(started(r, "scan_still")[0].text).toBe(SCAN_STILL_LINE);
    // Mid-lift it restarts, and once more as the knee carries on up; the scan that counted began once it was still.
    const starts = scanStarts(r);
    expect(starts.length).toBeGreaterThanOrEqual(2);
    const settled = r.arm.find((a) => a.v >= 150 - 20)!.t;
    expect(starts[starts.length - 1].t).toBeGreaterThanOrEqual(settled);
    expect(g.summaries).toHaveLength(1);
    expect(r.heard[r.heard.length - 1]).toBe("scan_done");
  });

  it("someone who never keeps still: at most MAX_STILL_RESTARTS restarts, then the scan is taken", () => {
    // A fidgety knee: up and down, and up again on every "keep still".
    const fidget: PatientScript = { ...STILL, peak: 140, liftOn: { atMs: 7000 }, liftMs: 600, holdMaxMs: 400, lowerMs: 600, againOn: "scan_still" };
    const r2 = simulate([goal()], fidget, { scan: () => ({ frame: GOOD, lighting: LIGHT }) });
    expect(started(r2, "scan_still").length).toBeLessThanOrEqual(MAX_STILL_RESTARTS);
    expect(r2.heard[r2.heard.length - 1]).toBe("scan_done");
  });

  it("a poor scan: the advice, a wait to fix it, the ask again once placed, and done", () => {
    let fixedAt = Infinity;
    let retried = false;
    const g = goal({ retryPoor: () => (retried ? false : (retried = true)) });
    const r = simulate([g], STILL, {
      scan: (t) => ({ frame: t < fixedAt ? NO_LEGS : GOOD, lighting: LIGHT }),
      onTick: (t) => { if (fixedAt === Infinity && g.stage === "wait") fixedAt = t + 3000; },
      maxMs: 60000,
    });
    expect(r.heard).toEqual(["scan_ask", "scan_advice", "scan_ask", "scan_done"]);
    expect(started(r, "scan_ask")[1].text).toBe(SCAN_AGAIN_LINE);
    expect(started(r, "scan_advice")[0].text).toContain("legs and feet");
    const ends = scanEnds(r);
    expect(ends.map((e) => (e.ev as { next: string }).next)).toEqual(["retry", "done"]);
    expect(scanStarts(r)[1].t - ends[0].t).toBeGreaterThanOrEqual(RETRY_MS);
    expect(g.summaries.map((s) => s.rating)).toEqual(["poor", "good"]);
  });

  it("waits for the patient to be placed again before scanning once more", () => {
    const g = goal({ retryPoor: () => true });
    let poorAt = Infinity;
    const r = simulate([g], STILL, {
      scan: (t) => ({ frame: t < poorAt + 1 ? NO_LEGS : GOOD, lighting: LIGHT }),
      placed: (t) => !(t > poorAt && t < poorAt + 15000),
      onTick: (t) => { if (poorAt === Infinity && g.stage === "wait") poorAt = t; },
      maxMs: 60000,
    });
    expect(scanStarts(r)[1].t).toBeGreaterThanOrEqual(poorAt + 15000);
  });

  it("a poor scan with no retry left is taken, and she says she's done", () => {
    const g = goal({ retryPoor: () => false });
    const r = simulate([g], STILL, { scan: () => ({ frame: NO_LEGS, lighting: LIGHT }) });
    expect(r.heard).toEqual(["scan_ask", "scan_done"]);
    expect(g.summaries[0].rating).toBe("poor");
  });

  it("the screen's look can take over the advice", () => {
    const looked: string[] = [];
    let once = false;
    const g = goal({ retryPoor: () => (once ? false : (once = true)), lookFor: (s) => { looked.push(s.rating); return true; } });
    const r = simulate([g], STILL, { scan: () => ({ frame: NO_LEGS, lighting: LIGHT }), maxMs: 60000 });
    expect(looked).toEqual(["poor"]);
    expect(r.heard).not.toContain("scan_advice");
    expect(r.heard).toEqual(["scan_ask", "scan_ask", "scan_done"]);
  });

  it("waits while a reflex holds the floor before asking", () => {
    const g = goal();
    const r = simulate([g], STILL, { held: (t) => t < 4000, scan: () => ({ frame: GOOD, lighting: LIGHT }) });
    expect(r.events.find((e) => e.event === "chosen" && e.kind === "scan_ask")!.t).toBeGreaterThanOrEqual(4000);
  });

  it("v0.99.0: the start budget ran out: the scan ends and its goal closes", () => {
    const g = goal();
    expect(g.timeUp()).toBe(true);
    expect(g.done()).toBe(true);
    expect(g.outcome()).toMatch(/time limit/);
    expect(g.timeUp()).toBe(false);
  });
});
