import { describe, it, expect } from "vitest";
import { CHOICE_DWELL_MS, HandChoice, placeChoices } from "./handChoice";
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
  it("three buttons: the first on the other side, two stacked on the chosen side, apart from each other", () => {
    const b = placeChoices(frame(), 3, "right")!;
    expect(b[0].x).toBeLessThan(0.5);
    expect(b[1].x).toBeGreaterThan(0.5);
    expect(b[2].x).toBeGreaterThan(0.5);
    expect(b[1].y).toBeLessThan(b[2].y);
    expect((b[2].y - b[1].y) * 720).toBeGreaterThan(b[1].r * 720 * 2); // no overlap
    const lefty = placeChoices(frame(), 3, "left")!;
    expect(lefty[0].x).toBeGreaterThan(0.5);
    expect(lefty[1].x).toBeLessThan(0.5);
  });

  it("picks the button the hand is held on, after the dwell", () => {
    const c = new HandChoice(3, "right");
    c.update(0, frame());
    const target = c.buttons![1];
    const on = frame({ x: 1 - target.x, y: target.y });
    let picked: number | null = null, at = 0;
    for (let t = 33; t < 3000 && picked === null; t += 33) { picked = c.update(t, on).picked; at = t; }
    expect(picked).toBe(1);
    expect(at).toBeGreaterThanOrEqual(CHOICE_DWELL_MS);
    expect(at).toBeLessThan(1200);
  });

  it("the faces stay put while the patient leans towards one (they used to move away)", () => {
    const c = new HandChoice(3, "right");
    c.update(0, frame());
    const before = c.buttons!.map((b) => ({ ...b }));
    // Leaning: the shoulders move a little to one side, the hand not yet on a face.
    const lean = frame();
    lean.landmarks.left_shoulder!.x += 0.08; lean.landmarks.right_shoulder!.x += 0.08;
    for (let t = 33; t < 2000; t += 33) c.update(t, lean);
    expect(c.buttons!.map((b) => b.x)).toEqual(before.map((b) => b.x));
    // Moving right across the room re-places them.
    const moved = frame();
    moved.landmarks.left_shoulder!.x -= 0.3; moved.landmarks.right_shoulder!.x -= 0.3;
    c.update(2100, moved);
    expect(c.buttons![0].x).not.toBe(before[0].x);
  });

  it("a hand a little off the face still counts (more slack)", () => {
    const c = new HandChoice(3, "right");
    c.update(0, frame());
    const t1 = c.buttons![1];
    const near = frame({ x: 1 - (t1.x + (t1.r * 720 * 1.3) / 1280), y: t1.y });
    let picked: number | null = null;
    for (let t = 33; t < 3000 && picked === null; t += 33) picked = c.update(t, near).picked;
    expect(picked).toBe(1);
  });

  it("close to the camera the faces stay a sensible size", () => {
    const close = frame();
    close.landmarks.left_shoulder!.x = 0.7; close.landmarks.right_shoulder!.x = 0.3; // shoulders 40% of the width
    const b = placeChoices(close, 3, "right")!;
    expect(b[0].r).toBeLessThanOrEqual(0.0751);
  });

  it("resting hands pick nothing", () => {
    const c = new HandChoice(3, "left");
    let picked: number | null = null;
    for (let t = 0; t < 4000; t += 33) picked ??= c.update(t, frame()).picked;
    expect(picked).toBeNull();
  });
});
