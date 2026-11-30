import { describe, it, expect } from "vitest";
import { HandTap, placeButton, handOn, DWELL_MS } from "./handTap";
import type { PoseFrame } from "@/lib/types/pose";

// A patient in the middle of a 1280 x 720 frame, shoulders 0.2 of the width apart (raw, unmirrored).
function frame(wrist?: { x: number; y: number }): PoseFrame {
  return {
    timestamp: 0, personDetected: true, sourceWidth: 1280, sourceHeight: 720,
    landmarks: {
      left_shoulder: { x: 0.6, y: 0.5, score: 0.9 }, right_shoulder: { x: 0.4, y: 0.5, score: 0.9 },
      left_wrist: { x: 0.62, y: 0.85, score: 0.9 }, right_wrist: wrist ? { ...wrist, score: 0.9 } : { x: 0.38, y: 0.85, score: 0.9 },
    },
  };
}

describe("hand tap button", () => {
  it("sits beside the patient at chest height (v0.25.1: no stretching up), inside the frame", () => {
    const b = placeButton(frame())!;
    expect(b).not.toBeNull();
    expect(b.y).toBeGreaterThan(0.5);   // below the shoulders
    expect(b.y).toBeLessThan(0.8);      // above the resting hands
    expect(Math.abs(b.x - 0.5)).toBeGreaterThan(0.2);
    expect(b.x - (b.r * 720) / 1280).toBeGreaterThan(0);
  });

  it("resting hands are not on it", () => {
    const b = placeButton(frame())!;
    expect(handOn(frame(), b)).toBe(false);
  });

  it("presses after the hand is held on it, not before", () => {
    const tap = new HandTap();
    tap.update(0, frame());
    const b = tap.button!;
    // Display -> raw x (the preview is mirrored).
    const on = frame({ x: 1 - b.x, y: b.y });
    let pressedAt = -1;
    for (let t = 33; t <= 3000; t += 33) {
      const r = tap.update(t, on);
      if (r.pressed) { pressedAt = t; break; }
    }
    expect(pressedAt).toBeGreaterThanOrEqual(DWELL_MS);
    expect(pressedAt).toBeLessThan(DWELL_MS + 100);
  });

  it("a hand passing through doesn't press it", () => {
    const tap = new HandTap();
    tap.update(0, frame());
    const b = tap.button!;
    const on = frame({ x: 1 - b.x, y: b.y });
    let pressed = false;
    for (let t = 33; t <= 600; t += 33) pressed ||= tap.update(t, on).pressed;
    for (let t = 633; t <= 3000; t += 33) pressed ||= tap.update(t, frame()).pressed;
    expect(pressed).toBe(false);
  });
});

describe("v0.24.2: the button stays on one side", () => {
  it("a fixed side (the dominant hand) wins over the roomier side", () => {
    const b = placeButton(frame(), true, "left")!;
    expect(b.x).toBeLessThan(0.5);
    expect(placeButton(frame(), true, "right")!.x).toBeGreaterThan(0.5);
  });
  it("without one, the first side chosen is kept when the patient moves", () => {
    const tap = new HandTap();
    tap.update(0, frame());
    const first = tap.button!.side;
    // The patient shifts far to the other side of the frame.
    const moved = frame();
    for (const k of ["left_shoulder", "right_shoulder", "left_wrist", "right_wrist"] as const) moved.landmarks[k] = { ...moved.landmarks[k]!, x: moved.landmarks[k]!.x + (first === "right" ? 0.3 : -0.3) };
    for (let t = 300; t < 3000; t += 33) tap.update(t, moved);
    expect(tap.button!.side).toBe(first);
  });
});
