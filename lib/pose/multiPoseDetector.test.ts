import { describe, it, expect } from "vitest";
import { toPose, TASKS_VERSION } from "./multiPoseDetector";
import pkg from "../../package.json";

describe("multiPoseDetector", () => {
  it("loads the wasm of the installed version", () => {
    expect(pkg.dependencies["@mediapipe/tasks-vision"]).toBe(TASKS_VERSION);
  });
  it("turns a Landmarker person into the old detector's shape: pixels, visibility as the score, 3D in metres", () => {
    const p = toPose([{ x: 0.5, y: 0.25, z: -0.1, visibility: 0.8 }], [{ x: 0.1, y: -0.4, z: 0.05 }], 1280, 720) as any;
    expect(p.keypoints[0]).toMatchObject({ x: 640, y: 180, score: 0.8 });
    expect(p.keypoints3D[0]).toMatchObject({ x: 0.1, y: -0.4, z: 0.05, score: 0.8 });
  });
  it("a person with no visibility at all is kept (scores 0.9), not thrown away", () => {
    const p = toPose([{ x: 0.5, y: 0.5, z: 0 }, { x: 0.4, y: 0.5, z: 0, visibility: 0 }], undefined, 100, 100) as any;
    expect(p.keypoints.map((k: any) => k.score)).toEqual([0.9, 0.9]);
    expect(p.keypoints3D).toBeUndefined();
  });
});

import { FlickerWatch, FLICKER_FRAMES } from "./multiPoseDetector";
describe("FlickerWatch", () => {
  it("every other frame empty: drop the GPU, once", () => {
    const w = new FlickerWatch(); let hit = 0;
    for (let i = 0; i < FLICKER_FRAMES * 2; i++) if (w.push(i % 2 === 0)) hit++;
    expect(hit).toBe(1);
  });
  it("steady, or a real gap (someone leaving), is fine", () => {
    const w = new FlickerWatch(); let hit = 0;
    for (let i = 0; i < FLICKER_FRAMES; i++) if (w.push(i < 40 || i > 60)) hit++;
    expect(hit).toBe(0);
  });
});
