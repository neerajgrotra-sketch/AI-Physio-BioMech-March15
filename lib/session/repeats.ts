// ============================================================
// lib/session/repeats.ts — doing a finished session again (v0.95.0)
// ============================================================
// A patient's feedback, the owner: "if they have run a protocol, they should be able to redo if they want to do it
// again … something physio can select as part of protocol assignment". The physio chooses on Assign Protocol:
// repeats not allowed, up to n extra rounds a day, or as many as they like (`sessions.repeats_allowed`,
// `sessions.repeat_limit`, null = no limit). A repeat is another run of the SAME assignment (same link and code, a new
// `session_results` row with `repeat_round` 1, 2, … that day): the assignment stays completed, nothing new appears in
// the physio's protocols, and the run shows as "🔁 Extra round" for the physio. Days are the clinic's (its time zone).
// Pure. Tested by repeats.test.ts.
// ============================================================

import { outcomeOf, type OutcomeInput } from "@/lib/session/outcome";

export const MAX_LIMIT = 10;
/** Choices offered on Assign Protocol (null = as many as they like). */
export const LIMIT_CHOICES: (number | null)[] = [1, 2, 3, 5, null];
/** What a new assignment starts with: allowed, up to 2 extra rounds a day. */
export const DEFAULT_REPEATS = { allowed: true, limit: 2 as number | null };

export type RepeatSetting = { allowed: boolean; limit: number | null };

/** The physio's choice, tidied: a limit of 1-10 a day, or null for no limit. */
export function cleanRepeat(allowed: unknown, limit: unknown): RepeatSetting {
  const n = Number(limit);
  return {
    allowed: allowed === true,
    limit: limit === null || limit === undefined || limit === "" ? null : Number.isInteger(n) ? Math.max(1, Math.min(MAX_LIMIT, n)) : DEFAULT_REPEATS.limit,
  };
}

/** The physio's words for the setting. */
export function repeatWords(r: RepeatSetting): string {
  if (!r.allowed) return "Repeats not allowed";
  if (r.limit === null) return "May repeat as often as they like";
  return `May repeat up to ${r.limit} extra round${r.limit === 1 ? "" : "s"} a day`;
}

/** A calendar day in a time zone ("2026-12-13"), so rounds count per the clinic's day. */
export function dayKey(at: Date | string, tz?: string | null): string {
  const d = typeof at === "string" ? new Date(at) : at;
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: tz || "UTC", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
  } catch {
    return d.toISOString().slice(0, 10);
  }
}

/** Extra rounds of this assignment already done today (runs saved with a repeat round). */
export function roundsToday(runs: { started_at: string; repeat_round: number | null }[], now: Date, tz?: string | null): number {
  const today = dayKey(now, tz);
  return runs.filter((r) => (r.repeat_round ?? 0) > 0 && !Number.isNaN(Date.parse(r.started_at)) && dayKey(r.started_at, tz) === today).length;
}

export type RepeatState = {
  /** The session is finished (complete, or closed by the physio), so opening it again is a repeat. */
  finished: boolean;
  /** A repeat may start now. */
  may: boolean;
  /** Its round today (1 = the first extra round), when it may. */
  round: number | null;
  /** Extra rounds still allowed today after this one (null = no limit). */
  leftAfter: number | null;
  /** Why not, in the patient's words, when it may not. */
  why: string | null;
};

/** Whether opening this session now is a repeat, and whether it may go ahead. Not finished = not a repeat. */
export function repeatState(s: OutcomeInput, r: RepeatSetting, doneToday: number): RepeatState {
  const how = outcomeOf(s);
  // v0.137.0: closed for not being finished in time counts as closed too (a fresh start is a repeat, if allowed).
  const finished = how === "complete" || how === "closed_by_physio" || how === "closed_unfinished";
  if (!finished) return { finished, may: false, round: null, leftAfter: null, why: null };
  if (!r.allowed) return { finished, may: false, round: null, leftAfter: null, why: how === "closed_unfinished"
    ? "This session has closed, as it wasn't finished in time. Your physio can set it up for you again."
    : "You've finished this session. Your physio hasn't set it up to be done again." };
  if (r.limit !== null && doneToday >= r.limit) {
    return { finished, may: false, round: null, leftAfter: 0,
      why: `You've done this session ${doneToday === 1 ? "once more" : `${doneToday} more times`} today, which is what your physio allows. Well done, and rest now: you can do it again tomorrow.` };
  }
  return { finished, may: true, round: doneToday + 1, leftAfter: r.limit === null ? null : r.limit - doneToday - 1, why: null };
}

/** The badge on a run, for the physio. */
export const repeatBadge = (round: number | null | undefined) =>
  round && round > 0 ? `🔁 Extra round${round > 1 ? ` ${round}` : ""} today (the patient chose to repeat)` : null;

/** A line for Leena (the greeting and every prompt): no numbers beyond the round. */
export function repeatFact(round: number | null | undefined): string | null {
  if (!round || round < 1) return null;
  return `This is an extra round: the patient has already finished this session and chose to do it again (extra round ${round} today). Welcome them back warmly, keep it light, and watch for tiredness; never push them past their comfort.`;
}
