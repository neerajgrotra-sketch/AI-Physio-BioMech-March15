// ============================================================
// lib/library/review.ts
// ============================================================
// The physio's review screen (docs/ARCHITECTURE.md D4, step 0b PR 4): the attempts found in a recording's angle, the
// engine's verdict on each (from replaying it, lib/testing/replay.ts), and the stage a review moves the recording to.
// An attempt is the angle rising past the exercise's start line and coming back below its finish line (the same lines
// the rep engine uses, after calibration), so a physio can jump to each one, and their grade is tied to its time.
// Pure. Tested by review.test.ts.
// ============================================================

import type { Fault } from "@/lib/testing/labels";
import type { RecEvent } from "@/lib/testing/recording";
import type { Stage } from "@/lib/library/library";

export type Grade = "full" | "partial" | "attempted" | "would_not_count";
export const GRADES: Grade[] = ["full", "partial", "attempted", "would_not_count"];
export const GRADE_LABEL: Record<Grade, string> = {
  full: "Full", partial: "Partial", attempted: "Attempted", would_not_count: "Would not count",
};

export type Found = { fromMs: number; toMs: number; peak: number; peakAtMs: number };

/** Lifts shorter than this, or that rise less than this past the start line, are noise, not attempts. */
export const MIN_ATTEMPT_MS = 400;
export const MIN_RISE_DEG = 5;

/** Rising again this much after coming at least half way down starts a new attempt (like the engine's re-arm). */
export const REARM_RISE_DEG = 15;

/**
 * The attempts in an angle series: from where it rises past `start` to where it comes back below `finish` (or the
 * recording ends), or to the low point when it came at least half way down and rose again by REARM_RISE_DEG (the
 * next attempt starts there). Missing readings (null) neither start nor end an attempt.
 */
export function findAttempts(t: number[], metric: Array<number | null>, start: number, finish: number): Found[] {
  const out: Found[] = [];
  let cur: Found | null = null;
  let low: { v: number; at: number } | null = null; // the lowest point since the peak
  const end = (at: number) => {
    if (cur && at - cur.fromMs >= MIN_ATTEMPT_MS && cur.peak >= start + MIN_RISE_DEG) out.push({ ...cur, toMs: at });
    cur = null; low = null;
  };
  for (let i = 0; i < metric.length; i++) {
    const v = metric[i];
    if (v === null || !Number.isFinite(v)) continue;
    if (!cur) {
      if (v > start) cur = { fromMs: t[i], toMs: t[i], peak: v, peakAtMs: t[i] };
      continue;
    }
    if (v < finish) { end(t[i]); continue; }
    if (v > cur.peak && !low) { cur.peak = v; cur.peakAtMs = t[i]; continue; }
    if (!low || v < low.v) low = v < cur.peak ? { v, at: t[i] } : low;
    const halfWay = low && cur.peak - low.v >= (cur.peak - start) / 2;
    if (low && halfWay && v - low.v >= REARM_RISE_DEG) {
      const at = low.at;
      end(at);
      cur = { fromMs: at, toMs: at, peak: v, peakAtMs: t[i] };
    } else if (low && !halfWay && v > cur.peak) {
      cur.peak = v; cur.peakAtMs = t[i]; low = null;
    }
  }
  if (cur) end(t[t.length - 1] ?? 0);
  return out;
}

export type Verdict = { kind: "counted" } | { kind: "missed"; reason: string | null } | { kind: "none" };

/** The engine's events placed on the attempts: an event belongs to the attempt it happened in (or just after). */
export function verdicts(found: Found[], events: RecEvent[], graceMs = 1500): { per: Verdict[]; extra: RecEvent[] } {
  const per: Verdict[] = found.map(() => ({ kind: "none" }));
  const extra: RecEvent[] = [];
  for (const e of events) {
    let k = found.findIndex((a) => e.t >= a.fromMs && e.t <= a.toMs);
    if (k < 0) k = found.findIndex((a) => e.t > a.toMs && e.t <= a.toMs + graceMs && per[found.indexOf(a)].kind === "none");
    if (k < 0 || per[k].kind !== "none") { extra.push(e); continue; }
    per[k] = e.kind === "rep" ? { kind: "counted" } : { kind: "missed", reason: e.reason ?? null };
  }
  return { per, extra };
}

/** The engine's failure reasons in plain words. */
export const REASON_WORDS: Record<string, string> = {
  failed_form: "form (out of plane)", failed_straight_arm: "bent elbow", failed_height: "too low", failed_hold: "not held",
  failed_isolation: "other arm moved", failed_bilateral_participation: "one side only", failed_balance: "leaned",
};
export const verdictText = (v: Verdict) =>
  v.kind === "counted" ? "Counted" : v.kind === "missed" ? `Missed: ${REASON_WORDS[v.reason ?? ""] ?? v.reason ?? "no reason"}` : "No verdict";

/** The stage after a physio saves a review: the first reviewer makes it "reviewed", another one "second_review". */
export function stageAfterReview(current: Stage, otherReviewers: number): Stage {
  if (current === "in_dataset") return current;
  if (otherReviewers > 0) return current === "second_review" ? current : "second_review";
  return current === "second_review" ? current : "reviewed";
}

/** One attempt as the physio marks it. */
export type PhysioMark = {
  reached: boolean; held: boolean; faults: Fault[]; grade: Grade | null; comment: string;
};

/** A starting point for an attempt's marks: the physio's own earlier marks, else the script's label, else blank. */
export function startingMark(
  own: { reached: boolean | null; held: boolean | null; faults: string[]; grade: string | null; comment: string | null } | undefined,
  script: { reached: boolean | null; held: boolean | null; faults: string[] } | undefined,
): PhysioMark {
  const src = own ?? script;
  const grade = own?.grade && (GRADES as string[]).includes(own.grade) ? (own.grade as Grade) : null;
  return {
    reached: src?.reached ?? true,
    held: src?.held ?? true,
    faults: (src?.faults ?? []) as Fault[],
    grade,
    comment: own?.comment ?? "",
  };
}
