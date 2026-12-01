import { describe, expect, it } from "vitest";
import { RESCAN_AWAY_MS, ScanPlan, reachPlanFor, scanGroupOf } from "@/lib/session/scanPlan";
import { ScanQuality, lightingOf, scanLine } from "@/lib/session/scanQuality";

describe("scan once per body group (v0.31.0)", () => {
  it("groups: arms and side bends are upper; knees and sit to stand are lower", () => {
    expect(scanGroupOf("shoulder_flexion_right")).toBe("upper");
    expect(scanGroupOf("shoulder_abduction_bilateral")).toBe("upper");
    expect(scanGroupOf("standing_side_bend_left")).toBe("upper");
    expect(scanGroupOf("knee_extension_left")).toBe("lower");
    expect(scanGroupOf("sit_to_stand")).toBe("lower");
    expect(scanGroupOf("something_else")).toBeNull();
  });

  it("one quick check for all the arm exercises: both arms when the session uses both", () => {
    expect(reachPlanFor([{ slug: "shoulder_flexion_right", side: "right" }, { slug: "shoulder_flexion_left", side: "left" }]))
      .toEqual({ kind: "forward", side: "both" });
    expect(reachPlanFor([{ slug: "shoulder_flexion_right", side: "right" }])).toEqual({ kind: "forward", side: "right" });
    expect(reachPlanFor([{ slug: "knee_extension_right", side: "right" }, { slug: "shoulder_abduction_bilateral", side: "both" }]))
      .toEqual({ kind: "side", side: "both" });
    expect(reachPlanFor([{ slug: "sit_to_stand", side: "center" }])).toBeNull();
  });

  it("each group scans once; away for a while scans again; a poor scan is retried only once", () => {
    const p = new ScanPlan();
    expect(p.needsScan("upper")).toBe(true);
    p.markScanned("upper");
    expect(p.needsScan("upper")).toBe(false);          // the next arm exercise: no scan
    expect(p.needsScan("lower")).toBe(true);           // switching to legs: one scan
    p.markScanned("lower");
    expect(p.noteAway(3000)).toBe(false);              // a short step away: nothing
    expect(p.noteAway(RESCAN_AWAY_MS + 1)).toBe(true); // away a while: scan again
    expect(p.needsScan("upper")).toBe(true);
    p.markScanned("upper");
    expect(p.retryPoor("upper")).toBe(true);
    expect(p.needsScan("upper")).toBe(true);
    p.markScanned("upper");
    expect(p.retryPoor("upper")).toBe(false);          // never loops in a dim room
    expect(p.needsReach()).toBe(true);
    p.markReached();
    expect(p.needsReach()).toBe(false);
  });
});

const lm = (score: number) => ({ x: 0.5, y: 0.5, score });
function frame(score: number, shift = 0) {
  const L: Record<string, { x: number; y: number; score: number }> = {};
  for (const k of ["nose", "left_elbow", "right_elbow", "left_wrist", "right_wrist", "left_hip", "right_hip", "left_knee", "right_knee", "left_ankle", "right_ankle"]) L[k] = lm(score);
  L.left_shoulder = { x: 0.55 + shift, y: 0.4, score };
  L.right_shoulder = { x: 0.45 + shift, y: 0.4, score };
  return { landmarks: L };
}
const pixels = (v: number, spread = 0) => { const a: number[] = []; for (let i = 0; i < 100; i++) { const x = v + (i % 2 ? spread : -spread); a.push(x, x, x, 255); } return a; };

describe("scan quality (v0.31.0)", () => {
  it("lighting from the picture: brightness and contrast", () => {
    expect(lightingOf(pixels(120, 40))).toEqual({ brightness: 120, contrast: 40 });
    expect(lightingOf([])).toBeNull();
  });
  it("a clear, well-lit, steady scan is good", () => {
    const q = new ScanQuality("upper", "test");
    for (let i = 0; i < 60; i++) q.addFrame(frame(0.9, (i % 2) * 0.002));
    q.addLighting(lightingOf(pixels(130, 45)));
    const s = q.summary();
    expect(s.rating).toBe("good");
    expect(s.seenPct).toBe(100);
    expect(s.advice).toBeNull();
    expect(scanLine(s)).toMatch(/upper scan \(test\): good/);
  });
  it("a dark room is poor, with advice to turn on a light", () => {
    const q = new ScanQuality("upper", "test");
    for (let i = 0; i < 60; i++) q.addFrame(frame(0.9));
    q.addLighting(lightingOf(pixels(30, 10)));
    const s = q.summary();
    expect(s.lighting).toBe("dark");
    expect(s.rating).toBe("poor");
    expect(s.advice).toMatch(/turn on a light/);
  });
  it("legs not seen in a lower-body scan: poor, asks to move back, names what was missing", () => {
    const q = new ScanQuality("lower", "test");
    for (let i = 0; i < 60; i++) { const f = frame(0.9); f.landmarks.left_ankle.score = 0.1; f.landmarks.right_ankle.score = 0.2; q.addFrame(f); }
    q.addLighting(lightingOf(pixels(130, 45)));
    const s = q.summary();
    expect(s.visibility).toBe("poor");
    expect(s.advice).toMatch(/legs and feet/);
    expect(s.missing).toContain("left_ankle");
  });
});
