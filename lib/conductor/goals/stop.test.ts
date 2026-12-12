import { describe, expect, it } from "vitest";
import type { LandmarkName, PoseFrame } from "@/lib/types/pose";
import { COOPERATIVE, simulate, type PatientScript, type SimResult } from "../simulator";
import { CONFIRM_MS, RETRY_MS, STOP_ASK_LINE, STOP_CARRY_LINE, STOP_END_LINE, STOP_RETRY_LINE, StopGoal } from "./stop";
import { FallGoal } from "./fall";

// After arms crossed and held: Leena pauses and asks; kept crossed ends, put down carries on, buttons answer too.
function body(arms: "crossed" | "down"): PoseFrame {
  const a: Record<string, [number, number]> = arms === "crossed"
    ? { left_wrist: [0.4, 0.56], right_wrist: [0.6, 0.55], left_elbow: [0.64, 0.6], right_elbow: [0.36, 0.6] }
    : { left_wrist: [0.63, 0.75], right_wrist: [0.37, 0.75], left_elbow: [0.62, 0.58], right_elbow: [0.38, 0.58] };
  const pts: Record<string, [number, number]> = { nose: [0.5, 0.25], right_shoulder: [0.4, 0.4], left_shoulder: [0.6, 0.4], ...a };
  const landmarks: PoseFrame["landmarks"] = {};
  for (const [k, [x, y]] of Object.entries(pts)) landmarks[k as LandmarkName] = { x, y, score: 0.9 };
  return { timestamp: 0, landmarks, personDetected: true, sourceWidth: 1000, sourceHeight: 1000 };
}
const STILL: PatientScript = { ...COOPERATIVE, liftOn: "never" };
const started = (r: SimResult) => r.events.filter((e) => e.event === "started");
const ended = (r: SimResult, text: string) => r.events.find((e) => e.event === "ended" && e.text === text);

describe("the stop check on the conductor", () => {
  it("asks at once; arms kept crossed after hearing it end the session", () => {
    const g = new StopGoal();
    const r = simulate([g], STILL, { stop: () => ({ frame: body("crossed"), click: null }), maxMs: 30000 });
    expect(started(r).map((e) => e.text)).toEqual([STOP_ASK_LINE, STOP_END_LINE]);
    expect(started(r)[0].t).toBeLessThan(200);
    expect(g.answer).toMatchObject({ choice: "end", by: "arms" });
    // Only after the ask was heard, then CONFIRM_MS more.
    const askEnd = ended(r, STOP_ASK_LINE)!.t;
    expect(g.answer!.at).toBeGreaterThanOrEqual(askEnd + CONFIRM_MS);
    expect(g.answer!.at).toBeLessThan(askEnd + CONFIRM_MS + 500);
  });

  it("arms down after the ask carry on; putting them down during the ask decides nothing until it is heard", () => {
    const g = new StopGoal();
    const r = simulate([g], STILL, { stop: (t) => ({ frame: body(t < 1500 ? "crossed" : "down"), click: null }), maxMs: 30000 });
    expect(started(r).map((e) => e.text)).toEqual([STOP_ASK_LINE, STOP_CARRY_LINE]);
    expect(g.answer).toMatchObject({ choice: "carry", by: "arms" });
    expect(g.answer!.at).toBeGreaterThanOrEqual(ended(r, STOP_ASK_LINE)!.t + 1000);
  });

  it("the buttons answer it at any time", () => {
    const a = new StopGoal();
    simulate([a], STILL, { stop: (t) => ({ frame: body("crossed"), click: t >= 1000 ? "carry" : null }), maxMs: 30000 });
    expect(a.answer).toMatchObject({ choice: "carry", by: "button" });
    const b = new StopGoal();
    simulate([b], STILL, { stop: (t) => ({ frame: body("down"), click: t >= 800 ? "end" : null }), maxMs: 30000 });
    expect(b.answer).toMatchObject({ choice: "end", by: "button" });
  });

  it("out of view nothing is decided; she asks again every 20 s and holds the reps", () => {
    const g = new StopGoal();
    const holds: boolean[] = [];
    const r = simulate([{ id: g.id, priority: g.priority, done: () => g.done(), outcome: () => g.outcome(),
      step: (s) => { const m = g.step(s); holds.push(!!m?.holdReps); return m; } }], STILL,
      { stop: () => ({ frame: null, click: null }), maxMs: 45000 });
    expect(started(r).map((e) => e.text)).toEqual([STOP_ASK_LINE, STOP_RETRY_LINE, STOP_RETRY_LINE]);
    const at = started(r).map((e) => e.t);
    for (let i = 1; i < at.length; i++) expect(at[i] - at[i - 1]).toBeGreaterThanOrEqual(RETRY_MS);
    expect(g.done()).toBe(false);
    expect(holds.every(Boolean)).toBe(true);
    expect(g.outcome()).toBe("stop signal: not answered");
  });

  it("a possible fall is asked about first", () => {
    const stop = new StopGoal();
    const fall = new FallGoal({ kind: "down", at: 0, dropAt: 0, drop: 2 });
    const r = simulate([stop, fall], STILL, { fall: () => ({ frame: null, click: false }), stop: () => ({ frame: null, click: null }), maxMs: 3000 });
    expect(started(r)[0].text).toMatch(/^Are you all right/);
    expect(stop.view.since).toBe(0);
  });
});
