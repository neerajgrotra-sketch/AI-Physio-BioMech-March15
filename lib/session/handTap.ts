// ============================================================
// lib/session/handTap.ts
// ============================================================
// A button on the camera picture that the patient presses with their hand,
// from where they sit or stand (v0.22.0, the owner's idea: the patient is a
// few metres away, walking to the screen and back is hard). The button sits
// beside the patient, a little above the shoulder, within an arm's reach;
// holding a wrist on it for DWELL_MS presses it (a ring fills meanwhile).
// Coordinates are the DISPLAY's (the preview is mirrored), 0..1 of the
// frame's width and height. Pure. Tested by handTap.test.ts.
// ============================================================

import type { PoseFrame, PoseLandmark } from "@/lib/types/pose";

export const DWELL_MS = 1000;   // hold the hand on the button this long (v0.25.1: was 1.2 s)
export const GAP_MS = 250;      // a brief miss (a tracking blip) doesn't restart it
export const MIN_SCORE = 0.35;

/** The button: centre (x by width, y by height) and radius (in frame heights). */
export type TapButton = { x: number; y: number; r: number; side?: "left" | "right" };

const seen = (p: PoseLandmark | undefined) => (p && (p.score ?? 1) >= MIN_SCORE ? p : null);

/**
 * Where the button goes for this frame: beside the patient on the side with
 * more room, out from the shoulder by about the arm's reach at 45° up.
 */
export function placeButton(frame: PoseFrame | null, mirrored = true, fixedSide?: "left" | "right"): TapButton | null {
  if (!frame?.personDetected) return null;
  const W = frame.sourceWidth ?? 1280, H = frame.sourceHeight ?? 720;
  const l = seen(frame.landmarks.left_shoulder), r = seen(frame.landmarks.right_shoulder);
  if (!l || !r) return null;
  const dx = (x: number) => (mirrored ? 1 - x : x) * W;
  const lx = dx(l.x), rx = dx(r.x), ly = l.y * H, ry = r.y * H;
  const sw = Math.hypot(lx - rx, ly - ry);
  if (sw < 0.04 * H) return null;
  const mx = (lx + rx) / 2, my = (ly + ry) / 2;
  // v0.24.2 (the owner: it jumped from side to side): a fixed side, the patient's dominant hand; without one,
  // the side with more room, kept once chosen (HandTap).
  const side = fixedSide ? (fixedSide === "right" ? 1 : -1) : W - mx >= mx ? 1 : -1;
  // v0.25.1 (the owner: top corner, a stretch for patients who can't reach high; small; moving): bigger, and at
  // chest height beside the patient, out of a resting hand's way.
  const rad = Math.max(0.6 * sw, 0.08 * H);
  const m = 8;
  const bx = Math.min(W - rad - m, Math.max(rad + m, mx + side * 1.7 * sw));
  const by = Math.min(H - rad - m, Math.max(rad + m, my + 0.5 * sw));
  return { x: bx / W, y: by / H, r: rad / H, side: side > 0 ? "right" : "left" };
}

/** Is a wrist on the button (with a little slack)? */
export function handOn(frame: PoseFrame | null, b: TapButton, mirrored = true): boolean {
  if (!frame?.personDetected) return false;
  const W = frame.sourceWidth ?? 1280, H = frame.sourceHeight ?? 720;
  for (const w of [frame.landmarks.left_wrist, frame.landmarks.right_wrist]) {
    const p = seen(w);
    if (!p) continue;
    const x = (mirrored ? 1 - p.x : p.x) * W, y = p.y * H;
    if (Math.hypot(x - b.x * W, y - b.y * H) <= b.r * H * 1.4) return true;
  }
  return false;
}

/**
 * The button over time: it follows the patient smoothly (so it doesn't jitter),
 * stays put while a hand is on it, and presses after DWELL_MS.
 */
export class HandTap {
  button: TapButton | null = null;
  private since: number | null = null;
  private lastOn = -Infinity;
  constructor(private dwellMs = DWELL_MS, private mirrored = true, private side?: "left" | "right") {}

  reset(side?: "left" | "right") { this.button = null; this.since = null; this.lastOn = -Infinity; if (side) this.side = side; }

  /** Feed a frame; `progress` 0..1 fills the ring, `pressed` once on the frame it completes. */
  update(nowMs: number, frame: PoseFrame | null): { progress: number; pressed: boolean } {
    const on = this.button ? handOn(frame, this.button, this.mirrored) : false;
    if (on) {
      this.since ??= nowMs;
      this.lastOn = nowMs;
    } else if (nowMs - this.lastOn > GAP_MS) {
      this.since = null;
      const target = placeButton(frame, this.mirrored, this.side);
      // Keep the first side chosen, so the button never jumps across the patient.
      if (target && !this.side) this.side = target.side;
      if (target) {
        // It stays where it was put (v0.25.1: it drifted as the patient moved); only a real move of the
        // patient (more than a sixth of the frame) brings it along.
        const b = this.button;
        if (!b || Math.hypot(b.x - target.x, b.y - target.y) > 0.16) this.button = target;
      }
    }
    const held = this.since === null ? 0 : nowMs - this.since;
    if (held >= this.dwellMs) {
      this.since = null;
      this.lastOn = -Infinity;
      return { progress: 1, pressed: true };
    }
    return { progress: held / this.dwellMs, pressed: false };
  }
}
