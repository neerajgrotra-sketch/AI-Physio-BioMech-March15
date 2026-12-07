// ============================================================
// lib/session/outcome.ts — how a session ended (v0.62.2)
// ============================================================
// The owner (run A-C6F01AAD): the patient pressed End -> Finish now with 0 of 12 exercises done, and the portal showed
// a green tick, "Completed", with no score or reason, and no way to do it again. "Finish now" is saved as completed
// (the results are kept), but with exercises left it is FINISHED EARLY (pause_reason "finished_early"; older rows are
// read from their progress): the portal and the admin say so, and the patient can start it again until the physio
// closes it ("Mark completed", pause_reason "closed_by_physio"). Pure. Tested by outcome.test.ts.
// ============================================================

export type OutcomeInput = {
  status: string | null | undefined;
  pause_reason?: string | null;
  progress?: { done?: unknown; total?: unknown } | null;
};

export type Outcome = "not_started" | "in_progress" | "paused" | "finished_early" | "complete" | "closed_by_physio";

/** Exercises finished (progress.done is a list of indexes). */
export function doneCount(p: OutcomeInput["progress"]): number {
  const d = p?.done;
  return Array.isArray(d) ? d.length : typeof d === "number" && Number.isFinite(d) ? d : 0;
}
export function totalCount(p: OutcomeInput["progress"], fallback = 0): number {
  const t = Number(p?.total);
  return Number.isInteger(t) && t > 0 ? t : fallback;
}

export function outcomeOf(s: OutcomeInput): Outcome {
  if (s.status === "pending") return "not_started";
  if (s.status === "in_progress") return "in_progress";
  if (s.status === "paused") return "paused";
  if (s.status !== "completed") return "not_started";
  if (s.pause_reason === "closed_by_physio") return "closed_by_physio";
  if (s.pause_reason === "finished_early") return "finished_early";
  const total = totalCount(s.progress);
  return total > 0 && doneCount(s.progress) < total ? "finished_early" : "complete";
}

/** Still to do for the patient: not started, under way, paused, or finished early (until the physio closes it). */
export const isToDo = (s: OutcomeInput) => ["not_started", "in_progress", "paused", "finished_early"].includes(outcomeOf(s));
