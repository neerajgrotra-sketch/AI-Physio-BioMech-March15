// v0.156.0: the 3D knee angle doesn't depend on which way the patient is turned (the run on 2026-12-27).
import { describe, expect, it } from "vitest";
import { knee3D, knees3D, type V3 } from "./world3d";
import { Recorder, decodeFrames } from "@/lib/testing/recording";

/** A seated left leg: thigh forward, the shin at `drop`° below the horizontal, the whole body turned `yaw`° about the vertical. */
function body(drop: number, yaw: number, score = 0.9): V3[] {
  const kp: V3[] = Array.from({ length: 33 }, () => ({ x: 0, y: 0, z: 0, score }));
  const r = (yaw * Math.PI) / 180, d = (drop * Math.PI) / 180;
  const turn = (p: { x: number; y: number; z: number }): V3 => ({ x: p.x * Math.cos(r) + p.z * Math.sin(r), y: p.y, z: -p.x * Math.sin(r) + p.z * Math.cos(r), score });
  // y down, forward = +x before turning. Hip at 0, knee 0.45 m forward, ankle 0.42 m along the shin.
  kp[23] = turn({ x: 0, y: 0, z: 0 });
  kp[25] = turn({ x: 0.45, y: 0, z: 0 });
  kp[27] = turn({ x: 0.45 + 0.42 * Math.cos(d), y: 0.42 * Math.sin(d), z: 0 });
  return kp;
}

describe("knee3D", () => {
  it("reads the knee's own angle, however the patient is turned to the camera", () => {
    for (const yaw of [0, 30, 45, 60]) {
      expect(knee3D(body(0, yaw), "left")).toBeCloseTo(180, 0);
      expect(knee3D(body(30, yaw), "left")).toBeCloseTo(150, 0);
      expect(knee3D(body(90, yaw), "left")).toBeCloseTo(90, 0);
    }
  });
  it("null when a point is unsure or missing", () => {
    expect(knee3D(body(0, 0, 0.2), "left")).toBeNull();
    expect(knee3D([], "left")).toBeNull();
    expect(knees3D(null)).toEqual({ right: null, left: null });
  });
});

describe("recordings keep the 3D knees (v0.156.0)", () => {
  it("written after the arms, read back; older rows read null", () => {
    const rec = new Recorder({ nowMs: 0, sessionId: null, index: 0, slug: "knee_extension_left", prescription: {} as never, settings: {} as never } as never);
    const f = { timestamp: 0, landmarks: {}, personDetected: true };
    const gates = { positioned: true, repHold: false, frozen: false };
    rec.frame(10, f as never, { right: null, left: null }, gates, { right: null, left: 172.4 });
    rec.frame(20, f as never, { right: null, left: null }, gates);
    const [a, b] = decodeFrames(rec.finish());
    expect(a.knee3d).toEqual({ right: null, left: 172.4 });
    expect(b.knee3d).toEqual({ right: null, left: null });
  });
});
