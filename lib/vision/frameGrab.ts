// ============================================================
// lib/vision/frameGrab.ts
// ============================================================
// One still picture for Leena's look (v0.56.0): the current camera frame, IMAGE_WIDTH wide, with the face
// pixelated (lib/vision/look.ts faceBox) before it leaves the browser, as a JPEG data URL. Pixelated by drawing the
// face box down to a few pixels and back up without smoothing (works where canvas filters don't, e.g. Safari).
// Null when there is no frame or no face can be found to pixelate: then nothing is sent. v0.61.0: the faces of
// everyone else the pose model sees are pixelated too.
// ============================================================

import type { PoseLandmarksMap } from "@/lib/types/pose";
import { IMAGE_WIDTH, faceBox } from "@/lib/vision/look";

const BLOCKS = 6; // the face becomes about 6 x 7 blocks

/** Pixelate one box of the canvas (picture fractions). */
function pixelate(canvas: HTMLCanvasElement, c: CanvasRenderingContext2D, box: { x: number; y: number; w: number; h: number }): boolean {
  const W = canvas.width, H = canvas.height;
  const bx = Math.floor(box.x * W), by = Math.floor(box.y * H);
  const bw = Math.max(1, Math.ceil(box.w * W)), bh = Math.max(1, Math.ceil(box.h * H));
  // Halve step by step with smoothing, so each block is the average of the face under it (one big step samples
  // single pixels and lets detail through).
  let src: HTMLCanvasElement = canvas, sx = bx, sy = by, sw = bw, sh = bh;
  const outH = Math.max(1, Math.round(BLOCKS * bh / bw));
  for (;;) {
    const nw = Math.max(BLOCKS, Math.floor(sw / 2)), nh = Math.max(outH, Math.floor(sh / 2));
    const step = document.createElement("canvas");
    step.width = nw; step.height = nh;
    const t = step.getContext("2d");
    if (!t) return false;
    t.imageSmoothingEnabled = true;
    t.imageSmoothingQuality = "high";
    t.drawImage(src, sx, sy, sw, sh, 0, 0, nw, nh);
    src = step; sx = 0; sy = 0; sw = nw; sh = nh;
    if (nw === BLOCKS && nh === outH) break;
  }
  c.imageSmoothingEnabled = false;
  c.drawImage(src, 0, 0, src.width, src.height, bx, by, bw, bh);
  c.imageSmoothingEnabled = true;
  return true;
}

/**
 * The frame with the patient's face pixelated (needed: no face found, nothing is sent) and, since v0.61.0, every
 * other person's face the pose model found too (`others`).
 */
export function grabFrame(video: HTMLVideoElement | null, landmarks: PoseLandmarksMap, others: PoseLandmarksMap[] = []): string | null {
  try {
    if (!video || !video.videoWidth || !video.videoHeight || typeof document === "undefined") return null;
    const aspect = video.videoWidth / video.videoHeight;
    const box = faceBox(landmarks, aspect);
    if (!box) return null;
    const W = IMAGE_WIDTH, H = Math.round(IMAGE_WIDTH / aspect);
    const canvas = document.createElement("canvas");
    canvas.width = W; canvas.height = H;
    const c = canvas.getContext("2d");
    if (!c) return null;
    c.drawImage(video, 0, 0, W, H);
    if (!pixelate(canvas, c, box)) return null;
    for (const o of others) { const b = faceBox(o, aspect); if (b && !pixelate(canvas, c, b)) return null; }
    return canvas.toDataURL("image/jpeg", 0.72);
  } catch { return null; }
}
