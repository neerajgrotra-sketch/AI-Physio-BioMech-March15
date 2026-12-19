import { describe, expect, it } from "vitest";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { decodeFrames, type Recording } from "@/lib/testing/recording";
import type { PoseFrame } from "@/lib/types/pose";
import { FallWatch, GONE_MS, STILL_MS, atSide, hipsGuessedAbove } from "@/lib/safety/fallWatch";

// A person seen in a 1280 x 720 picture, in metres: the floor at y 0.95, 0.47 of the picture's height a metre.
const W = 1280, H = 720, AR = W / H, FLOOR = 0.95, M = 0.47;
type Body = { hipX: number; hipH: number; tilt: number; side?: number };
/** The hips' middle (x in picture widths, height above the floor in metres), the trunk's lean from upright (degrees,
 *  toward +x). Torso 0.52 m, the nose 0.18 m further along the trunk; shoulders 0.36 m apart across it. */
function frame(t: number, b: Body | null, jitter = 0, seed = 1): PoseFrame {
  if (!b) return { timestamp: t, landmarks: {}, personDetected: false, sourceWidth: W, sourceHeight: H };
  let s = seed * 9301 + t * 49297;
  const rnd = () => ((s = (s * 9301 + 49297) % 233280) / 233280 - 0.5) * 2 * jitter;
  const r = (b.tilt * Math.PI) / 180;
  const hip = { x: b.hipX * AR, y: FLOOR - b.hipH * M };
  const dir = { x: Math.sin(r), y: -Math.cos(r) };
  const across = { x: Math.cos(r), y: Math.sin(r) };
  const sh = { x: hip.x + dir.x * 0.52 * M, y: hip.y + dir.y * 0.52 * M };
  const nose = { x: sh.x + dir.x * 0.18 * M, y: sh.y + dir.y * 0.18 * M };
  const half = 0.18 * M, hh = 0.13 * M;
  const pt = (p: { x: number; y: number }) => ({ x: p.x / AR + rnd(), y: p.y + rnd(), score: 0.95 });
  return {
    timestamp: t, personDetected: true, sourceWidth: W, sourceHeight: H,
    landmarks: {
      nose: pt(nose),
      left_shoulder: pt({ x: sh.x + across.x * half, y: sh.y + across.y * half }),
      right_shoulder: pt({ x: sh.x - across.x * half, y: sh.y - across.y * half }),
      left_hip: pt({ x: hip.x + across.x * hh, y: hip.y + across.y * hh }),
      right_hip: pt({ x: hip.x - across.x * hh, y: hip.y - across.y * hh }),
    } as PoseFrame["landmarks"],
  };
}
const ease = (k: number) => k * k; // a fall speeds up
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const STAND: Body = { hipX: 0.5, hipH: 0.9, tilt: 0 };
const SEAT: Body = { hipX: 0.5, hipH: 0.48, tilt: 0 };
const LYING: Body = { hipX: 0.55, hipH: 0.12, tilt: 85 };

/** Play a script of [until ms, body at that time or a function of k 0..1] at `fps`; the first event, or null. */
function play(script: Array<[number, (k: number) => Body | null]>, fps = 30, jitter = 0.003) {
  const w = new FallWatch();
  let t0 = 0;
  for (const [until, at] of script) {
    for (let t = t0; t < until; t += 1000 / fps) {
      const e = w.update(t, frame(t, at((t - t0) / (until - t0)), jitter));
      if (e) return e;
    }
    t0 = until;
  }
  return null;
}
const hold = (b: Body | null) => () => b;
const move = (a: Body, b: Body, f = ease) => (k: number) => ({ hipX: lerp(a.hipX, b.hipX, f(k)), hipH: lerp(a.hipH, b.hipH, f(k)), tilt: lerp(a.tilt, b.tilt, f(k)) });

describe("FallWatch: a possible fall", () => {
  for (const fps of [30, 15]) {
    it(`a fall from standing to lying still (${fps} fps)`, () => {
      const e = play([[3000, hold(STAND)], [3700, move(STAND, LYING)], [3700 + STILL_MS + 1500, hold(LYING)]], fps);
      expect(e?.kind).toBe("down");
      expect(e!.at).toBeGreaterThan(3700 + STILL_MS * 0.8);
      expect(e!.at).toBeLessThan(3700 + STILL_MS + 400);
    });
    it(`a slide off a chair to the floor (${fps} fps)`, () => {
      const FLOOR_SIT: Body = { hipX: 0.45, hipH: 0.1, tilt: 70 };
      expect(play([[3000, hold(SEAT)], [3800, move(SEAT, FLOOR_SIT)], [7000, hold(FLOOR_SIT)]], fps)?.kind).toBe("down");
    });
  }
  it("falling out of the bottom of the picture: dropped out of view", () => {
    const OUT: Body = { hipX: 0.5, hipH: -0.35, tilt: 40 };
    const e = play([[3000, hold(STAND)], [3700, move(STAND, OUT)], [3700 + GONE_MS + 500, hold(null)]]);
    expect(e?.kind).toBe("gone");
  });

  it("sitting down, even fast, is not a fall", () => {
    const LEAN: Body = { ...SEAT, tilt: 30 };
    expect(play([[3000, hold(STAND)], [3500, move(STAND, LEAN, (k) => k)], [4300, move(LEAN, SEAT)], [9000, hold(SEAT)]])).toBeNull();
  });
  it("bending down to pick something up and standing again is not a fall", () => {
    const BENT: Body = { hipX: 0.5, hipH: 0.75, tilt: 100 };
    expect(play([[3000, hold(STAND)], [3600, move(STAND, BENT)], [4600, hold(BENT)], [5400, move(BENT, STAND)], [9000, hold(STAND)]])).toBeNull();
  });
  it("leaning forward from the chair is not a fall", () => {
    const LEANING: Body = { ...SEAT, tilt: 50 };
    expect(play([[3000, hold(SEAT)], [3500, move(SEAT, LEANING)], [8000, hold(LEANING)]])).toBeNull();
  });
  it("standing up and walking out of view is not a fall", () => {
    const AWAY: Body = { ...STAND, hipX: 1.3 };
    expect(play([[3000, hold(SEAT)], [4000, move(SEAT, STAND)], [5500, move(STAND, AWAY, (k) => k)], [9000, hold(null)]])).toBeNull();
  });
  it("the tracking jumping to the bottom of the picture for a moment is not a fall", () => {
    expect(play([[3000, hold(STAND)], [3060, hold(LYING)], [3500, hold(null)], [9000, hold(STAND)]])).toBeNull();
  });
  it("lying down after losing the tracking on the way is not judged (the drop wasn't seen)", () => {
    expect(play([[3000, hold(STAND)], [3700, hold(null)], [8000, hold(LYING)]])).toBeNull();
  });
  it("fires once, until reset", () => {
    const w = new FallWatch();
    const run = (from: number) => {
      let n = 0;
      for (let t = from; t < from + 3000; t += 33) n += w.update(t, frame(t, STAND)) ? 1 : 0;
      for (let t = from + 3000; t < from + 3700; t += 33) n += w.update(t, frame(t, move(STAND, LYING)((t - from - 3000) / 700))) ? 1 : 0;
      for (let t = from + 3700; t < from + 7000; t += 33) n += w.update(t, frame(t, LYING)) ? 1 : 0;
      return n;
    };
    expect(run(0)).toBe(1);
    expect(run(8000)).toBe(0);
    w.reset();
    expect(run(16000)).toBe(1);
  });
});

// Every real recording (not committed; pulled with scripts/pull-recordings.mjs): it must never fire.
const DIR = "lib/testing/recordings";
const files = existsSync(DIR) ? readdirSync(DIR).filter((f) => f.endsWith(".json.gz")) : [];
describe.skipIf(!files.length)("FallWatch over the real recordings", () => {
  it("never fires", () => {
    const fired: string[] = [];
    for (const f of files) {
      const rec = JSON.parse(gunzipSync(readFileSync(`${DIR}/${f}`)).toString()) as Recording;
      const w = new FallWatch();
      for (const d of decodeFrames(rec)) {
        const e = w.update(d.frame.timestamp, d.frame.personDetected ? d.frame : null);
        if (e) { fired.push(`${f} at ${(e.at / 1000).toFixed(1)} s (${e.kind})`); w.reset(); }
      }
    }
    expect(fired).toEqual([]);
  }, 120000); // reads every recording: more than the default 5 s while the whole suite runs
});

describe("hips guessed above the shoulders (v0.107.0, run A-84145236 round 5)", () => {
  const fr = (sh: number, hip: number, hipScore: number) => ({ timestamp: 0, personDetected: true, landmarks: {
    left_shoulder: { x: 0.45, y: sh, score: 1 }, right_shoulder: { x: 0.55, y: sh, score: 1 },
    left_hip: { x: 0.46, y: hip, score: hipScore }, right_hip: { x: 0.54, y: hip, score: hipScore } } }) as unknown as PoseFrame;
  it("is a tracking error, whatever the hips' score or place", () => {
    expect(hipsGuessedAbove(fr(0.45, -0.17, 0.3))).toBe(true);
    expect(hipsGuessedAbove(fr(0.13, -0.08, 0.8))).toBe(true);
    expect(hipsGuessedAbove(fr(0.07, 0.4, 1))).toBe(false);
    expect(hipsGuessedAbove(fr(0.5, 0.48, 1))).toBe(false);
  });
});

describe("leaving by the side (v0.112.0, run A-AF4BADA2: a false fall check in Both Arms Raise)", () => {
  const fr = (nose: number, ls: number) => ({ timestamp: 0, personDetected: true, landmarks: {
    nose: { x: nose, y: 0.9, score: 0.98 }, left_shoulder: { x: ls, y: 1.0, score: 0.7 }, right_shoulder: { x: 0.96, y: 1.0, score: 0.8 } } }) as unknown as PoseFrame;
  it("the nose at a side edge, or a seen shoulder past one, is leaving by the side", () => {
    expect(atSide(fr(0.95, 0.99))).toBe(true);
    expect(atSide(fr(0.8, 1.07))).toBe(true);
    expect(atSide(fr(0.5, 0.55))).toBe(false);
  });
});
