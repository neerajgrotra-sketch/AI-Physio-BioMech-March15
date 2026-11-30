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
import { DWELL_MS, GAP_MS, handOn, type TapButton } from "@/lib/session/handTap";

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
  const rad = Math.max(0.38 * sw, 0.05 * H);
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
  constructor(private n: number, private side: "left" | "right", private dwellMs = DWELL_MS, private mirrored = true) {}

  /** Feed a frame; `progress` per button (0..1), `picked` the index on the frame it completes. */
  update(nowMs: number, frame: PoseFrame | null): { progress: number[]; picked: number | null } {
    const hit = this.buttons ? this.buttons.findIndex((b) => handOn(frame, b, this.mirrored)) : -1;
    if (hit >= 0) {
      if (this.on !== hit) { this.on = hit; this.since = nowMs; }
      this.lastOn = nowMs;
    } else if (nowMs - this.lastOn > GAP_MS) {
      this.on = null;
      this.since = null;
      // Follow the patient while no hand is on a button (smoothly, so the faces don't jitter).
      const target = placeChoices(frame, this.n, this.side, this.mirrored);
      if (target) {
        const b = this.buttons;
        this.buttons = !b || Math.hypot(b[0].x - target[0].x, b[0].y - target[0].y) > 0.25 ? target
          : target.map((t, i) => ({ ...t, x: b[i].x * 0.9 + t.x * 0.1, y: b[i].y * 0.9 + t.y * 0.1, r: b[i].r * 0.9 + t.r * 0.1 }));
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
