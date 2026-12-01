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

// Hold the hand on the button this long. v0.25.2 (run A-72FF7C2C, the owner: "it needs to be held for the green circle to
// complete"): 1.5 s, and only a hand reaching into it, with the body still, counts.
export const DWELL_MS = 1500;
export const GAP_MS = 250;      // a brief miss (a tracking blip) doesn't restart it
export const MIN_SCORE = 0.35;

/** The button: centre (x by width, y by height) and radius (in frame heights). */
export type TapButton = { x: number; y: number; r: number; side?: "left" | "right" };

const seen = (p: PoseLandmark | undefined) => (p && (p.score ?? 1) >= MIN_SCORE ? p : null);

/**
 * Where the button goes for this frame: beside the patient on the side with
 * more room, out from the shoulder by about the arm's reach at 45° up.
 */
/** A hand button's radius in pixels: 0.3 shoulder widths, kept between 4.5% and 7.5% of the frame's height. */
export const buttonRadius = (sw: number, H: number) => Math.min(0.075 * H, Math.max(0.045 * H, 0.3 * sw));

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
  // v0.28.3 (run A-63D329CE, the owner: "so big it looks weird"): sized by the frame, not only the shoulders, so a
  // patient close to the camera doesn't get a button a third of the picture high.
  const rad = buttonRadius(sw, H);
  const m = 8;
  const bx = Math.min(W - rad - m, Math.max(rad + m, mx + side * 1.7 * sw));
  const by = Math.min(H - rad - m, Math.max(rad + m, my + 0.5 * sw));
  return { x: bx / W, y: by / H, r: rad / H, side: side > 0 ? "right" : "left" };
}

/**
 * Is a hand on the button? The wrist must be inside it AND nearer to it than its own elbow (v0.25.2: an elbow crossing
 * the button while the patient moved back counted). Display coordinates.
 */
export function handOn(frame: PoseFrame | null, b: TapButton, mirrored = true, slack = 1.1, elbowMargin = 0.25): boolean {
  if (!frame?.personDetected) return false;
  const W = frame.sourceWidth ?? 1280, H = frame.sourceHeight ?? 720;
  const bx = b.x * W, by = b.y * H, r = b.r * H;
  for (const s of ["left", "right"] as const) {
    const w = seen(frame.landmarks[`${s}_wrist`]);
    if (!w) continue;
    const x = (mirrored ? 1 - w.x : w.x) * W, y = w.y * H;
    const dW = Math.hypot(x - bx, y - by);
    if (dW > r * slack) continue;
    const e = seen(frame.landmarks[`${s}_elbow`]);
    if (e) {
      const ex = (mirrored ? 1 - e.x : e.x) * W, ey = e.y * H;
      if (Math.hypot(ex - bx, ey - by) < dW + elbowMargin * r) continue; // the elbow, not the hand, is at the button
    }
    return true;
  }
  return false;
}

/** Where the shoulders' middle is (display pixels), to tell a still patient from one moving. */
function bodyAt(frame: PoseFrame | null, mirrored: boolean): { x: number; y: number; sw: number } | null {
  if (!frame?.personDetected) return null;
  const W = frame.sourceWidth ?? 1280, H = frame.sourceHeight ?? 720;
  const l = seen(frame.landmarks.left_shoulder), r = seen(frame.landmarks.right_shoulder);
  if (!l || !r) return null;
  const lx = (mirrored ? 1 - l.x : l.x) * W, rx = (mirrored ? 1 - r.x : r.x) * W;
  return { x: (lx + rx) / 2, y: ((l.y + r.y) / 2) * H, sw: Math.hypot(lx - rx, (l.y - r.y) * H) };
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
  private bodyStart: { x: number; y: number; sw: number } | null = null;

  update(nowMs: number, frame: PoseFrame | null): { progress: number; pressed: boolean } {
    const on = this.button ? handOn(frame, this.button, this.mirrored) : false;
    // The body must stay put while the hand is held there: moving into place isn't a press (v0.25.2).
    const body = bodyAt(frame, this.mirrored);
    if (on && this.since !== null && body && this.bodyStart
      && Math.hypot(body.x - this.bodyStart.x, body.y - this.bodyStart.y) > 0.3 * this.bodyStart.sw) {
      this.since = nowMs;
      this.bodyStart = body;
    }
    if (on) {
      if (this.since === null) { this.since = nowMs; this.bodyStart = body; }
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
