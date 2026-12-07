// ============================================================
// lib/patient/overview.ts — the numbers at the top of a patient's page (v0.70.0, pure)
// ============================================================
// The owner: the patient panel was a skinny drawer with everything stacked in it, and "protocol assignment is most
// important". The page (PatientProfilePanel in app/admin/page.tsx) now leads with what needs doing: sessions waiting
// for the patient (the ones already under way first), runs to review, and the last time they exercised. Tested by
// overview.test.ts.
// ============================================================

import { isToDo, outcomeOf, type OutcomeInput } from "@/lib/session/outcome";

export type OverviewSession = OutcomeInput & { id: string; created_at: string; paused_at?: string | null };
export type OverviewRun = { at: string; reviewed: boolean; ended: "complete" | "part" | "none"; score: number | null };

export type PatientOverview = {
  total: number;
  toDo: number;
  completed: number;
  /** Completed of all assigned, or null with none. */
  rate: number | null;
  toReview: number;
  lastRunAt: string | null;
  /** The average score of the last few runs that counted reps, or null. */
  recentScore: number | null;
};

const RECENT_RUNS = 5;

/** A run the physio still has to look at (runs with nothing done aren't worth a review). */
export const needsReview = (r: OverviewRun) => !r.reviewed && r.ended !== "none";

export function patientOverview(sessions: OverviewSession[], runs: OverviewRun[]): PatientOverview {
  const toDo = sessions.filter((s) => isToDo(s)).length;
  const completed = sessions.filter((s) => s.status === "completed" && !isToDo(s)).length;
  const newest = [...runs].sort((a, b) => b.at.localeCompare(a.at));
  const scored = newest.filter((r) => r.score !== null).slice(0, RECENT_RUNS);
  return {
    total: sessions.length,
    toDo,
    completed,
    rate: sessions.length ? Math.round((completed / sessions.length) * 100) : null,
    toReview: runs.filter(needsReview).length,
    lastRunAt: newest[0]?.at ?? null,
    recentScore: scored.length ? Math.round(scored.reduce((n, r) => n + (r.score as number), 0) / scored.length) : null,
  };
}

/** Sessions waiting for the patient, the ones already started first (most recent activity first), then the oldest assigned. */
export function upNext<T extends OverviewSession>(sessions: T[]): T[] {
  const started = (s: T) => outcomeOf(s) !== "not_started";
  const activity = (s: T) => s.paused_at ?? s.created_at;
  return sessions.filter((s) => isToDo(s)).sort((a, b) =>
    Number(started(b)) - Number(started(a))
    || (started(a) ? activity(b).localeCompare(activity(a)) : a.created_at.localeCompare(b.created_at)));
}

/** "today", "yesterday", "3 days ago", "5 weeks ago", or "never". */
export function sinceWords(iso: string | null, now: Date = new Date()): string {
  if (!iso) return "never";
  const day = (d: Date) => Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000);
  const days = day(now) - day(new Date(iso));
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 14) return `${days} days ago`;
  if (days < 60) return `${Math.round(days / 7)} weeks ago`;
  return `${Math.round(days / 30)} months ago`;
}
