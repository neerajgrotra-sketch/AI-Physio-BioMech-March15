import { describe, expect, it } from "vitest";
import { existsSync, readdirSync } from "fs";
import { TrackCheck, type Lms } from "./trackCheck";
import { loadRecording } from "../testing/loadRecording";
import { REC_LANDMARKS, FLAG } from "../testing/recording";

const BODY: Lms = {
  left_shoulder: { x: 0.58, y: 0.32 }, right_shoulder: { x: 0.42, y: 0.32 }, left_elbow: { x: 0.6, y: 0.45 }, right_elbow: { x: 0.4, y: 0.45 },
  left_wrist: { x: 0.6, y: 0.56 }, right_wrist: { x: 0.4, y: 0.56 }, left_hip: { x: 0.55, y: 0.58 }, right_hip: { x: 0.45, y: 0.58 },
  left_knee: { x: 0.55, y: 0.74 }, right_knee: { x: 0.45, y: 0.74 }, left_ankle: { x: 0.55, y: 0.9 }, right_ankle: { x: 0.45, y: 0.9 },
};
const run = (limb: "arms" | "legs", lmAt: (i: number) => Lms, n = 60) => {
  const c = new TrackCheck(limb);
  for (let i = 0; i < n; i++) c.add(i * 33, lmAt(i));
  return c.verdict();
};
const raise = (i: number): Lms => {
  // Both arms swinging out and up, smoothly.
  const a = Math.min(1, i / 30) * Math.PI * 0.9;
  const arm = (sx: number, dir: number) => ({ e: { x: sx + dir * 0.13 * Math.sin(a), y: 0.32 + 0.13 * Math.cos(a) }, w: { x: sx + dir * 0.25 * Math.sin(a), y: 0.32 + 0.25 * Math.cos(a) } });
  const L = arm(0.58, 1), R = arm(0.42, -1);
  return { ...BODY, left_elbow: L.e, left_wrist: L.w, right_elbow: R.e, right_wrist: R.w };
};

describe("the tracking check: do the points stay on the body?", () => {
  it("a smooth sweep is fine", () => {
    const v = run("arms", raise);
    expect(v.ok).toBe(true);
    expect(v.jumps).toBe(0);
  });
  it("a shortened forearm (pointing at the camera) is fine; a stretched one is not", () => {
    expect(run("arms", (i) => { const r = raise(i); return { ...r, left_wrist: { x: r.left_elbow!.x + 0.02, y: r.left_elbow!.y + 0.02 } }; }).ok).toBe(true);
    const v = run("arms", (i) => ({ ...raise(i), left_wrist: { x: 0.95, y: 0.95 } }));
    expect(v.ok).toBe(false);
    expect(v.why).toMatch(/left elbow-left wrist stretched/);
  });
  it("left and right swapped", () => {
    const v = run("arms", (i) => ({ ...raise(i), left_wrist: { x: 0.2, y: 0.5 }, right_wrist: { x: 0.8, y: 0.5 } }));
    expect(v.why).toMatch(/swapped|stretched/);
    expect(v.ok).toBe(false);
  });
  it("a point leaping across the picture again and again", () => {
    const v = run("legs", (i) => (i % 6 ? BODY : { ...BODY, right_ankle: { x: 0.2, y: 0.75 } }));
    expect(v.ok).toBe(false);
    expect(v.why).toMatch(/jumped/);
  });
  it("too few frames: no verdict against them", () => {
    expect(run("arms", () => ({ ...BODY, left_wrist: { x: 0.95, y: 0.95 } }), 5).ok).toBe(true);
  });

  // The recorded sessions (never in git; runs when present): 8-second windows of each, as if the sweep ran there.
  const DIR = "lib/testing/recordings/";
  const files = existsSync(DIR) ? readdirSync(DIR).filter((f) => f.endsWith(".json.gz")) : [];
  it.runIf(files.length > 0)("on the recordings: rarely alarms, and alarms most in run A-A80A615E (the tracker left the body)", () => {
    let bad = 0, wins = 0, badA = 0, winsA = 0;
    for (const f of files) {
      const limb = /knee|sit_to/.test(f) ? "legs" : "arms";
      const frames = (loadRecording(DIR + f) as unknown as { frames: number[][] }).frames;
      for (let i = 0; i < frames.length; i += 60) {
        const c = new TrackCheck(limb);
        let pos = 0, n = 0;
        for (let j = i; j < frames.length && frames[j][0] - frames[i][0] < 8000; j++) {
          const fr = frames[j], fl = fr[1];
          n++; if (fl & FLAG.positioned) pos++;
          const lm: Lms = {};
          if (fl & FLAG.person) REC_LANDMARKS.forEach((k, q) => { const s = fr[6 + q * 3]; if (s >= 0) lm[k] = { x: fr[4 + q * 3] / 1e4, y: fr[5 + q * 3] / 1e4, score: s / 100 }; });
          c.add(fr[0], fl & FLAG.person ? lm : null);
        }
        if (pos < n * 0.8) continue;
        const ok = c.verdict().ok;
        if (f.startsWith("A-A80A615E")) { winsA++; if (!ok) badA++; } else { wins++; if (!ok) bad++; }
      }
    }
    // Tuned on 104 recordings (v0.139.0): 2.3% of windows elsewhere, 21% in A-A80A615E.
    expect(bad / wins).toBeLessThan(0.04);
    if (winsA) expect(badA / winsA).toBeGreaterThan(0.12);
  }, 120000);
});
