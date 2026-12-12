import { describe, expect, it } from "vitest";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { decodeFrames, type Recording } from "@/lib/testing/recording";
import type { LandmarkName, PoseFrame } from "@/lib/types/pose";
import { crossRead, HOLD_MS, StopSignalWatch } from "@/lib/safety/stopSignal";

// A body facing the camera in a square picture: right shoulder on the picture's left (not mirrored).
type Arms = { lw: [number, number]; rw: [number, number]; le?: [number, number]; re?: [number, number]; wristScore?: number };
function body(a: Arms, mirror = false, t = 0): PoseFrame {
  const pts: Partial<Record<LandmarkName, [number, number, number]>> = {
    nose: [0.5, 0.25, 0.99],
    right_shoulder: [0.4, 0.4, 0.99], left_shoulder: [0.6, 0.4, 0.99],
    right_elbow: [...(a.re ?? [0.38, 0.58]), 0.9] as [number, number, number],
    left_elbow: [...(a.le ?? [0.62, 0.58]), 0.9] as [number, number, number],
    right_wrist: [...a.rw, a.wristScore ?? 0.8] as [number, number, number],
    left_wrist: [...a.lw, a.wristScore ?? 0.8] as [number, number, number],
    right_hip: [0.43, 0.7, 0.9], left_hip: [0.57, 0.7, 0.9],
  };
  const landmarks: PoseFrame["landmarks"] = {};
  for (const [k, [x, y, s]] of Object.entries(pts) as [LandmarkName, [number, number, number]][])
    landmarks[k] = { x: mirror ? 1 - x : x, y, score: s };
  return { timestamp: t, landmarks, personDetected: true, sourceWidth: 1000, sourceHeight: 1000 };
}

const CROSSED: Arms = { lw: [0.4, 0.56], rw: [0.6, 0.55], le: [0.64, 0.6], re: [0.36, 0.6] };
const CROSSED_HIGH: Arms = { lw: [0.42, 0.42], rw: [0.58, 0.42], le: [0.6, 0.6], re: [0.4, 0.6] }; // hands on the other shoulders
const CLASPED: Arms = { lw: [0.52, 0.62], rw: [0.48, 0.62] };                                          // hands together in the middle
const LAP: Arms = { lw: [0.4, 0.74], rw: [0.6, 0.74], le: [0.62, 0.62], re: [0.38, 0.62] };          // crossed, low, on the lap
const HANGING: Arms = { lw: [0.63, 0.75], rw: [0.37, 0.75] };
const ONE_ACROSS: Arms = { lw: [0.62, 0.72], rw: [0.6, 0.45] };                                       // one hand on the other shoulder

const hold = (a: Arms, ms: number, mirror = false) => {
  const w = new StopSignalWatch();
  let fired = 0;
  for (let t = 0; t <= ms; t += 33) if (w.update(body(a, mirror, t), t)) fired++;
  return fired;
};

describe("crossed arms", () => {
  it("reads arms crossed over the chest, mirrored or not, and with half-hidden wrists", () => {
    expect(crossRead(body(CROSSED)).crossed).toBe(true);
    expect(crossRead(body(CROSSED, true)).crossed).toBe(true);
    expect(crossRead(body(CROSSED_HIGH)).crossed).toBe(true);
    expect(crossRead(body({ ...CROSSED, wristScore: 0.35 })).crossed).toBe(true);
  });
  it("does not read hands clasped, on the lap, hanging, or one arm across", () => {
    for (const a of [CLASPED, LAP, HANGING, ONE_ACROSS]) expect(crossRead(body(a)).crossed).toBe(false);
    expect(crossRead(body({ ...CROSSED, wristScore: 0.2 })).crossed).toBe(false);
    expect(crossRead(null).crossed).toBe(false);
  });
  it("fires once when held, not when brief", () => {
    expect(hold(CROSSED, HOLD_MS - 100)).toBe(0);
    expect(hold(CROSSED, HOLD_MS + 100)).toBe(1);
    expect(hold(CROSSED, 4 * HOLD_MS)).toBe(1);
    expect(hold(CROSSED, 2 * HOLD_MS, true)).toBe(1);
  });
  it("forgives a brief tracking gap, and arms again once uncrossed", () => {
    const w = new StopSignalWatch();
    const ev: number[] = [];
    const seq: [number, Arms][] = [[0, CROSSED], [700, HANGING], [800, CROSSED], [2000, HANGING], [3000, CROSSED], [5000, HANGING]];
    for (let t = 0; t < 5000; t += 33) {
      const a = [...seq].reverse().find(([s]) => t >= s)![1];
      if (w.update(body(a, false, t), t)) ev.push(t);
    }
    expect(ev.length).toBe(2);
    expect(ev[0]).toBeGreaterThanOrEqual(1500);
    expect(ev[1]).toBeGreaterThanOrEqual(4500);
  });
});

// Every real recording (not committed; pulled with scripts/pull-recordings.mjs): it must never fire. The assessment's
// first bar (BACKLOG.md "Stop signal"). Also says how long the longest crossed stretch was, for the record.
const DIR = "lib/testing/recordings";
const all = existsSync(DIR) ? readdirSync(DIR).filter((f) => f.endsWith(".json.gz")) : [];
// Hits: a Free movement capture where the arms are crossed on purpose, saved with "stop" in its name (the README).
const isHits = (f: string) => /stop/i.test(f);
const files = all.filter((f) => !isHits(f));
const hits = all.filter(isHits);
function run(f: string) {
  const rec = JSON.parse(gunzipSync(readFileSync(`${DIR}/${f}`)).toString()) as Recording;
  const w = new StopSignalWatch();
  let fires = 0, frames = 0, longest = 0;
  for (const d of decodeFrames(rec)) {
    frames++;
    const t = d.frame.timestamp;
    if (w.update(d.frame, t)) fires++;
    longest = Math.max(longest, w.heldMs(t));
  }
  return { fires, frames, longest };
}
describe.skipIf(!files.length)("the stop signal over the real recordings", () => {
  it("never fires", () => {
    let fires = 0, frames = 0, longest = 0;
    for (const f of files) {
      const r = run(f);
      fires += r.fires; frames += r.frames; longest = Math.max(longest, r.longest);
    }
    console.log(`stop signal: ${files.length} recordings, ${frames} frames, ${fires} fires, longest crossed ${longest} ms`);
    expect(fires).toBe(0);
    expect(longest).toBeLessThan(HOLD_MS / 2);
  });
});

// The second bar: deliberate crossings are caught. Reported, not yet asserted (how many crossings each capture holds is
// written down by the person recording; compare by hand until there are enough to set a bar).
describe.skipIf(!hits.length)("the stop signal on deliberate crossings", () => {
  it("reports what it caught", () => {
    for (const f of hits) {
      const r = run(f);
      console.log(`stop signal hits: ${f}: ${r.fires} fires, longest crossed ${r.longest} ms`);
    }
  });
});
