import { describe, it, expect } from "vitest";
import { HandChoice, placeChoices } from "./handChoice";
import { DWELL_MS } from "./handTap";
import type { PoseFrame } from "@/lib/types/pose";

function frame(wrist?: { x: number; y: number }): PoseFrame {
  return {
    timestamp: 0, personDetected: true, sourceWidth: 1280, sourceHeight: 720,
    landmarks: {
      left_shoulder: { x: 0.55, y: 0.45, score: 0.9 }, right_shoulder: { x: 0.45, y: 0.45, score: 0.9 },
      left_wrist: { x: 0.56, y: 0.8, score: 0.9 }, right_wrist: wrist ? { ...wrist, score: 0.9 } : { x: 0.44, y: 0.8, score: 0.9 },
    },
  };
}

describe("hand choice (end-of-session feedback)", () => {
  it("three buttons in a column on the chosen side, first one highest, apart from each other", () => {
    const b = placeChoices(frame(), 3, "right")!;
    expect(b.every((x) => x.x > 0.5)).toBe(true);
    expect(b[0].y).toBeLessThan(b[1].y);
    expect(b[1].y).toBeLessThan(b[2].y);
    expect((b[1].y - b[0].y) * 720).toBeGreaterThan(b[0].r * 720 * 2); // no overlap
  });

  it("picks the button the hand is held on, after the dwell", () => {
    const c = new HandChoice(3, "right");
    c.update(0, frame());
    const target = c.buttons![1];
    const on = frame({ x: 1 - target.x, y: target.y });
    let picked: number | null = null, at = 0;
    for (let t = 33; t < 3000 && picked === null; t += 33) { picked = c.update(t, on).picked; at = t; }
    expect(picked).toBe(1);
    expect(at).toBeGreaterThanOrEqual(DWELL_MS);
  });

  it("resting hands pick nothing", () => {
    const c = new HandChoice(3, "left");
    let picked: number | null = null;
    for (let t = 0; t < 4000; t += 33) picked ??= c.update(t, frame()).picked;
    expect(picked).toBeNull();
  });
});
