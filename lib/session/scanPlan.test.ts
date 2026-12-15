import { describe, expect, it } from "vitest";
import { ScanPlan, reachChecksFor, scanGroupOf, scanKeyOf } from "@/lib/session/scanPlan";
import { ScanQuality, lightingOf, scanLine } from "@/lib/session/scanQuality";

describe("scan once per station (v0.31.0, v0.55.0)", () => {
  it("groups: arms and side bends are upper; knees and sit to stand are lower", () => {
    expect(scanGroupOf("shoulder_flexion_right")).toBe("upper");
    expect(scanGroupOf("shoulder_abduction_bilateral")).toBe("upper");
    expect(scanGroupOf("standing_side_bend_left")).toBe("upper");
    expect(scanGroupOf("knee_extension_left")).toBe("lower");
    expect(scanGroupOf("sit_to_stand")).toBe("lower");
    expect(scanGroupOf("something_else")).toBeNull();
  });

  it("v0.55.0: the arm checks one arm at a time, in the order the arms first come up", () => {
    expect(reachChecksFor([{ slug: "shoulder_flexion_right", side: "right" }, { slug: "shoulder_flexion_left", side: "left" }]))
      .toEqual([{ kind: "forward", side: "right" }, { kind: "forward", side: "left" }]);
    expect(reachChecksFor([{ slug: "shoulder_abduction_left", side: "left" }, { slug: "shoulder_abduction_right", side: "right" },
      { slug: "shoulder_abduction_bilateral", side: "both" }, { slug: "shoulder_flexion_right", side: "right" }]))
      .toEqual([{ kind: "side", side: "left" }, { kind: "side", side: "right" }]);
    expect(reachChecksFor([{ slug: "shoulder_flexion_right", side: "right" }])).toEqual([{ kind: "forward", side: "right" }]);
    expect(reachChecksFor([{ slug: "knee_extension_right", side: "right" }, { slug: "shoulder_abduction_bilateral", side: "both" }]))
      .toEqual([{ kind: "side", side: "both" }]);
    expect(reachChecksFor([{ slug: "sit_to_stand", side: "center" }])).toEqual([]);
  });

  it("scans are kept per station (a second visit shares it), else per body group", () => {
    expect(scanKeyOf("shoulder_flexion_right", "front")).toBe("front");
    expect(scanKeyOf("shoulder_flexion_right", "front#2")).toBe("front");
    expect(scanKeyOf("knee_extension_left", "side:left")).toBe("side:left");
    expect(scanKeyOf("knee_extension_left", null)).toBe("lower");
  });

  it("each station scans once; a re-check scans again; a poor scan is retried only once; arm checks in turn", () => {
    const p = new ScanPlan();
    expect(p.needsScan("front")).toBe(true);
    p.markScanned("front");
    expect(p.needsScan("front")).toBe(false);          // the next arm exercise: no scan
    expect(p.needsScan("side:right")).toBe(true);      // a new position: one scan
    p.unscan("front");
    expect(p.needsScan("front")).toBe(true);           // re-checked
    p.markScanned("front");
    expect(p.retryPoor("front")).toBe(true);
    expect(p.needsScan("front")).toBe(true);
    p.markScanned("front");
    expect(p.retryPoor("front")).toBe(false);          // never loops in a dim room
    expect(p.nextReach(2)).toBe(0);
    p.markReached(0);
    expect(p.nextReach(2)).toBe(1);
    p.markReached(1);
    expect(p.needsReach(2)).toBe(false);
    expect(p.again).toBe(false);
    p.recheckArms();
    expect([p.nextReach(2), p.again]).toEqual([0, true]);
    p.reset();
    expect(p.again).toBe(false);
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
    expect(lightingOf(pixels(120, 40))).toEqual({ brightness: 120, contrast: 40, glare: 0 });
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
    expect(s.missing).toContain("ankle"); // v0.112.0: the lower scan names the joint (either side)
  });
});
