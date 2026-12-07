// ============================================================
// lib/review/runs.ts — one line per session run, for the physio (v0.65.0, docs/SESSION_REVIEW.md step 2)
// ============================================================
// Each `session_results` row is one run of an assignment (a session can be continued or run again). The patient's page
// and the clinic's "To review" list show every run with its numbers: when, how it ended, exercises done, reps counted,
// the score, reach as a share of the target, the commonest faults, how the patient felt, and whether a physio has
// reviewed it. Pure, tested by runs.test.ts.
// ============================================================

import { reachPct } from "@/lib/portal/portal";

export type RunExercise = {
  slug: string | null;
  reps_prescribed: number | null;
  reps_successful: number | null;
  avg_metric_degrees: number | null;
  target_metric_degrees: number | null;
  failed_hold_count?: number | null;
  failed_height_count?: number | null;
  failed_balance_count?: number | null;
  failed_isolation_count?: number | null;
  movement_timeline?: unknown;
};

export type RunRow = {
  id: string;
  prescription_id: string | null;
  patient_id: string | null;
  started_at: string;
  duration_ms: number | null;
  mobility_score: number | null;
  patient_feedback: string | null;
  physio_reviewed: boolean | null;
  reviewed_at?: string | null;
  exercises: RunExercise[];
};

export type Fault = { reason: string; words: string; n: number };

export type RunSummary = {
  id: string;
  sessionId: string | null;
  at: string;
  minutes: number | null;
  /** complete: every exercise of the session done in full in this run; part: some; none: no rep counted. */
  ended: "complete" | "part" | "none";
  /** Exercises done in full in this run, of the session's (or of the run's when the session is unknown). */
  exercisesDone: number;
  exercisesTotal: number;
  reps: number;
  repsPlanned: number;
  score: number | null;
  /** The average share of the target reached, over exercises with an angle (null when none). */
  reach: number | null;
  faults: Fault[];
  feeling: string | null;
  reviewed: boolean;
  reviewedAt: string | null;
};

/** Failure reasons in the physio's words. */
export const FAULT_WORDS: Record<string, string> = {
  failed_height: "short of target",
  failed_hold: "hold not kept",
  failed_balance: "lost balance / leaned",
  failed_isolation: "other arm moved",
  failed_form: "wrong direction",
  failed_straight_arm: "bent elbow",
  failed_bilateral_participation: "one side only",
};

/** Each failure reason and how often, from the rep timelines (else the failure counts), commonest first. */
export function faultsOf(exercises: RunExercise[], top = 3): Fault[] {
  const n = new Map<string, number>();
  const add = (k: string, v = 1) => n.set(k, (n.get(k) ?? 0) + v);
  for (const e of exercises) {
    const tl = Array.isArray(e.movement_timeline) ? (e.movement_timeline as Array<{ outcome?: string; failureReason?: string | null }>) : null;
    if (tl && tl.length) {
      for (const r of tl) if (r?.outcome === "failed" && typeof r.failureReason === "string") add(r.failureReason);
    } else {
      if (e.failed_height_count) add("failed_height", e.failed_height_count);
      if (e.failed_hold_count) add("failed_hold", e.failed_hold_count);
      if (e.failed_balance_count) add("failed_balance", e.failed_balance_count);
      if (e.failed_isolation_count) add("failed_isolation", e.failed_isolation_count);
    }
  }
  return Array.from(n.entries())
    .map(([reason, count]) => ({ reason, words: FAULT_WORDS[reason] ?? reason.replace(/^failed_/, "").replace(/_/g, " "), n: count }))
    .sort((a, b) => b.n - a.n || a.reason.localeCompare(b.reason))
    .slice(0, top);
}

/** One run's numbers. `sessionTotal` is how many exercises the session has (null if unknown). */
export function runSummary(r: RunRow, sessionTotal: number | null): RunSummary {
  const ex = r.exercises;
  const reps = ex.reduce((a, e) => a + (e.reps_successful ?? 0), 0);
  const repsPlanned = ex.reduce((a, e) => a + (e.reps_prescribed ?? 0), 0);
  const done = ex.filter((e) => (e.reps_prescribed ?? 0) > 0 && (e.reps_successful ?? 0) >= (e.reps_prescribed ?? 0)).length;
  const total = sessionTotal && sessionTotal >= ex.length ? sessionTotal : ex.length;
  const reaches = ex.map((e) => (e.slug ? reachPct(e.slug, e.avg_metric_degrees, e.target_metric_degrees) : null)).filter((v): v is number => v !== null);
  return {
    id: r.id,
    sessionId: r.prescription_id,
    at: r.started_at,
    minutes: r.duration_ms ? Math.max(1, Math.round(r.duration_ms / 60000)) : null,
    ended: reps === 0 ? "none" : done >= total && total > 0 ? "complete" : "part",
    exercisesDone: done,
    exercisesTotal: total,
    reps,
    repsPlanned,
    score: reps > 0 && typeof r.mobility_score === "number" ? Math.round(r.mobility_score) : null,
    reach: reaches.length ? Math.round(reaches.reduce((a, b) => a + b, 0) / reaches.length) : null,
    faults: faultsOf(ex),
    feeling: r.patient_feedback,
    reviewed: !!r.physio_reviewed,
    reviewedAt: r.reviewed_at ?? null,
  };
}

/** The status words for a run. */
export function endedWords(s: RunSummary): string {
  if (s.ended === "none") return "No reps counted";
  if (s.ended === "complete") return "Completed";
  return `${s.exercisesDone} of ${s.exercisesTotal} exercises done`;
}

/** Runs waiting for a physio's review, newest first. Runs with nothing counted aren't worth reviewing. */
export function toReview(runs: RunSummary[]): RunSummary[] {
  return runs.filter((r) => !r.reviewed && r.ended !== "none").sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}
