import { describe, expect, it } from "vitest";
import { AngleBias, forwardVerdict, HEARD_MAX_MS, MAX_FAILS, REST_MS, GIVE_UP_MS, REACH_DONE_LINE, guideReachLift, REACH_DOWN_LINE, REACH_HOLD_LINE, ReachCheck } from "@/lib/session/reachCheck";

const S = { off: { dx: 0.1, dy: -1.2 }, straight: true, elev3d: null as number | null };
/** Runs a metric path (per 33 ms frame); returns the lines said (each said at once: a refusal is over as it is made). */
function run(c: ReachCheck, path: number[], s = S, t0 = 0) {
  const said: string[] = [];
  path.forEach((m, k) => {
    const line = c.update(t0 + k * 33, m, { ...s, elev3d: s.elev3d === null ? null : m + 22 });
    if (line) said.push(line);
    if (c.refusal) c.refusalSaid(c.refusalN);
  });
  return said;
}
const seg = (a: number, b: number, ms: number) => Array.from({ length: Math.round(ms / 33) }, (_, i) => a + ((b - a) * i) / Math.round(ms / 33));

describe("ReachCheck (the range check before the first rep)", () => {
  it("asks, waits for the top, holds, asks to lower, and records the range", () => {
    const c = new ReachCheck({ side: "right", start: 55, target: 110, nowMs: 0, rest: false });
    const said = run(c, [...seg(30, 30, 2000), ...seg(30, 125, 1500), ...seg(125, 125, 3500), ...seg(125, 30, 1500), ...seg(30, 30, 500)], { ...S, elev3d: 0 });
    expect(said[0]).toMatch(/quick calibration.*isn't counted.*right arm/);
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
    const c = new ReachCheck({ side: "right", start: 55, target: 110, nowMs: 0, rest: false });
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

  it("Leena leads the check: arms down while she explains, one demonstration, up while she asks, then lowers", () => {
    expect(guideReachLift("intro", 2000, "wait")).toBe(0);
    expect(guideReachLift("intro", 2000, "explain")).toBe(0);    // v0.44.4: not raising her arms while she explains
    expect(guideReachLift("intro", 2000, "demo")).toBe(1);       // demonstrating, at the top
    expect(guideReachLift("intro", 4800, "demo")).toBe(0);       // once, then down
    expect(guideReachLift("intro", 7500, "demo")).toBe(0);       // not again
    expect(guideReachLift("intro", 0, "invite")).toBe(0);
    expect(guideReachLift("intro", 2000, "invite")).toBe(1);     // up and held while she asks
    expect(guideReachLift("up", 0)).toBeGreaterThanOrEqual(0.6);
    expect(guideReachLift("hold", 1000)).toBe(1);
    expect(guideReachLift("down", 2000)).toBe(0);
    expect(guideReachLift("done", 0)).toBe(0);
  });

  it("v0.44.4: explain, then 'watch me', then the ask, each only once the last line has been said", () => {
    const c = new ReachCheck({ side: "both", start: 63, target: 110, nowMs: 0, rest: false });
    const said: string[] = [];
    let busyUntil = 0;
    // Each line takes 4 s to say; the check is fed `canSpeak` like the session screen does.
    for (let t = 0; t < 30000; t += 33) {
      const l = c.update(t, 39, S, t >= busyUntil);
      if (l) { said.push(l); busyUntil = t + 4000; }
      if (said.length === 1) expect(c.guideLift(t)).toBe(0); // arms down the whole time she explains
    }
    expect(said[0]).toMatch(/^Before we start the exercises, a quick calibration\. It isn't counted\./);
    expect(said[1]).toBe("Watch me first.");
    expect(said[2]).toMatch(/^Now you\. Lift both arms forward, as high as is comfortable, and hold it there\.$/);
    expect(c.introStep).toBe("invite");
  });

  it("v0.44.4 (run A-6853436F): 'slowly down' only while the arm is up; the thanks once it is down", () => {
    const c = new ReachCheck({ side: "both", start: 63, target: 110, nowMs: 0, rest: false });
    const at: Record<string, number> = {};
    const path = [...seg(39, 39, 1000), ...seg(39, 124, 1000), ...seg(124, 124, 3200), ...seg(124, 120, 600), ...seg(120, 45, 900), ...seg(45, 40, 3000)];
    path.forEach((m, k) => { const l = c.update(k * 33, m, S); if (l && !(l in at)) at[l] = k * 33; });
    const downAt = at[REACH_DOWN_LINE], doneAt = at[REACH_DONE_LINE];
    expect(downAt).toBeGreaterThan(at[REACH_HOLD_LINE]);
    expect(path[Math.round(downAt / 33)]).toBeGreaterThan(110);  // said while the arm was still up
    expect(path[Math.round(doneAt / 33)]).toBeLessThan(63);      // thanks only once it was down
  });

  it("already lowering by themselves: no 'slowly down', just the thanks once down", () => {
    const c = new ReachCheck({ side: "right", start: 55, target: 110, nowMs: 0, rest: false });
    // Up, still for a moment (under the hold), then back down by themselves.
    const said = run(c, [...seg(30, 30, 500), ...seg(30, 120, 1000), ...seg(120, 120, 900), ...seg(120, 30, 800), ...seg(30, 30, 500)]);
    expect(said).not.toContain(REACH_DOWN_LINE);
    expect(said[said.length - 1]).toBe(REACH_DONE_LINE);
  });

  it("below the target: still thanks them (no failure), and says so gently", () => {
    const c = new ReachCheck({ side: "left", start: 55, target: 110, nowMs: 0, rest: false });
    const said = run(c, [...seg(30, 30, 500), ...seg(30, 95, 1500), ...seg(95, 95, 3500), ...seg(95, 30, 1500)]);
    expect(said[said.length - 1]).toMatch(/a little higher/);
    expect(c.result().reached).toBe(false);
    expect(c.result().offsets).toEqual([]);           // never at the target
  });

  it("v0.63.2: up and straight down again is asked once more, slowly; a second swing records nothing", () => {
    const c = new ReachCheck({ side: "right", start: 55, target: 110, nowMs: 0, rest: false });
    const swing = [...seg(30, 115, 1000), ...seg(115, 30, 1000), ...seg(30, 30, 500)];
    const said = run(c, [...seg(30, 30, 500), ...swing]);
    expect(said[said.length - 1]).toMatch(/too? quick|bit quick.*hold it still/);
    expect(c.stage).toBe("intro");
    const said2 = run(c, swing, S, 2000 + 33 * 76);
    expect(said2[said2.length - 1]).toMatch(/couldn't get a steady reading/);
    expect(c.stage).toBe("done");
    expect(c.result().skipped).toBe("unsteady");
    expect(c.result().peak).toBeNull();
  });

  it("v0.63.2 (run A-C6F01AAD): shaking the arm about is never taken as the range", () => {
    const c = new ReachCheck({ side: "left", start: 35, target: 100, nowMs: 0, rest: false, kind: "side", brief: true });
    // Fast swings between 15° and 60-70°, two a second, for 8 s.
    const shake = Array.from({ length: 240 }, (_, k) => 40 + 25 * Math.sin((k * 33 / 1000) * 2 * Math.PI * 2) + (k % 7));
    const said = run(c, [...seg(15, 15, 1200), ...shake, ...seg(15, 15, 3000)]);
    expect(said.some((l) => /bit quick/.test(l))).toBe(true);
    expect(c.stage).toBe("done");
    expect(c.result().skipped).toBe("unsteady");
    expect(c.result().peak).toBeNull();
  });

  it("v0.63.2: a lift while she is still explaining isn't taken; one held after the ask is", () => {
    const c = new ReachCheck({ side: "right", start: 55, target: 110, nowMs: 0, rest: false });
    const said: string[] = [];
    // The explanation is still being said (canSpeak false) while the arm goes up and down.
    [...seg(30, 30, 500), ...seg(30, 115, 1500), ...seg(115, 115, 1500), ...seg(115, 30, 1500)].forEach((m, k) => {
      const line = c.update(k * 33, m, { ...S }, k === 0);
      if (line) said.push(line);
    });
    expect(said).toHaveLength(1); // only the explanation
    expect(c.stage).toBe("intro");
    expect(c.introStep).toBe("explain");
  });

  it("no lift: reminds once, then carries on without it", () => {
    const c = new ReachCheck({ side: "right", start: 55, target: 110, nowMs: 0, rest: false });
    const said = run(c, seg(30, 30, GIVE_UP_MS + 10000));
    expect(said.length).toBe(5);                  // explain, watch me, the ask, a reminder, carry on
    expect(said[3]).toMatch(/Whenever you're ready/);
    expect(c.stage).toBe("done");
    expect(c.result().skipped).toBe("no_lift");
  });

  it("waits for silence before asking", () => {
    const c = new ReachCheck({ side: "right", start: 55, target: 110, nowMs: 0, rest: false });
    expect(c.update(0, 30, S, false)).toBeNull();
    expect(c.update(5000, 30, S, true)).toMatch(/quick calibration/);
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
    const c = new ReachCheck({ side: "right", start: 55, target: 110, nowMs: 0, rest: false });
    run(c, [...seg(30, 30, 500), ...seg(30, 125, 1500), ...seg(125, 125, 3500), ...seg(125, 30, 1500), ...seg(30, 30, 500)],
      { ...S, plane3d: 45, elbow3d: 162 } as typeof S);
    expect(c.result().forwardRef).toBe(45);
    expect(c.result().straightRef).toBe(162);
  });

  it("both arms, out to the side (v0.17.0): its own words, and each arm's readings", () => {
    const c = new ReachCheck({ side: "both", kind: "side", start: 55, target: 100, nowMs: 0, rest: false });
    const said = run(c, [...seg(30, 30, 7000), ...seg(30, 115, 1500), ...seg(115, 115, 3500), ...seg(115, 30, 1500), ...seg(30, 30, 500)],
      { ...S, off: null, arms: { right: { plane: 95, elbow: 165 }, left: { plane: 88, elbow: 160 } } } as unknown as typeof S);
    expect(said).toContain("Now you. Lift both arms out to the sides, as high as is comfortable, and hold it there.");
    expect(c.result().refs).toEqual({ right: { plane: 95, elbow: 165 }, left: { plane: 88, elbow: 160 } });
  });

  it("out to the side: a forward lift is asked again, then not recorded (v0.19.1, run A-121F5771)", () => {
    const c = new ReachCheck({ side: "left", kind: "side", start: 45, target: 100, nowMs: 0, rest: false });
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
    const c = new ReachCheck({ side: "left", kind: "side", start: 45, target: 100, nowMs: 0, rest: false });
    const lift = [...seg(20, 20, 1500), ...seg(20, 150, 1500), ...seg(150, 150, 3500), ...seg(150, 20, 1500), ...seg(20, 20, 500)];
    lift.forEach((m, k) => c.update(k * 33, m, { ...S, abd: { left: { elev: Math.min(m, 100), out: 0.9 } } }));
    expect(c.stage).toBe("done");
    expect(c.result().skipped).toBeNull();
    expect(c.result().peak).toBeCloseTo(150, 0);
  });
});

describe("v0.24.1: when the body scan plays", () => {
  it("atTop: only once the arm is up and steady (not while resting or lifting)", () => {
    const c = new ReachCheck({ side: "right", start: 55, target: 110, nowMs: 0, rest: false });
    run(c, seg(30, 30, 2000));
    expect(c.atTop).toBe(false);                         // asked, arm resting
    run(c, seg(30, 120, 900), S, 2000);
    expect(c.atTop).toBe(false);                         // still rising
    run(c, seg(120, 120, 1500), S, 2900);
    expect(c.atTop).toBe(true);                          // up and steady / holding
  });
});

describe("v0.55.0: each arm on its own (station set-up)", () => {
  /** Feeds the check like the session screen: each line takes `sayMs` to be said. */
  function talk(c: ReachCheck, path: number[], sayMs = 2500) {
    const said: string[] = [];
    let busy = 0;
    path.forEach((m, k) => {
      const t = k * 33;
      const l = c.update(t, m, S, t >= busy);
      if (l) { said.push(l); busy = t + sayMs; }
    });
    return said;
  }

  it("the second arm is asked for at once, briefly, without the explanation or the demonstration", () => {
    const c = new ReachCheck({ side: "left", kind: "side", start: 46, target: 100, nowMs: 0, rest: false, brief: true });
    const said = talk(c, seg(25, 25, 2000));
    expect(said).toEqual(["Now your left arm. Lift it out to the side, as high as is comfortable, and hold it there."]);
    expect(c.introStep).toBe("invite");
  });

  it("the lift line comes from where this arm rests, not the exercise arm's start line (run A-E3B09505)", () => {
    // The exercise's start line (46°) came from the other arm. Resting at 20° it still serves (within 35° of the rest);
    // a hand resting on the desk at 55° needs its own line, or it reads as lifted.
    const c = new ReachCheck({ side: "left", start: 46, target: 110, nowMs: 0, rest: false, brief: true });
    talk(c, seg(20, 20, 1500));
    expect(c.rest).toBeCloseTo(20, 0);
    expect(c.start).toBe(46);
    const hi = new ReachCheck({ side: "left", start: 46, target: 110, nowMs: 0, rest: false, brief: true });
    talk(hi, seg(55, 55, 1500)); // a hand resting on the desk
    expect(hi.start).toBe(75);   // 55 + 20: the start line from the other arm is too low for this one
  });

  it("a small lift is asked for once more, then taken as today's range, said out loud", () => {
    const c = new ReachCheck({ side: "right", start: 50, target: 110, nowMs: 0, rest: false, brief: true });
    const small = [...seg(25, 25, 1500), ...seg(25, 58, 600), ...seg(58, 58, 600), ...seg(58, 25, 600), ...seg(25, 25, 3000)];
    const said = talk(c, [...small, ...small]);
    expect(said[1]).toMatch(/^That was only a small lift\. Once more, if you can: lift your right arm forward/);
    expect(said[said.length - 1]).toMatch(/comfortable range today/);
    expect(c.stage).toBe("done");
    const r = c.result();
    expect(r.small).toBe(true);
    expect(r.skipped).toBeNull();
    expect(r.peak).toBeCloseTo(58, 0);
  });

  it("no lift at all says so, and that the usual settings are used", () => {
    const c = new ReachCheck({ side: "left", start: 50, target: 110, nowMs: 0, rest: false, brief: true });
    const said = talk(c, seg(25, 25, GIVE_UP_MS + 3000));
    expect(said[said.length - 1]).toBe("I didn't see your left arm lift, so I'll use the usual settings for now.");
    expect(c.result().skipped).toBe("no_lift");
  });
});

describe("v0.71.0: calibration with rules (run A-8A613FCB)", () => {
  type Frame = { m: number; other?: number; out?: number | null; plane?: number | null; straight?: boolean; ready?: boolean; elbow?: number };
  /** Feeds frames like the screen; each line takes `sayMs` (a refusal's is over then: `refusalSaid`, as the voice's
   *  onDone). Returns the lines with their kind. */
  function play(c: ReachCheck, frames: Frame[], sayMs: number | ((kind: string | null) => number) = 1500, t0 = 0) {
    const said: Array<{ text: string; kind: string | null; correction: boolean; t: number }> = [];
    let busy = t0;
    let heard: { n: number; at: number } | null = null;
    frames.forEach((f, k) => {
      const t = t0 + k * 33;
      if (heard && t >= heard.at) { c.refusalSaid(heard.n); heard = null; }
      const line = c.update(t, f.m, {
        off: null, straight: f.straight ?? true, elev3d: null, plane3d: f.plane ?? null, elbow3d: f.elbow ?? null, other: f.other ?? 20,
        abd: { right: { elev: f.m, out: f.out ?? null }, left: { elev: f.other ?? 20, out: null } }, baselineReady: f.ready,
      }, t >= busy);
      if (line) { said.push({ text: line, kind: c.lastLine, correction: c.correction, t }); busy = t + (typeof sayMs === "number" ? sayMs : sayMs(c.lastLine)); }
      if (c.refusal) heard = { n: c.refusalN, at: busy };
    });
    return said;
  }
  const hold = (m: number, ms: number, x: Partial<Frame> = {}): Frame[] => Array.from({ length: Math.round(ms / 33) }, () => ({ m, ...x }));
  const ramp = (a: number, b: number, ms: number, x: Partial<Frame> = {}): Frame[] =>
    Array.from({ length: Math.round(ms / 33) }, (_, i) => ({ m: a + ((b - a) * i) / Math.round(ms / 33), ...x }));
  /** Rest still, then through the explanation, the rest step and "watch me", to the point a lift counts. */
  const toLift = (rest = 20): Frame[] => hold(rest, 2000 + REST_MS + 2500);
  const goodLift = (x: Partial<Frame> = {}): Frame[] => [...ramp(20, 120, 1200, x), ...hold(120, 3200, x), ...ramp(120, 20, 1200, x), ...hold(20, 800, x)];

  it("asks them to rest and keep still first; the lift waits for it, and the rest is recorded", () => {
    const c = new ReachCheck({ side: "right", start: 50, target: 110, nowMs: 0 });
    const fidget = Array.from({ length: 150 }, (_, k): Frame => ({ m: 20 + (k % 20), other: 20 }));
    const said = play(c, [...hold(20, 2000), ...fidget, ...hold(22, REST_MS + 1500), ...goodLift()]);
    expect(said[1].kind).toBe("rest");
    expect(said[1].text).toMatch(/rest both arms the way you'll rest them between lifts/);
    expect(said.map((l) => l.text)).toContain("Watch me first.");
    expect(c.result().restStep).toMatchObject({ still: true });
    expect(c.result().restStep!.arm).toBeCloseTo(22, 0);
    expect(c.stage).toBe("done");
    expect(c.result().attempts.map((a) => a.outcome)).toEqual(["ok"]);
    expect(c.result().lowered).toBe("fully");
  });

  it("v0.93.1 (run A-635414C9): a still arm read with the camera's frame-to-frame jitter counts as still", () => {
    const c = new ReachCheck({ side: "right", start: 50, target: 110, nowMs: 0 });
    // 20-24° with a 30° flicker every 20th frame: the full spread (10°) used to fail the 6° band every time.
    const jitter = Array.from({ length: 200 }, (_, k): Frame => ({ m: k % 20 === 7 ? 30 : 20 + (k % 5), other: 25 + (k % 3) }));
    play(c, [...hold(20, 2000), ...jitter]);
    expect(c.introStep).not.toBe("rest");
    expect(c.result().restStep).toMatchObject({ still: true });
  });

  it("the rest step waits for the resting baseline, and counts restarts while they move", () => {
    const c = new ReachCheck({ side: "right", start: 50, target: 110, nowMs: 0 });
    play(c, [...hold(20, 2000), ...hold(20, REST_MS + 1000, { ready: false })]);
    expect(c.introStep).toBe("rest");
    const before = c.restRestarts;
    play(c, Array.from({ length: 30 }, (_, k): Frame => ({ m: 20 + (k % 2) * 15, ready: false })), 1500, 6000);
    expect(c.restRestarts).toBeGreaterThan(before);
  });

  it("v0.114.0 (run A-880C2AA6): resting with a hand up by the face, the nag asks for the hands down", () => {
    const c = new ReachCheck({ side: "left", start: 47, target: 110, nowMs: 0, kind: "forward" });
    // The arm at 55-75° (never still), the elbow at 50° (the hand at the chin).
    const chin = Array.from({ length: 400 }, (_, k): Frame => ({ m: 55 + (k % 20), other: 10, elbow: 50, straight: false }));
    const said = play(c, [...hold(20, 2000, { elbow: 140 }), ...chin]);
    expect(said.find((l) => l.kind === "still")?.text).toBe("Rest your hands down, on your lap or by your sides, not up by your face.");
    expect(c.handUpNags).toBe(1);
    // A hand on the lap (an open elbow) that won't keep still gets the usual "keep still".
    const c2 = new ReachCheck({ side: "left", start: 47, target: 110, nowMs: 0, kind: "forward" });
    const lap = Array.from({ length: 400 }, (_, k): Frame => ({ m: 30 + (k % 20), other: 10, elbow: 120 }));
    expect(play(c2, [...hold(20, 2000), ...lap]).find((l) => l.kind === "still")?.text).toBe("Keep your arms still for a moment, please.");
    expect(c2.handUpNags).toBe(0);
  });

  it("v0.117.0 (run A-22AEC991): a hand brought up to the chin (a small lift, elbow bent) is refused as bent, not taken as the range", () => {
    const chinLift = (x: Partial<Frame>): Frame[] => [...ramp(33, 56, 700, x), ...hold(56, 1200, x), ...ramp(56, 25, 600, x), ...hold(25, 1500)];
    const c = new ReachCheck({ side: "left", start: 48, target: 110, nowMs: 0, kind: "forward" });
    const said = play(c, [...toLift(25), ...hold(25, 4000), ...chinLift({ straight: false, elbow: 95 })]);
    expect(said.find((l) => l.correction)?.text).toBe("Keep your arm straight, all the way up, like me. Lower it, and lift again with a straight arm.");
    expect(c.result().attempts[0].outcome).toBe("bent");
    expect(c.result().small).toBe(false);
    // The same small lift with a straight arm is still a small lift (asked once more).
    const c2 = new ReachCheck({ side: "left", start: 48, target: 110, nowMs: 0, kind: "forward" });
    const said2 = play(c2, [...toLift(25), ...hold(25, 4000), ...chinLift({ elbow: 160 })]);
    expect(said2[said2.length - 1].text).toMatch(/^That was only a small lift/);
  });

  it("the wrong arm is a correction, said at once, and the lift is asked again", () => {
    const c = new ReachCheck({ side: "right", start: 50, target: 110, nowMs: 0 });
    const wrong = [...hold(20, 300, { other: 20 }), ...ramp(20, 20, 900, { other: 100 })];
    const said = play(c, [...toLift(), ...wrong]);
    const last = said[said.length - 1];
    expect(last.text).toBe("That's your left arm. Rest it down, and lift your right arm, like me.");
    expect(last.correction).toBe(true);
    expect(c.result().attempts[0].outcome).toBe("wrong_arm");
    expect(c.stage).toBe("intro");
  });

  describe("v0.113.0 (run A-AF4BADA2): no second refusal before the first has been said and the arms are down", () => {
    const up = (ms: number): Frame[] => hold(20, ms, { other: 110 });
    /** Every line 1.5 s, the refusal's `ms` (said late, behind another line, or long). */
    const slow = (ms: number) => (kind: string | null) => (kind === "correction" ? ms : 1500);
    const down = (ms: number): Frame[] => hold(20, ms, { other: 20 });
    it("the wrong arm down and up again while the correction is still being said is not refused again", () => {
      const c = new ReachCheck({ side: "left", start: 47, target: 100, nowMs: 0, kind: "side", brief: true });
      // That run: refused, the right arm down for ~2 s and up again 4.4 s later, the correction 1.5 s into being said.
      const said = play(c, [...toLift(), ...up(900), ...up(1500), ...down(2000), ...up(1500)], slow(6000));
      expect(said.filter((l) => l.correction)).toHaveLength(1);
      expect(c.failCount).toBe(1);
      expect(c.stage).toBe("intro");
      expect(c.refusing).toBe(true);
    });
    it("once it has been said, the wrong arm still up from before is not refused again; down and up again is", () => {
      const c = new ReachCheck({ side: "left", start: 47, target: 100, nowMs: 0, kind: "side", brief: true });
      const frames = [...toLift(), ...up(900), ...up(4000)];
      play(c, frames, 1500);
      expect(c.failCount).toBe(1);             // said 2.5 s ago, the arm never came down
      expect(c.refusing).toBe(true);
      const t1 = frames.length * 33;
      const said = play(c, [...down(1000), ...up(1500)], 1500, t1);
      expect(c.failCount).toBe(2);
      expect(c.stage).toBe("done");
      expect(said[said.length - 1].text).toMatch(/standard settings/);
      expect(c.result().attempts.map((a) => a.outcome)).toEqual(["wrong_arm", "wrong_arm"]);
    });
    it("the right lift while the correction is being said is still taken", () => {
      const c = new ReachCheck({ side: "left", start: 47, target: 100, nowMs: 0, kind: "side", brief: true });
      play(c, [...toLift(), ...up(900), ...down(800), ...goodLift(), ...hold(20, 500)], slow(8000));
      expect(c.stage).toBe("done");
      expect(c.result().skipped).toBeNull();
      expect(c.result().attempts.map((a) => a.outcome)).toEqual(["wrong_arm", "ok"]);
    });
    it("a lift breaking a rule while the correction is being said counts for nothing, silently, and is never learned", () => {
      const c = new ReachCheck({ side: "right", start: 50, target: 110, nowMs: 0 });
      const side = goodLift({ out: 0.9, plane: 92 });
      const said = play(c, [...toLift(), ...side, ...side], slow(20000));
      expect(said.filter((l) => l.correction)).toHaveLength(1);
      expect(c.failCount).toBe(1);
      expect(c.stage).toBe("intro");
      expect(c.result().peak).toBeNull();
    });
    it("without word from the voice, the refusal's line counts as over after HEARD_MAX_MS", () => {
      const c = new ReachCheck({ side: "left", start: 47, target: 100, nowMs: 0, kind: "side", brief: true });
      const frames = [...toLift(), ...up(900)];
      frames.forEach((f, k) => c.update(k * 33, f.m, { off: null, straight: true, elev3d: null, other: f.other ?? 20 }, true));
      expect(c.failCount).toBe(1);
      const t1 = frames.length * 33 + HEARD_MAX_MS;
      [...down(500), ...up(900)].forEach((f, k) => c.update(t1 + k * 33, f.m, { off: null, straight: true, elev3d: null, other: f.other ?? 20 }, true));
      expect(c.failCount).toBe(2);
    });
  });

  it("a forward check lifted out to the side is refused at once (both the share and the plane say side)", () => {
    const c = new ReachCheck({ side: "right", start: 50, target: 110, nowMs: 0 });
    const said = play(c, [...toLift(), ...goodLift({ out: 0.9, plane: 92 })]);
    expect(said.some((l) => /went out to the side/.test(l.text) && l.correction)).toBe(true);
    expect(c.result().attempts[0].outcome).toBe("sideways");
    // A forward raise whose share reads high but the plane forward is still forward.
    expect(forwardVerdict(Array(6).fill({ out: 0.7, plane: 40 }))).toBe("forward");
    expect(forwardVerdict(Array(6).fill({ out: 0.9, plane: 92 }))).toBe("side");
    expect(forwardVerdict(Array(6).fill({ out: null, plane: 92 }))).toBe("side");
  });

  it("a bent elbow at the top is refused", () => {
    const c = new ReachCheck({ side: "right", start: 50, target: 110, nowMs: 0 });
    const said = play(c, [...toLift(), ...goodLift({ straight: false })]);
    expect(said.some((l) => /Keep your arm straight/.test(l.text))).toBe(true);
    expect(c.result().attempts[0].outcome).toBe("bent");
  });

  it(`after ${MAX_FAILS} broken rules: the standard settings, and nothing learned`, () => {
    const c = new ReachCheck({ side: "right", start: 50, target: 110, nowMs: 0 });
    const side = goodLift({ out: 0.9, plane: 92 });
    const said = play(c, [...toLift(), ...side, ...side, ...hold(20, 1000)]);
    expect(said[said.length - 1].text).toMatch(/standard settings/);
    const r = c.result();
    expect(c.stage).toBe("done");
    expect(r.skipped).toBe("sideways");
    expect(r.peak).toBeNull();
    expect(r.forwardRef).toBeNull();
    expect(r.refs).toEqual({});
    expect(r.attempts.map((a) => a.outcome)).toEqual(["sideways", "sideways"]);
  });

  it("a good lift after a correction is learned, with the refused one kept for the physio", () => {
    const c = new ReachCheck({ side: "right", start: 50, target: 110, nowMs: 0 });
    play(c, [...toLift(), ...goodLift({ straight: false }), ...hold(20, 2000), ...goodLift({ plane: 45 }), ...hold(20, 500)]);
    const r = c.result();
    expect(c.stage).toBe("done");
    expect(r.skipped).toBeNull();
    expect(r.peak).toBeCloseTo(120, 0);
    expect(r.attempts.map((a) => a.outcome)).toEqual(["bent", "ok"]);
  });

  it("never keeps a forward reference that reads out to the side (run A-8A613FCB: 93°)", () => {
    const c = new ReachCheck({ side: "right", start: 50, target: 110, nowMs: 0, rest: false });
    // Only the plane is known high near the top (not through mid-range, so the lift itself isn't judged sideways).
    const frames: Frame[] = [...hold(20, 7500), ...ramp(20, 120, 1200), ...hold(120, 3200, { plane: 93 }), ...ramp(120, 20, 1200), ...hold(20, 800)];
    play(c, frames);
    const r = c.result();
    expect(r.forwardRef).toBeNull();
    expect(r.refs.right?.plane ?? null).toBeNull();
    expect(r.refsRejected).toMatch(/reads out to the side/);
  });

  describe("v0.94.0: moves after Leena's look at a stuck check", () => {
    const fidget = (ms: number): Frame[] => Array.from({ length: Math.round(ms / 33) }, (_, k) => ({ m: 20 + (k % 20), other: 20 + (k % 7) * 2 }));
    it("accept_rest: a rest step that never keeps still ends with the arms where they are, marked accepted", () => {
      const c = new ReachCheck({ side: "right", start: 50, target: 110, nowMs: 0 });
      play(c, [...hold(20, 2000), ...fidget(9000)]);
      expect(c.inRestStep).toBe(true);
      expect(c.restNagCount).toBeGreaterThanOrEqual(1);
      expect(c.act("accept_rest")).toBe(true);
      const said = play(c, fidget(500), 1500, 11000);
      expect(said.map((l) => l.text)).toContain("Watch me first.");
      expect(c.inRestStep).toBe(false);
      expect(c.result().restStep).toMatchObject({ still: false, accepted: true });
    });
    it("accept_rest is refused outside the rest step", () => {
      const c = new ReachCheck({ side: "right", start: 50, target: 110, nowMs: 0, rest: false });
      expect(c.act("accept_rest")).toBe(false);
    });
    it("standard: after one refused lift, the check ends with the usual settings, skipped 'stuck'", () => {
      const c = new ReachCheck({ side: "right", start: 50, target: 110, nowMs: 0 });
      play(c, [...toLift(), ...goodLift({ straight: false })]);
      expect(c.failCount).toBe(1);
      expect(c.act("standard")).toBe(true);
      const said = play(c, hold(20, 300), 1500, 20000);
      expect(said[0].text).toMatch(/standard settings/);
      expect(c.stage).toBe("done");
      expect(c.result().skipped).toBe("stuck");
      expect(c.result().refs).toEqual({});
      expect(c.act("standard")).toBe(false);
    });
    it("v0.99.0: the start budget ran out: the check ends with the usual settings, recorded as time", () => {
      const c = new ReachCheck({ side: "right", start: 50, target: 110, nowMs: 0 });
      play(c, toLift());
      expect(c.timeUp()).toBe(true);
      const said = play(c, hold(20, 300), 1500, 20000);
      expect(said[0].text).toMatch(/standard settings/);
      expect(c.stage).toBe("done");
      expect(c.result().skipped).toBe("time");
      expect(c.timeUp()).toBe(false);
    });
    it("show_again: back to her demonstration, then a good lift is learned", () => {
      const c = new ReachCheck({ side: "right", start: 50, target: 110, nowMs: 0 });
      play(c, [...toLift(), ...goodLift({ straight: false })]);
      expect(c.act("show_again")).toBe(true);
      const said = play(c, [...hold(20, 3500), ...goodLift({ plane: 45 }), ...hold(20, 500)], 1500, 20000);
      expect(said[0].text).toBe("Let me show you once more. Watch me first.");
      expect(c.stage).toBe("done");
      expect(c.result().skipped).toBeNull();
      expect(c.result().attempts.map((a) => a.outcome)).toEqual(["bent", "ok"]);
    });
  });

  it("not lowered all the way: asked once, then recorded as not fully", () => {
    const c = new ReachCheck({ side: "right", start: 50, target: 110, nowMs: 0 });
    const said = play(c, [...toLift(), ...ramp(20, 120, 1200), ...hold(120, 3200), ...ramp(120, 60, 800), ...hold(60, 16000)]);
    expect(said.some((l) => l.kind === "lower")).toBe(true);
    expect(c.stage).toBe("done");
    expect(c.result().lowered).toBe("not_fully");
  });

  describe("v0.73.1: run A-CE8C439D (seated, hands on the lap at about 47°)", () => {
    /** The arms hang a moment (0-10°), then rest on the lap (47-49°, the odd glitch frame), through the rest step. */
    const lapRest = (): Frame[] => [
      ...hold(47, 1500, { other: 48 }), ...hold(4, 700, { other: 6 }), ...hold(47, 1500, { other: 48 }),
      ...Array.from({ length: 700 }, (_, k): Frame => ({ m: k % 90 === 45 ? 43.6 : 47 + (k % 3), other: 48 + (k % 4) })),
    ];
    const lift = (a: number, b: number, ms: number, other = 48) => ramp(a, b, ms, { other });

    it("takes the rest from the lap, not from the moment the arms hung, and a resting arm is no lift", () => {
      const c = new ReachCheck({ side: "right", start: 51.8, target: 110, nowMs: 0 });
      const said = play(c, lapRest());
      expect(c.result().restStep!.arm).toBeGreaterThan(44);
      expect(c.result().restStep!.other).toBeGreaterThan(44);
      expect(c.result().restStep!.still).toBe(true);
      expect(said.some((l) => l.correction)).toBe(false);
      expect(c.result().attempts).toEqual([]);
    });

    it("the left arm lifted is called out; after it comes down the right arm's lift is learned", () => {
      const c = new ReachCheck({ side: "right", start: 51.8, target: 110, nowMs: 0 });
      // As in the run: the arms hang a while during the explanation, then the rest step never reads still.
      const fidget = Array.from({ length: 640 }, (_, k): Frame => ({ m: 42 + (k % 30) / 3, other: 44 + (k % 26) / 3 }));
      play(c, [...hold(4, 2000, { other: 6 }), ...fidget]);
      expect(c.result().restStep!.still).toBe(false);
      const frames: Frame[] = [
        ...hold(47, 2000), ...ramp(47, 47, 1500, { other: 110 }),               // the left arm instead
        ...hold(47, 2500, { other: 48 }),                                        // down again
        ...lift(47, 118, 1200), ...hold(118, 3200, { other: 48 }), ...lift(118, 47, 1200), ...hold(47, 1000, { other: 48 }),
      ];
      const said = play(c, frames, 1500, 700 * 33);
      expect(said.some((l) => l.correction && /left arm/.test(l.text))).toBe(true);
      expect(c.stage).toBe("done");
      expect(c.result().skipped).toBeNull();
      expect(c.result().peak).toBeGreaterThan(110);
      expect(c.result().attempts.map((a) => a.outcome)).toEqual(["wrong_arm", "ok"]);
    });

    it("never still: carries on with where the arms are at the end, not what was seen before", () => {
      const c = new ReachCheck({ side: "right", start: 51.8, target: 110, nowMs: 0 });
      const fidget = Array.from({ length: 700 }, (_, k): Frame => ({ m: 40 + (k % 30) / 2, other: 42 + (k % 26) / 2 }));
      play(c, [...hold(47, 1500, { other: 48 }), ...hold(4, 700, { other: 6 }), ...fidget]);
      expect(c.result().restStep!.still).toBe(false);
      expect(c.result().restStep!.arm).toBeGreaterThan(40);
      expect(c.result().restStep!.other).toBeGreaterThan(40);
    });
  });
});

describe("v0.104.1 (run A-22AEC991): out of place during the check", () => {
  const brief = () => new ReachCheck({ side: "left", start: 55, target: 110, nowMs: 0, rest: false, brief: true });
  it("the check's clocks stop while the patient is out of place: no giving up for time it couldn't see them", () => {
    const away = brief(), paused = brief();
    run(away, seg(30, 30, 10000));
    run(paused, seg(30, 30, 10000));
    // A minute out of place, then back at rest for 3 s.
    const back = 70000;
    paused.pause(60000);
    run(away, seg(30, 30, 3000), S, back);
    run(paused, seg(30, 30, 3000), S, back);
    expect(away.stage).toBe("done");                 // gave up on returning
    expect(paused.stage).not.toBe("done");           // still waiting for the lift
    // and the lift then counts.
    run(paused, [...seg(30, 120, 1200), ...seg(120, 120, 3500), ...seg(120, 30, 1200), ...seg(30, 30, 800)], S, back + 3000);
    expect(paused.stage).toBe("done");
    expect(paused.result().peak).toBeGreaterThan(115);
  });
  it("v0.118.0 (run A-22AEC991, the fourth): back in place late in the wait for a lift, there is still time to lift", () => {
    const c = brief();
    run(c, seg(30, 30, 22000));                      // waiting for the lift, 22 s in
    expect(c.stage).not.toBe("done");
    c.pause(8000);                                    // out of place for 8 s
    run(c, seg(30, 30, 2500), S, 30000);              // back: 24.5 s of seen waiting, the old give-up was at 25 s
    run(c, seg(30, 30, 3000), S, 32500);
    expect(c.stage).not.toBe("done");
    run(c, seg(30, 30, 6000), S, 35500);              // ten seconds after coming back with no lift: carries on without it
    expect(c.stage).toBe("done");
    expect(c.result().skipped).toBe("no_lift");
  });
  it("lost mid-hold: the hold starts again when they're back", () => {
    const c = brief();
    run(c, [...seg(30, 30, 500), ...seg(30, 120, 1000), ...seg(120, 120, 1500)]);
    expect(["up", "hold"]).toContain(c.stage);
    c.pause(5000);
    expect(() => run(c, seg(120, 120, 300), S, 8000)).not.toThrow();
    expect(c.stage).not.toBe("done");
  });
});
