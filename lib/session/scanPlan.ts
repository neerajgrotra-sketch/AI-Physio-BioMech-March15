// ============================================================
// lib/session/scanPlan.ts
// ============================================================
// Calibrate once (v0.31.0, the owner: "we should not be calibrating and scanning before every exercise. It is
// annoying and disrupting"). The session's exercises fall into body groups:
//   - "upper": arm raises (forward, out to the side) and side bends, facing the camera;
//   - "lower": knee extensions and sit to stand, side on.
// Each group is scanned (and, for arm raises, range-checked) once, at its first exercise. When the session switches
// group (arms, then legs) the new group is scanned once. A patient who was away from the camera for a while, or a scan
// that came out poor (dark, parts not seen), is scanned again.
// The one quick check of the upper group is done with both arms when the session uses both (one-arm exercises for each
// side, or a both-arms exercise): its per-arm readings serve every arm exercise. Pure. Tested by scanPlan.test.ts.
// ============================================================

export type ScanGroup = "upper" | "lower";

export function scanGroupOf(slug: string): ScanGroup | null {
  if (slug.startsWith("shoulder_") || slug.startsWith("standing_side_bend")) return "upper";
  if (slug.startsWith("knee_extension") || slug === "sit_to_stand") return "lower";
  return null;
}

export type ReachPlan = { kind: "forward" | "side"; side: "right" | "left" | "both" };

const armKind = (slug: string): "forward" | "side" | null =>
  slug.startsWith("shoulder_flexion") ? "forward" : slug.startsWith("shoulder_abduction") ? "side" : null;

/**
 * The upper group's one quick check: the movement of its first arm exercise, with both arms when the group uses both.
 * Null when the session has no arm raises.
 */
export function reachPlanFor(queue: Array<{ slug: string; side?: string | null }>): ReachPlan | null {
  const arms = queue.filter((q) => armKind(q.slug) !== null);
  if (!arms.length) return null;
  const sides = new Set(arms.map((q) => (q.side === "left" || q.side === "right" ? q.side : "both")));
  const both = sides.has("both") || (sides.has("left") && sides.has("right"));
  const first = arms[0];
  return { kind: armKind(first.slug)!, side: both ? "both" : (first.side as "right" | "left") };
}

/** Away from the camera this long, the patient is scanned again on returning (the setting may have changed). */
export const RESCAN_AWAY_MS = 8000;

/** Keeps which groups have been scanned (and range-checked), and why a group must be scanned again. */
export class ScanPlan {
  private scanned = new Set<ScanGroup>();
  private checked = false;
  private retried = new Set<ScanGroup>();

  /** This group still needs its scan. */
  needsScan(g: ScanGroup | null): boolean { return g !== null && !this.scanned.has(g); }
  markScanned(g: ScanGroup) { this.scanned.add(g); }

  /** The upper group's one quick check is still to come. */
  needsReach(): boolean { return !this.checked; }
  markReached() { this.checked = true; }

  /** The patient was away for `awayMs`: scan every group again next time (the quick check is kept). */
  noteAway(awayMs: number): boolean {
    if (awayMs < RESCAN_AWAY_MS || this.scanned.size === 0) return false;
    this.scanned.clear();
    return true;
  }

  /** A poor scan: scan this group once more (only once, so a dim room never loops). Returns whether it will. */
  retryPoor(g: ScanGroup): boolean {
    if (this.retried.has(g)) return false;
    this.retried.add(g);
    this.scanned.delete(g);
    return true;
  }

  /** Start over (a fresh session). */
  reset() { this.scanned.clear(); this.checked = false; this.retried.clear(); }
}
