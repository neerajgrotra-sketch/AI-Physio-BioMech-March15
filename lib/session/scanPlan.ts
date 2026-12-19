// ============================================================
// lib/session/scanPlan.ts
// ============================================================
// Calibrate once (v0.31.0, the owner: "we should not be calibrating and scanning before every exercise. It is
// annoying and disrupting"). The session's exercises fall into body groups:
//   - "upper": arm raises (forward, out to the side) and side bends, facing the camera;
//   - "lower": knee extensions and sit to stand, side on.
// Each group is scanned (and, for arm raises, range-checked) once, at its first exercise. When the session switches
// group (arms, then legs) the new group is scanned once.
// v0.55.0 (station set-up): scans are kept per station (the position for the camera, lib/plan/sessionPlan.ts), the arm
// checks are one arm at a time (`reachChecksFor`), and whether a patient who moved, turned or was away must be
// re-checked is decided by lib/session/setupWatch.ts (no longer "away 8 s, scan everything again"). A scan that came out
// poor (dark, parts not seen) is done once more. Pure. Tested by scanPlan.test.ts.
// ============================================================

import { ruleFor } from "@/lib/exercises/rulebook";

export type ScanGroup = "upper" | "lower";

export function scanGroupOf(slug: string): ScanGroup | null {
  // v0.123.0 (rulebook R3): the exercise's rule (`group`).
  return ruleFor(slug)?.group ?? null;
}

export type ReachPlan = { kind: "forward" | "side"; side: "right" | "left" | "both" };

// v0.123.0 (rulebook R3): the lift the range check asks for is the exercise's rule (`calibration.reach`).
const armKind = (slug: string): "forward" | "side" | null => {
  const c = ruleFor(slug)?.calibration;
  return c && c.kind === "arm" ? c.reach : null;
};

/**
 * v0.55.0 (station set-up; run A-E3B09505: one check of both arms, reading the higher arm, took the right arm's lift
 * while the left was asked for, and the check was thrown away): the arm checks, one arm at a time. The movement is
 * the first arm exercise's; each arm a one-arm exercise uses is checked on its own, in the order they first come up.
 * A session with only both-arms raises has one check of both arms. Empty when the session has no arm raises.
 */
export function reachChecksFor(queue: Array<{ slug: string; side?: string | null }>): ReachPlan[] {
  const arms = queue.filter((q) => armKind(q.slug) !== null);
  if (!arms.length) return [];
  const kind = armKind(arms[0].slug)!;
  const sides: Array<"right" | "left"> = [];
  for (const q of arms) if ((q.side === "right" || q.side === "left") && !sides.includes(q.side)) sides.push(q.side);
  return sides.length ? sides.map((side) => ({ kind, side })) : [{ kind, side: "both" }];
}

/**
 * v0.121.0 (run A-22AEC991, the fifth: a re-check in Left Arm Out asked for forward lifts and refused the patient's
 * correct side lifts twice, "That went out to the side… lift it straight in front of you"): a check is for the movement
 * of the exercise it runs in. The planned checks keep the session's first arm movement; one run in an exercise with
 * another movement (a re-check in an out-to-the-side exercise) takes that exercise's.
 */
export function planFor(plan: ReachPlan, slug: string | null | undefined): ReachPlan {
  const k = armKind(slug ?? "");
  return k && k !== plan.kind ? { ...plan, kind: k } : plan;
}

/** Where a scan is kept: the exercise's station (its position for the camera; a second visit shares it), else its body
 *  group (captures and sessions planned before v0.54.0). */
export function scanKeyOf(slug: string, station?: string | null): string | null {
  if (station) return station.split("#")[0];
  return scanGroupOf(slug);
}

/** Keeps which stations have been scanned and which arm checks done, and why one must be done again. */
export class ScanPlan {
  private scanned = new Set<string>();
  private reached = new Set<number>();
  private retried = new Set<string>();
  /** The arm checks are being done again (a re-check): every one of them is said briefly. */
  again = false;

  /** This station (or group) still needs its scan. */
  needsScan(k: string | null): boolean { return k !== null && !this.scanned.has(k); }
  markScanned(k: string) { this.scanned.add(k); }
  /** Scan this station again (a re-check). */
  unscan(k: string) { this.scanned.delete(k); }

  /** The next arm check still to come (an index into the checks), or null. */
  nextReach(count: number): number | null {
    for (let i = 0; i < count; i++) if (!this.reached.has(i)) return i;
    return null;
  }
  /** Some arm check is still to come. */
  needsReach(count: number): boolean { return this.nextReach(count) !== null; }
  markReached(i: number) { this.reached.add(i); }
  /** Do the arm checks again (a re-check: the patient moved, turned, or came back after a while). */
  recheckArms() { this.reached.clear(); this.again = true; }

  /** A poor scan: scan this station once more (only once, so a dim room never loops). Returns whether it will. */
  retryPoor(k: string): boolean {
    if (this.retried.has(k)) return false;
    this.retried.add(k);
    this.scanned.delete(k);
    return true;
  }

  /** Start over (a fresh session). */
  reset() { this.scanned.clear(); this.reached.clear(); this.retried.clear(); this.again = false; }
}
