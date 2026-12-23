import { describe, it, expect } from "vitest";
import { RepCoach, HELD_REMIND_MS, heldPathLine } from "./repCoach";
import { Nudger } from "@/lib/coach/nudge";

// v0.149.0 (the run on 2026-12-22, 215 s: Arm Out held in front at 170°, 11 s without a word; the owner: "user lifts
// both arms or does wrong exercise … and keep holding it in a wrong position, leena keeps waiting").
const base = { target: 100, repTarget: 6, elbowBent: false, wrongPlane: null, side: "left" as const, movement: "side" as const, oppositeMetric: 10, startThreshold: 36 };

/** Runs the coach and the nudge as SessionRunner does; returns what is said, with the time. */
function play(frames: (t: number) => Parameters<RepCoach["update"]>[0] | null, ms: number) {
  const c = new RepCoach(), n = new Nudger(), said: string[] = [];
  for (let t = 0; t <= ms; t += 50) {
    const f = frames(t);
    if (!f) continue;
    const line = c.update(f);
    if (!line) continue;
    const how = n.decide(c.lastKind ?? "", { now: t, phase: f.phase, countedAt: -1e9 });
    if (how === "say") { said.push(`${(t / 1000).toFixed(1)} ${line}`); n.shakeOnSaid(c.lastKind ?? undefined, { now: t, phase: f.phase, countedAt: -1e9 }); }
    else if (how === "none") c.retract(c.lastKind);
  }
  return said;
}

describe("a wrong movement held is named, and named again while it is held", () => {
  it("Arm Out lifted in front and held: named within a second of the hold, reminded every 5 s, never silent for 11 s", () => {
    const said = play((t) => t < 1000 ? { ...base, nowMs: t, phase: "ready", metric: 10, repCount: 5, wrongPath: false }
      : { ...base, nowMs: t, phase: t < 2100 ? "holding" : "top", metric: 170, repCount: 5, wrongPath: true }, 12000);
    expect(said.length).toBe(3);
    expect(Number(said[0].split(" ")[0])).toBeLessThanOrEqual(2.0);
    expect(said[0]).toMatch(/in front of you/i);
    expect(said.slice(1).map((s) => s.slice(s.indexOf(" ") + 1))).toEqual([heldPathLine("side"), heldPathLine("side")]);
    const at = said.map((s) => Number(s.split(" ")[0]) * 1000);
    expect(at[1] - at[0]).toBeGreaterThanOrEqual(HELD_REMIND_MS);
  });

  it("both arms up on a one-arm exercise: the arm that moves is named while it is held, and again if it stays up", () => {
    const said = play((t) => t < 2000 ? { ...base, nowMs: t, phase: "ready", metric: 10, oppositeMetric: 10, repCount: 2, wrongPath: false }
      : { ...base, nowMs: t, phase: "holding", metric: 105, oppositeMetric: 100, repCount: 2, wrongPath: false }, 10000);
    expect(said[0]).toMatch(/^2\.\d Just your left arm\. Rest your right arm down\.$/);
    expect(said.length).toBe(2);
  });

  it("a finer form point (a bent elbow) still waits for the hold to end", () => {
    const n = new Nudger();
    expect(n.decide("straight", { now: 5000, phase: "holding", countedAt: -1e9 })).toBe("none");
    expect(n.decide("plane", { now: 5000, phase: "holding", countedAt: -1e9 })).toBe("say");
    expect(n.decide("otherUp", { now: 5000, phase: "holding", countedAt: -1e9 })).toBe("say");
  });
});
