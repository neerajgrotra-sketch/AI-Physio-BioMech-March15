import { describe, expect, it } from "vitest";
import { missingPoints, defaultPositioning } from "./positioningSpec";
import { bodyParts } from "./positionCoach";

// v0.152.0 (the run on 2026-12-24, Sit to Stand side on): the far knee and foot are hidden behind the near ones; "I can't
// see your knees and your feet" for two minutes with the patient in full view.
const P = (x: number, y: number, score = 0.9) => ({ x, y, score });
const lm = {
  nose: P(0.5, 0.15), left_shoulder: P(0.5, 0.3), right_shoulder: P(0.5, 0.3, 0.3), left_elbow: P(0.5, 0.42), right_elbow: P(0.5, 0.42, 0.2),
  left_wrist: P(0.5, 0.52), right_wrist: P(0.5, 0.52, 0.2), left_hip: P(0.5, 0.55), right_hip: P(0.5, 0.55, 0.3),
  left_knee: P(0.6, 0.72), right_knee: P(0.6, 0.72, 0.2), left_ankle: P(0.6, 0.92), right_ankle: P(0.6, 0.92, 0.15),
};
const frame = { personDetected: true, landmarks: lm } as never;
const spec = { ...defaultPositioning(), mustSee: ["head", "hips", "knees", "ankles"] as never };

describe("side on, the near leg is enough", () => {
  it("facing the camera, both of each pair are needed", () => {
    expect(missingPoints(frame, spec)).toEqual(["hips", "knees", "ankles"]);
  });
  it("side on, either of a pair is", () => {
    expect(missingPoints(frame, spec, undefined, true)).toEqual([]);
    expect(bodyParts(frame, 0.5, 0.02, true).every((p) => p.seen)).toBe(true);
  });
  it("side on, a leg truly out of the picture is still missing", () => {
    const off = { personDetected: true, landmarks: { ...lm, left_ankle: P(0.6, 0.995) } } as never;
    expect(missingPoints(off, spec, undefined, true)).toEqual(["ankles"]);
  });
});
