// v0.104.1 (run A-22AEC991): placement over a whole recording, after the first placement too. That run's patient was
// placed seated, then stood up with the shoulders at the top of the picture (no room left to lift), and after a pause
// came right up to the camera with the elbow on the bottom edge; placement stayed locked throughout and the calibration
// asked for lifts it couldn't measure. Skipped without the recording files (never committed: README there).
import { describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import { loadRecording } from "./loadRecording";
import { placementTimeline } from "./openingReplay";

const DIR = "lib/testing/recordings";
const A = `${DIR}/A-22AEC991-0-shoulder_flexion_left.json.gz`;
const B = `${DIR}/A-22AEC991-0b-shoulder_flexion_left.json.gz`;

describe.skipIf(!existsSync(A) || !existsSync(B))("placement keeps watching (run A-22AEC991)", () => {
  it("placed seated as live, then placed again within a few seconds of standing up with no room above the arm", () => {
    const tl = placementTimeline(loadRecording(A));
    const placedAt = tl.find((e) => e.state === "locked")!.t;
    expect(placedAt).toBeGreaterThan(50000);
    expect(placedAt).toBeLessThan(60000); // live: 56.5 s
    const lost = tl.find((e) => e.t > placedAt && e.issue === "arm_lost");
    expect(lost).toBeTruthy();
    // They stood up at about 69 s.
    expect(lost!.t).toBeGreaterThan(69000);
    expect(lost!.t).toBeLessThan(76000);
  });

  it("back up close after the pause: placement lost at once, and not placed again with the elbows on the bottom edge", () => {
    const tl = placementTimeline(loadRecording(B), { placed: true });
    const lost = tl.find((e) => e.issue === "arm_lost");
    expect(lost!.t).toBeLessThan(5000);
    // v0.118.0: placed again at 16.8 s before, on a hand raised to the face; its resting place is below the picture
    // (room for the resting hand, measurable.ts REST_REACH), so it stays unplaced.
    const again = tl.find((e) => e.t > lost!.t && e.state === "locked");
    expect(again).toBeUndefined();
  });
});

// v0.159.0 (the owner's curl run on 2026-12-28, A-0CE95CA1: "positioning … too finicky especially for right"): with the
// whole body asked of every exercise, standing side on the knees and feet kept slipping out of the picture's bottom, and
// Right Bicep Curl took 19.3 s to place ("I can't see your knees", "…so I can see your feet"). Arm exercises now need
// head to hips (the owner's choice).
const CURL = `${DIR}/A-0CE95CA1-1-elbow_flexion_right.json.gz`;
describe.skipIf(!existsSync(CURL))("arm exercises place on head to hips (run A-0CE95CA1)", () => {
  it("Right Bicep Curl places within 8 s and never asks for the knees or feet", async () => {
    const { setFullBody } = await import("@/lib/positioning/positionCoach");
    setFullBody(true);
    try {
      const tl = placementTimeline(loadRecording(CURL), { either: false });
      expect(tl.find((e) => e.state === "locked")!.t).toBeLessThan(8000);
      expect(tl.some((e) => e.issue === "need_point" || e.issue === "tilt_down")).toBe(false);
    } finally { setFullBody(false); }
  });
});
