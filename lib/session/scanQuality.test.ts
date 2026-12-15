import { describe, expect, it } from "vitest";
import { ScanQuality, nearSide, scanPoints } from "@/lib/session/scanQuality";

// v0.112.0 (run A-AF4BADA2: "poor, seen 0%, least seen: left_knee, left_ankle" with the right side to the camera).
const side = (near: "left" | "right") => {
  const far = near === "left" ? "right" : "left";
  return { landmarks: {
    left_shoulder: { x: 0.6, y: 0.3, score: 1 }, right_shoulder: { x: 0.58, y: 0.3, score: 1 },
    left_hip: { x: 0.6, y: 0.6, score: 1 }, right_hip: { x: 0.58, y: 0.6, score: 1 },
    [`${near}_knee`]: { x: 0.45, y: 0.6, score: 0.95 }, [`${near}_ankle`]: { x: 0.45, y: 0.8, score: 0.95 },
    [`${far}_knee`]: { x: 0.46, y: 0.6, score: 0.4 }, [`${far}_ankle`]: { x: 0.46, y: 0.8, score: 0.3 },
  } };
};

describe("the lower-body scan needs the leg the camera sees", () => {
  it("picks the near side", () => {
    expect(nearSide(side("right"))).toBe("right");
    expect(scanPoints("lower", side("left"))).toEqual(["left_shoulder", "left_hip", "left_knee", "left_ankle"]);
  });
  it("a far leg the model only guesses doesn't make the scan poor", () => {
    const q = new ScanQuality("lower", "test");
    for (let i = 0; i < 60; i++) q.addFrame(side("right"));
    const s = q.summary();
    expect(s.seenPct).toBe(100);
    expect(s.visibility).toBe("good");
    expect(s.missing).toEqual([]);
  });
  it("a near leg not seen still makes it poor", () => {
    const q = new ScanQuality("lower", "test");
    const f = side("right");
    f.landmarks.right_ankle = { x: 0.45, y: 0.8, score: 0.2 };
    f.landmarks.left_ankle = { x: 0.46, y: 0.8, score: 0.2 };
    for (let i = 0; i < 60; i++) q.addFrame(f);
    expect(q.summary().visibility).toBe("poor");
    expect(q.summary().missing).toContain("ankle");
  });
});
