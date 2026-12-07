// ============================================================
// lib/pose/skeletonShow.ts
// ============================================================
// Which body points the skeleton on the camera draws (v0.62.1, run A-C6F01AAD). The pose model always returns every
// point, guessing the ones it can't see; seated close to the camera, the hips, knees and ankles were guessed below the
// picture with scores flickering round 0.2-0.5, and the skeleton drew thin legs that jumped about ("trying hard to find
// the lower body"). Only points seen as well as the measurement needs, inside the picture, are drawn.
// Pure. Tested by skeletonShow.test.ts.
// ============================================================

export const SHOW_MIN_SCORE = 0.5;
/** Normalised coordinates may run this far past the edge (a wrist at the very top). */
export const SHOW_EDGE = 0.02;

export function showPoint(p: { x: number; y: number; score?: number | null; visibility?: number | null } | null | undefined): boolean {
  if (!p) return false;
  const s = p.score ?? p.visibility ?? 1;
  if (!(s >= SHOW_MIN_SCORE)) return false;
  return p.x >= -SHOW_EDGE && p.x <= 1 + SHOW_EDGE && p.y >= -SHOW_EDGE && p.y <= 1 + SHOW_EDGE;
}
