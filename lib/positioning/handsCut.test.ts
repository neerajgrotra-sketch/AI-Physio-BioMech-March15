import { describe, expect, it } from "vitest";
import type { PoseFrame } from "@/lib/types/pose";
import { CUT_MS, HandsCutWatch, armCut } from "./handsCut";

// Facing the camera, shoulders at y 0.4. The right arm raised, its wrist at `wy` (score `ws`).
function frame(wy: number, ws = 0.9, elbowY = 0.25): PoseFrame {
  const p = (x: number, y: number, score = 0.9) => ({ x, y, score });
  return {
    timestamp: 0, personDetected: true, sourceWidth: 1280, sourceHeight: 720,
    landmarks: {
      left_shoulder: p(0.58, 0.4), right_shoulder: p(0.42, 0.4),
      left_elbow: p(0.6, 0.55), left_wrist: p(0.6, 0.7),
      right_elbow: p(0.42, elbowY), right_wrist: p(0.42, wy, ws),
    } as PoseFrame["landmarks"],
  };
}

describe("hands cut off during a raise (v0.45.1, run A-F5D18BAB)", () => {
  it("a raised arm whose wrist is unseen or at the top edge is cut; one in view is not", () => {
    expect(armCut(frame(0.1), "right")).toBe(false);
    expect(armCut(frame(-0.01), "right")).toBe(true);
    // v0.104.2 (run A-84145236): seen just inside the top edge is in the picture.
    expect(armCut(frame(0.01, 1.0), "right")).toBe(false);
    expect(armCut(frame(-0.05, 0.1), "right")).toBe(true);
    expect(armCut(frame(0.3, 0.1, 0.5), "right")).toBe(false); // elbow below the shoulder: not raised
    expect(armCut(frame(-0.05, 0.1), "left")).toBe(false);
  });

  it("trips once it lasts CUT_MS during a rep, never at rest", () => {
    const w = new HandsCutWatch();
    let at: number | null = null;
    for (let t = 0; t <= CUT_MS + 300; t += 50) if (w.update(t, frame(-0.05, 0.1), ["right"], true)) at ??= t;
    expect(at).toBeGreaterThanOrEqual(CUT_MS);
    const r = new HandsCutWatch();
    let tripped = false;
    for (let t = 0; t <= 3000; t += 50) tripped ||= r.update(t, frame(-0.05, 0.1), ["right"], false);
    expect(tripped).toBe(false);
    // A short moment out of the picture doesn't count.
    const q = new HandsCutWatch();
    for (let t = 0; t <= 3000; t += 50) tripped ||= q.update(t, frame(t % 1000 < 300 ? -0.05 : 0.1, t % 1000 < 300 ? 0.1 : 0.9), ["right"], true);
    expect(tripped).toBe(false);
  });
});
