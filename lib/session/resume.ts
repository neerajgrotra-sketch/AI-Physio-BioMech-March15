// ============================================================
// lib/session/resume.ts
// ============================================================
// Picking a session up again, and noticing the patient has walked away
// (the owner's decisions, 2026-11-27):
//   - a session ended (or left) with exercises to go can be resumed from the
//     first unfinished exercise; finished exercises stay done, an exercise cut
//     off part way starts again. v0.63.0 (the owner): for RESUME_DAYS (7) after
//     it stopped (it was the same day only), and also after End -> Finish now
//     (finished early); Start over is always offered beside Continue.
//   - nobody seen for AWAY_PAUSE_S: the session pauses itself; from
//     AWAY_COUNTDOWN_S a countdown shows; at AWAY_END_S it is saved and ends.
// Pure. Tested by resume.test.ts. Progress is written by
// app/api/session/progress into sessions.progress.
// ============================================================

import { outcomeOf } from "./outcome";

/** Continue stays offered this long after the session stopped (the owner's choice, v0.63.0). */
export const RESUME_DAYS = 7;
const DAY_MS = 86_400_000;

export type SessionProgress = { done: number[]; total: number; updated_at: string };

export type ResumePlan = {
  resumable: boolean;
  /** When it stopped (progress.updated_at), when resumable. */
  stoppedAt?: Date;
  done: number[];      // exercise indexes already finished (sorted, unique)
  remaining: number[]; // the indexes still to do, in order
};

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

/** Whole calendar days between two moments (0 = the same day). */
export function daysBetween(a: Date, b: Date): number {
  return Math.round((startOfDay(b) - startOfDay(a)) / DAY_MS);
}

/** Whether (and from where) a session can be picked up again now. */
export function resumePlan(input: {
  status: string | null | undefined;
  pauseReason?: string | null;
  progress: SessionProgress | null | undefined;
  total: number;
  now: Date;
}): ResumePlan {
  const all = Array.from({ length: Math.max(0, input.total) }, (_, i) => i);
  const fresh: ResumePlan = { resumable: false, done: [], remaining: all };
  const p = input.progress;
  if (!p || !Array.isArray(p.done)) return fresh;
  const how = outcomeOf({ status: input.status, pause_reason: input.pauseReason, progress: p });
  if (how !== "paused" && how !== "in_progress" && how !== "finished_early") return fresh;
  // The protocol changed since (exercises added or removed): start fresh.
  if (p.total !== input.total) return fresh;
  const when = new Date(p.updated_at);
  if (isNaN(when.getTime())) return fresh;
  const days = daysBetween(when, input.now);
  if (days < 0 || days >= RESUME_DAYS) return fresh;
  const done = Array.from(new Set(p.done.filter((i) => Number.isInteger(i) && i >= 0 && i < input.total))).sort((a, b) => a - b);
  const remaining = all.filter((i) => !done.includes(i));
  if (done.length === 0 || remaining.length === 0) return fresh;
  return { resumable: true, stoppedAt: when, done, remaining };
}

/** "earlier today", "yesterday", "on Monday", "3 days ago"-style words for when it stopped. */
export function whenWords(at: Date, now: Date): string {
  const d = daysBetween(at, now);
  if (d <= 0) return "earlier today";
  if (d === 1) return "yesterday";
  if (d < 7) return `on ${at.toLocaleDateString("en", { weekday: "long" })}`;
  return `${d} days ago`;
}

// ── Walking away ─────────────────────────────────────────────
export const AWAY_PAUSE_S = 10;
export const AWAY_COUNTDOWN_S = 60;
export const AWAY_END_S = 90;

export type AwayState =
  | { kind: "present" }
  | { kind: "paused"; unseenS: number }
  | { kind: "countdown"; secondsLeft: number }
  | { kind: "end" };

/** What to do after the patient has not been seen for `unseenS` seconds. */
export function awayState(
  unseenS: number,
  t: { pause: number; countdown: number; end: number } = { pause: AWAY_PAUSE_S, countdown: AWAY_COUNTDOWN_S, end: AWAY_END_S }
): AwayState {
  if (unseenS < t.pause) return { kind: "present" };
  if (unseenS < t.countdown) return { kind: "paused", unseenS };
  if (unseenS < t.end) return { kind: "countdown", secondsLeft: Math.ceil(t.end - unseenS) };
  return { kind: "end" };
}
