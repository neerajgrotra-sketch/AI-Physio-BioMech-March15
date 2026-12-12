import { describe, expect, it } from "vitest";
import type { PoseFrame } from "@/lib/types/pose";
import { COOPERATIVE, simulate, type PatientScript, type SimResult } from "../simulator";
import { FALL_ASK_LINE, FALL_OK_LINE, FALL_RETRY_LINES, FallGoal, RETRY_MS } from "./fall";
import { RAISE_MS } from "@/lib/session/handRaise";

// After a possible fall: Leena asks, holds the reps, and carries on only once they answer, by a hand or the button.
const p = (x: number, y: number) => ({ x, y, score: 0.9 });
function person(hand: "up" | "down"): PoseFrame {
  const w = hand === "up" ? { e: p(0.58, 0.3), w: p(0.58, 0.18) } : { e: p(0.58, 0.55), w: p(0.58, 0.7) };
  return {
    timestamp: 0, personDetected: true, sourceWidth: 1280, sourceHeight: 720,
    landmarks: { nose: p(0.5, 0.3), left_shoulder: p(0.58, 0.4), right_shoulder: p(0.42, 0.4),
      left_elbow: w.e, left_wrist: w.w, right_elbow: p(0.42, 0.55), right_wrist: p(0.42, 0.7) } as PoseFrame["landmarks"],
  };
}
const STILL: PatientScript = { ...COOPERATIVE, liftOn: "never" };
const EVENT = { kind: "down" as const, at: 0, dropAt: 0, drop: 2.4 };
const started = (r: SimResult) => r.events.filter((e) => e.event === "started");
const logs = (r: SimResult) => r.moves.flatMap((m) => (m.ev.kind === "fall_log" ? [m.ev.text] : []));

describe("the fall check on the conductor", () => {
  it("asks at once, then a raised hand answers it and she thanks them", () => {
    const g = new FallGoal(EVENT);
    const r = simulate([g], STILL, { fall: (t) => ({ frame: person(t >= 7000 && t < 7000 + RAISE_MS + 500 ? "up" : "down"), click: false }) });
    expect(started(r).map((e) => e.text)).toEqual([FALL_ASK_LINE, FALL_OK_LINE]);
    expect(started(r)[0].t).toBeLessThan(200);
    expect(g.answer?.by).toBe("hand");
    expect(g.answer!.at).toBeGreaterThanOrEqual(7000 + RAISE_MS);
    expect(logs(r)[0]).toBe("asked: are you all right?");
    expect(logs(r)[1]).toMatch(/^answered okay \(hand\) after 8\.\d s$/);
    expect(r.log.some((l) => l.includes("goal fall_check reached: possible fall (down): answered okay by hand"))).toBe(true);
  });

  it("the I'm okay button answers it", () => {
    const g = new FallGoal(EVENT);
    simulate([g], STILL, { fall: (t) => ({ frame: null, click: t >= 9000 }) });
    expect(g.answer?.by).toBe("button");
  });

  it("holds the reps until answered", () => {
    const g = new FallGoal(EVENT);
    const holds: boolean[] = [];
    simulate([{ id: g.id, priority: g.priority, done: () => g.done(), outcome: () => g.outcome(),
      step: (s) => { const m = g.step(s); if (!g.done()) holds.push(!!m?.holdReps); return m; } }], STILL,
      { fall: (t) => ({ frame: null, click: t >= 12000 }) });
    expect(holds.length).toBeGreaterThan(100);
    expect(holds.every(Boolean)).toBe(true);
  });

  it("unanswered, she asks again every 20 s in other words, and never ends the session by herself", () => {
    const g = new FallGoal(EVENT);
    const r = simulate([g], STILL, { fall: () => ({ frame: person("down"), click: false }), maxMs: 75000 });
    const said = started(r).map((e) => e.text);
    expect(said).toEqual([FALL_ASK_LINE, FALL_RETRY_LINES[0], FALL_RETRY_LINES[1], FALL_RETRY_LINES[0]]);
    const at = started(r).map((e) => e.t);
    for (let i = 1; i < at.length; i++) expect(at[i] - at[i - 1]).toBeGreaterThanOrEqual(RETRY_MS);
    expect(g.done()).toBe(false);
    expect(g.outcome()).toBe("possible fall (down): not answered");
  });

  it("a hand already up when she asks still has to be held the full time", () => {
    const g = new FallGoal(EVENT);
    simulate([g], STILL, { fall: (t) => ({ frame: person(t < 500 ? "up" : "down"), click: false }), maxMs: 6000 });
    expect(g.done()).toBe(false);
  });

  it("goes first: a lower goal waits while it is open", () => {
    const g = new FallGoal(EVENT);
    let lowerSteps = 0;
    const lower = { id: "low", priority: 10, done: () => false, step: () => { lowerSteps++; return null; } };
    simulate([lower, g], STILL, { fall: (t) => ({ frame: null, click: t >= 5000 }), maxMs: 5000 });
    expect(lowerSteps).toBe(0);
  });
});
