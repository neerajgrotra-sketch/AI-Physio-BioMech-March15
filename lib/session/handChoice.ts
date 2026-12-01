// ============================================================
// lib/session/handChoice.ts
// ============================================================
// Several hand buttons at once (v0.24.2, the physio's request: the patient
// answers "how was your session?" by touching a face on the camera with their
// hand). The buttons stand in a column beside the patient on one side (the
// dominant hand, mobility.ts buttonSide), out from the shoulder where a
// resting arm never reaches: the first one highest. Holding a wrist on one for
// DWELL_MS picks it. Display coordinates (the preview is mirrored). Pure.
// Tested by handChoice.test.ts.
// ============================================================

import type { PoseFrame } from "@/lib/types/pose";
import { GAP_MS, buttonRadius, handOn, type TapButton } from "@/lib/session/handTap";

/** v0.28.3 (run A-63D329CE: the faces took several tries): a shorter hold, and more slack round each face. */
export const CHOICE_DWELL_MS = 900;
export const CHOICE_SLACK = 1.45;

export function placeChoices(frame: PoseFrame | null, n: number, side: "left" | "right", mirrored = true): TapButton[] | null {
  if (!frame?.personDetected) return null;
  const W = frame.sourceWidth ?? 1280, H = frame.sourceHeight ?? 720;
  const l = frame.landmarks.left_shoulder, r = frame.landmarks.right_shoulder;
  if (!l || !r || (l.score ?? 1) < 0.35 || (r.score ?? 1) < 0.35) return null;
  const dx = (x: number) => (mirrored ? 1 - x : x) * W;
  const lx = dx(l.x), rx = dx(r.x), ly = l.y * H, ry = r.y * H;
  const sw = Math.hypot(lx - rx, ly - ry);
  if (sw < 0.04 * H) return null;
  const mx = (lx + rx) / 2, my = (ly + ry) / 2;
  const s = side === "right" ? 1 : -1;
  const rad = buttonRadius(sw, H);
  const gap = rad * 2.7; // room for each ring
  const m = 8;
  const clampX = (x: number) => Math.min(W - rad - m, Math.max(rad + m, x));
  const clampY = (y: number) => Math.min(H - rad - m, Math.max(rad + m, y));
  const top = my - 0.55 * sw; // v0.25.3: lower, clear of the question banner and easier to reach
  const near = clampX(mx + s * 1.75 * sw);   // the chosen (dominant) side
  const far = clampX(mx - s * 1.75 * sw);    // the other side
  // v0.25.3 (the owner: the column ran under the rep count): the first button on the other side, the rest stacked
  // on the chosen side, so three never share one column.
  if (n >= 3) {
    return Array.from({ length: n }, (_, i) => i === 0
      ? { x: far / W, y: clampY(top + gap * 0.5) / H, r: rad / H, side: (side === "right" ? "left" : "right") as "left" | "right" }
      : { x: near / W, y: clampY(top + (i - 1) * gap) / H, r: rad / H, side });
  }
  return Array.from({ length: n }, (_, i) => ({ x: near / W, y: clampY(top + i * gap) / H, r: rad / H, side }));
}

export class HandChoice {
  buttons: TapButton[] | null = null;
  private on: number | null = null;
  private since: number | null = null;
  private lastOn = -Infinity;
  private anchor: { x: number; y: number } | null = null;
  constructor(private n: number, private side: "left" | "right", private dwellMs = CHOICE_DWELL_MS, private mirrored = true) {}

  /** Feed a frame; `progress` per button (0..1), `picked` the index on the frame it completes. */
  update(nowMs: number, frame: PoseFrame | null): { progress: number[]; picked: number | null } {
    // Generous: the wrist within 1.45 radii, and only an elbow clearly nearer than the hand is refused.
    const hit = this.buttons ? this.buttons.findIndex((b) => handOn(frame, b, this.mirrored, CHOICE_SLACK, 0)) : -1;
    if (hit >= 0) {
      if (this.on !== hit) { this.on = hit; this.since = nowMs; }
      this.lastOn = nowMs;
    } else if (nowMs - this.lastOn > GAP_MS) {
      this.on = null;
      this.since = null;
      // v0.28.3 (run A-63D329CE): the faces stay where they were put. They used to follow the patient until a hand
      // was on one, so leaning towards a face moved it away. They move only if the patient really moves (the
      // shoulders' middle more than a fifth of the frame from where they were placed).
      const mid = shoulderMid(frame);
      if (!this.buttons || (mid && this.anchor && Math.hypot(mid.x - this.anchor.x, mid.y - this.anchor.y) > 0.2)) {
        const target = placeChoices(frame, this.n, this.side, this.mirrored);
        if (target && mid) { this.buttons = target; this.anchor = mid; }
      }
    }
    const progress = Array.from({ length: this.n }, (_, i) => (this.on === i && this.since !== null ? Math.min(1, (nowMs - this.since) / this.dwellMs) : 0));
    if (this.on !== null && progress[this.on] >= 1) {
      const picked = this.on;
      this.on = null; this.since = null; this.lastOn = -Infinity;
      return { progress, picked };
    }
    return { progress, picked: null };
  }
}

/** The middle of the shoulders, 0..1 of the frame (raw x; only used to tell whether the patient moved). */
function shoulderMid(frame: PoseFrame | null): { x: number; y: number } | null {
  const l = frame?.landmarks.left_shoulder, r = frame?.landmarks.right_shoulder;
  if (!frame?.personDetected || !l || !r || (l.score ?? 1) < 0.35 || (r.score ?? 1) < 0.35) return null;
  return { x: (l.x + r.x) / 2, y: (l.y + r.y) / 2 };
}
