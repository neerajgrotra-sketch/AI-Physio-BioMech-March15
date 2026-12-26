import { describe, expect, it } from "vitest";
import { assessPosition, FACING_PLACED } from "./positionCoach";

// v0.153.0 (the run on 2026-12-24): Side Bend Right lost its placement four times in 30 s ("Turn to face the screen.")
// as the patient leaned. Facing is judged by the shoulders' real distance (a lean doesn't shrink it), and once placed
// there is more room to turn before the placement is lost.
const P = (x: number, y: number) => ({ x, y, score: 0.95 });
const body = (lSh: [number, number], rSh: [number, number]) => ({
  personDetected: true, sourceWidth: 640, sourceHeight: 480,
  landmarks: {
    nose: P(0.5, 0.18), left_shoulder: P(...lSh), right_shoulder: P(...rSh),
    left_elbow: P(0.6, 0.45), right_elbow: P(0.4, 0.45), left_wrist: P(0.6, 0.55), right_wrist: P(0.4, 0.55),
    left_hip: P(0.54, 0.6), right_hip: P(0.46, 0.6), left_knee: P(0.54, 0.75), right_knee: P(0.46, 0.75),
    left_ankle: P(0.54, 0.92), right_ankle: P(0.46, 0.92),
  },
}) as never;
const setup = { view: "front", side: "right", posture: "either", coverage: "upper_body", reach: "bend" } as never;
const facing = (r: ReturnType<typeof assessPosition>) => r.issue?.id !== "face_front";

describe("facing the camera, with forgiveness", () => {
  it("a lean of 40° (the shoulders tilted) still faces the camera", () => {
    // Shoulders 0.55 of the torso apart (facing), tilted 40° as in a side bend: their level part is only 0.42.
    // (x is in picture widths: 4:3, so a body unit across is 3/4 of a width.)
    const d = 0.55 * 0.27, c = Math.cos(40 * Math.PI / 180) * d / 2, s = Math.sin(40 * Math.PI / 180) * d / 2;
    expect(facing(assessPosition(body([0.5 + c * 0.75, 0.33 + s], [0.5 - c * 0.75, 0.33 - s]), setup, { mirrored: true }))).toBe(true);
  });
  it("turned a little: not placed yet, but kept once placed", () => {
    // Shoulder span about 0.42 of the torso: under the 0.5 to place, over the slack to stay.
    const h = 0.42 * 0.27 * 0.75 / 2;
    const f = body([0.5 + h, 0.33], [0.5 - h, 0.33]);
    expect(facing(assessPosition(f, setup, { mirrored: true }))).toBe(false);
    expect(facing(assessPosition(f, setup, { mirrored: true, placed: true }))).toBe(true);
    expect(FACING_PLACED).toBeLessThan(0.42);
  });
  it("turned right away: lost even when placed", () => {
    expect(facing(assessPosition(body([0.51, 0.33], [0.49, 0.33]), setup, { mirrored: true, placed: true }))).toBe(false);
  });
});
