import { describe, expect, it } from "vitest";
import { AngleBias, GIVE_UP_MS, REACH_DONE_LINE, guideReachLift, REACH_DOWN_LINE, REACH_HOLD_LINE, REACH_THANKS_LINE, ReachCheck } from "@/lib/session/reachCheck";

const S = { off: { dx: 0.1, dy: -1.2 }, straight: true, elev3d: null as number | null };
/** Runs a metric path (per 33 ms frame); returns the lines said. */
function run(c: ReachCheck, path: number[], s = S, t0 = 0) {
  const said: string[] = [];
  path.forEach((m, k) => {
    const line = c.update(t0 + k * 33, m, { ...s, elev3d: s.elev3d === null ? null : m + 22 });
    if (line) said.push(line);
  });
  return said;
}
const seg = (a: number, b: number, ms: number) => Array.from({ length: Math.round(ms / 33) }, (_, i) => a + ((b - a) * i) / Math.round(ms / 33));

describe("ReachCheck (the range check before the first rep)", () => {
  it("asks, waits for the top, holds, asks to lower, and records the range", () => {
    const c = new ReachCheck({ side: "right", start: 55, target: 110, nowMs: 0 });
    const said = run(c, [...seg(30, 30, 2000), ...seg(30, 125, 1500), ...seg(125, 125, 3500), ...seg(125, 30, 1500), ...seg(30, 30, 500)], { ...S, elev3d: 0 });
    expect(said[0]).toMatch(/right arm.*as high as is comfortable/);
    // v0.28.6: asked to hold as the arm settles at the top, then to lower as the hold ends, in that order.
    expect(said.indexOf(REACH_HOLD_LINE)).toBeGreaterThan(0);
    expect(said.indexOf(REACH_DOWN_LINE)).toBeGreaterThan(said.indexOf(REACH_HOLD_LINE));
    expect(said[said.length - 1]).toBe(REACH_DONE_LINE);
    expect(c.stage).toBe("done");
    const r = c.result();
    expect(r.peak).toBeCloseTo(125, 0);
    expect(r.reached).toBe(true);
    expect(r.offsets.length).toBeGreaterThan(0);      // the hand was noted at the target
    expect(r.bias).toBeCloseTo(22, 0);                // 3D read 22° higher
  });

  it("the hold is asked for within a second of being steady at the top, and the lowering line is urgent", () => {
    const c = new ReachCheck({ side: "right", start: 55, target: 110, nowMs: 0 });
    let holdAt = -1, downAt = -1, topAt = -1, urgentDown = false;
    const path = [...seg(30, 30, 1000), ...seg(30, 120, 1000), ...seg(120, 120, 4000)];
    path.forEach((m, k) => {
      const t = k * 33;
      if (topAt < 0 && m >= 119.9) topAt = t;
      const line = c.update(t, m, S);
      if (line === REACH_HOLD_LINE) holdAt = t;
      if (line === REACH_DOWN_LINE) { downAt = t; urgentDown = c.urgent; }
    });
    expect(holdAt - topAt).toBeLessThan(1000);
    expect(downAt).toBeGreaterThan(holdAt);
    expect(urgentDown).toBe(true);
  });

  it("Leena leads the check: demonstrates before the lift, holds at the top, then lowers", () => {
    expect(guideReachLift("intro", 0)).toBe(0);
    expect(guideReachLift("intro", 2000)).toBe(1);            // demonstrating, at the top
    expect(guideReachLift("intro", 5000)).toBe(0);            // the pause
    expect(guideReachLift("intro", 5500 + 2000)).toBe(1);     // and again
    expect(guideReachLift("up", 0)).toBeGreaterThanOrEqual(0.6);
    expect(guideReachLift("hold", 1000)).toBe(1);
    expect(guideReachLift("down", 2000)).toBe(0);
    expect(guideReachLift("done", 0)).toBe(0);
  });

  it("already lowered: just thanks, no 'slowly down'", () => {
    const c = new ReachCheck({ side: "right", start: 55, target: 110, nowMs: 0 });
    // Seen again only once the arm is down (a tracking gap while it lowered).
    const said = run(c, [...seg(30, 30, 500), ...seg(30, 120, 1000), ...seg(40, 40, 500)]);
    expect(said).toContain(REACH_THANKS_LINE);
    expect(said).not.toContain(REACH_DOWN_LINE);
  });

  it("below the target: still thanks them (no failure), and says so gently", () => {
    const c = new ReachCheck({ side: "left", start: 55, target: 110, nowMs: 0 });
    const said = run(c, [...seg(30, 30, 500), ...seg(30, 95, 1500), ...seg(95, 95, 3500), ...seg(95, 30, 1500)]);
    expect(said[said.length - 1]).toMatch(/a little higher/);
    expect(c.result().reached).toBe(false);
    expect(c.result().offsets).toEqual([]);           // never at the target
  });

  it("lowering without holding still records the peak", () => {
    const c = new ReachCheck({ side: "right", start: 55, target: 110, nowMs: 0 });
    run(c, [...seg(30, 30, 500), ...seg(30, 115, 1000), ...seg(115, 30, 1000), ...seg(30, 30, 500)]);
    expect(c.stage).toBe("done");
    expect(c.result().peak).toBeGreaterThan(110);
  });

  it("no lift: reminds once, then carries on without it", () => {
    const c = new ReachCheck({ side: "right", start: 55, target: 110, nowMs: 0 });
    const said = run(c, seg(30, 30, GIVE_UP_MS + 1000));
    expect(said.length).toBe(3);
    expect(c.stage).toBe("done");
    expect(c.result().skipped).toBe("no_lift");
  });

  it("waits for silence before asking", () => {
    const c = new ReachCheck({ side: "right", start: 55, target: 110, nowMs: 0 });
    expect(c.update(0, 30, S, false)).toBeNull();
    expect(c.update(5000, 30, S, true)).toMatch(/as high as is comfortable/);
  });
});

describe("AngleBias", () => {
  it("is 0 until known, then the median gap, clamped", () => {
    const b = new AngleBias();
    expect(b.get()).toBe(0);
    for (let i = 0; i < 10; i++) b.add(100 + i, 122 + i, true);
    expect(b.get()).toBeCloseTo(22, 0);
    b.reset(); b.seed(60);
    expect(b.get()).toBe(35);
    b.reset(); for (let i = 0; i < 10; i++) b.add(60, 50, true); // below 70: ignored
    expect(b.get()).toBe(0);
  });

  it("records this arm's forward and straight readings near the top (v0.16.2)", () => {
    const c = new ReachCheck({ side: "right", start: 55, target: 110, nowMs: 0 });
    run(c, [...seg(30, 30, 500), ...seg(30, 125, 1500), ...seg(125, 125, 3500), ...seg(125, 30, 1500), ...seg(30, 30, 500)],
      { ...S, plane3d: 83, elbow3d: 162 } as typeof S);
    expect(c.result().forwardRef).toBe(83);
    expect(c.result().straightRef).toBe(162);
  });

  it("both arms, out to the side (v0.17.0): its own words, and each arm's readings", () => {
    const c = new ReachCheck({ side: "both", kind: "side", start: 55, target: 100, nowMs: 0 });
    const said = run(c, [...seg(30, 30, 500), ...seg(30, 115, 1500), ...seg(115, 115, 3500), ...seg(115, 30, 1500), ...seg(30, 30, 500)],
      { ...S, off: null, arms: { right: { plane: 95, elbow: 165 }, left: { plane: 88, elbow: 160 } } } as unknown as typeof S);
    expect(said[0]).toBe("Now a quick calibration, so I can learn how your arms move today and guide you properly. Watch me: lift both arms out to the sides, as high as is comfortable, and hold them there.");
    expect(c.result().refs).toEqual({ right: { plane: 95, elbow: 165 }, left: { plane: 88, elbow: 160 } });
  });

  it("out to the side: a forward lift is asked again, then not recorded (v0.19.1, run A-121F5771)", () => {
    const c = new ReachCheck({ side: "left", kind: "side", start: 45, target: 100, nowMs: 0 });
    const lift = [...seg(20, 20, 1500), ...seg(20, 150, 1500), ...seg(150, 150, 3500), ...seg(150, 20, 1500), ...seg(20, 20, 500)];
    const said: string[] = [];
    // The elbow only a third of an upper arm out to the side as the arm passes shoulder height: a forward raise.
    const feed = (path: number[], out: number, t0: number) => path.forEach((m, k) => {
      const l = c.update(t0 + k * 33, m, { ...S, abd: { left: { elev: Math.min(m, 100), out } } });
      if (l) said.push(l);
    });
    feed(lift, 0.35, 0);
    expect(said[said.length - 1]).toMatch(/forward lift\. Once more/);
    expect(c.stage).toBe("intro");
    feed(lift.slice(45), 0.35, 20000);
    expect(c.stage).toBe("done");
    expect(c.result().skipped).toBe("in_front");
    expect(c.result().peak).toBeNull();
  });

  it("out to the side, done right: recorded", () => {
    const c = new ReachCheck({ side: "left", kind: "side", start: 45, target: 100, nowMs: 0 });
    const lift = [...seg(20, 20, 1500), ...seg(20, 150, 1500), ...seg(150, 150, 3500), ...seg(150, 20, 1500), ...seg(20, 20, 500)];
    lift.forEach((m, k) => c.update(k * 33, m, { ...S, abd: { left: { elev: Math.min(m, 100), out: 0.9 } } }));
    expect(c.stage).toBe("done");
    expect(c.result().skipped).toBeNull();
    expect(c.result().peak).toBeCloseTo(150, 0);
  });
});

describe("v0.24.1: when the body scan plays", () => {
  it("atTop: only once the arm is up and steady (not while resting or lifting)", () => {
    const c = new ReachCheck({ side: "right", start: 55, target: 110, nowMs: 0 });
    run(c, seg(30, 30, 2000));
    expect(c.atTop).toBe(false);                         // asked, arm resting
    run(c, seg(30, 120, 900), S, 2000);
    expect(c.atTop).toBe(false);                         // still rising
    run(c, seg(120, 120, 1500), S, 2900);
    expect(c.atTop).toBe(true);                          // up and steady / holding
  });
});
