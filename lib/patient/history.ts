// ============================================================
// lib/patient/history.ts
// ============================================================
// What the coach knows about a patient's past sessions (v0.23.0, the owner:
// "as the patient interacts with it, past data is used to improve
// engagement"). The session page loads the patient's recent results; this
// turns them into a streak, days since the last session, and per exercise the
// last and best range, for the greeting, the welcome screen, the AI coach's
// session record, a live "that's your best yet", and the finale. Built in the
// browser, so days follow the patient's own clock. Pure. Tested by
// history.test.ts.
// ============================================================

import { cleanQuestionnaire, questionnaireFacts, type Questionnaire } from "@/lib/session/questionnaire";
import { feedbackFacts } from "@/lib/review/feedbackReview";

export type PastExercise = {
  slug: string;
  repsSuccessful: number;
  repsPrescribed: number;
  avgPeak: number | null;    // the average counted rep's peak (the exercise's own scale)
  bestPeak: number | null;   // the highest counted rep
  range: number | null;      // the comfortable range from the quick check
  posture?: string | null;
};
export type PastSession = { at: string; score: number | null; exercises: PastExercise[]; feedback?: "great" | "okay" | "hard" | null;
  /** v0.92.0: the after-session questions (lib/session/questionnaire.ts), as saved. */
  questionnaire?: unknown;
  /** v0.93.0: Claude's review after a thumbs down (lib/review/feedbackReview.ts), as saved. */
  feedbackReview?: unknown };

export type ExerciseHistory = {
  slug: string;
  times: number;             // sessions with this exercise
  lastAt: string;
  lastAvg: number | null;
  best: number | null;       // best rep ever
  bestRange: number | null;
  /** The last session's average against the ones before it (up to three), + is better. */
  trend: number | null;
};

export type PatientHistory = {
  sessions: number;
  lastAt: string | null;
  daysSince: number | null;  // whole days since the last session (0 = today)
  streak: number;            // days in a row with a session, up to today or yesterday
  thisWeek: number;          // sessions in the last 7 days
  /** v0.24.2: how the patient said the last session felt (great / okay / hard), if they answered. */
  lastFeedback: "great" | "okay" | "hard" | null;
  /** v0.92.0: the last session's answers to the after-session questions, if any. */
  lastQuestionnaire?: Questionnaire | null;
  /** v0.93.0: Leena's lessons from the last session's thumbs down, for her next session with this patient. */
  lastLessons?: string[];
  exercises: Record<string, ExerciseHistory>;
};

export const PB_MARGIN = 2;  // degrees above the best before it counts as a new best

const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

export function buildHistory(sessions: PastSession[], now: Date = new Date()): PatientHistory {
  const list = sessions.filter((s) => !Number.isNaN(Date.parse(s.at))).sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  const empty: PatientHistory = { sessions: 0, lastAt: null, daysSince: null, streak: 0, thisWeek: 0, lastFeedback: null, exercises: {} };
  if (!list.length) return empty;

  const lastAt = list[0].at;
  const daysSince = Math.round((startOfDay(now) - startOfDay(new Date(lastAt))) / 86400000);
  const days = new Set(list.map((s) => dayKey(new Date(s.at))));
  let streak = 0;
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (!days.has(dayKey(d))) d.setDate(d.getDate() - 1); // a streak still stands until today ends
  while (days.has(dayKey(d))) { streak++; d.setDate(d.getDate() - 1); }
  const thisWeek = list.filter((s) => startOfDay(now) - startOfDay(new Date(s.at)) < 7 * 86400000).length;

  const exercises: Record<string, ExerciseHistory> = {};
  const bySlug = new Map<string, { at: string; e: PastExercise }[]>();
  for (const s of list) for (const e of s.exercises) {
    if (!e.slug) continue;
    if (!bySlug.has(e.slug)) bySlug.set(e.slug, []);
    bySlug.get(e.slug)!.push({ at: s.at, e });
  }
  bySlug.forEach((rows, slug) => {
    const bests = rows.map((r) => r.e.bestPeak).filter((v): v is number => v !== null);
    const ranges = rows.map((r) => r.e.range).filter((v): v is number => v !== null);
    const avgs = rows.map((r) => r.e.avgPeak);
    const lastAvg = avgs[0] ?? null;
    const before = avg(avgs.slice(1, 4).filter((v): v is number => v !== null));
    exercises[slug] = {
      slug,
      times: rows.length,
      lastAt: rows[0].at,
      lastAvg,
      best: bests.length ? Math.max(...bests) : null,
      bestRange: ranges.length ? Math.max(...ranges) : null,
      trend: lastAvg !== null && before !== null ? Math.round(lastAvg - before) : null,
    };
  });
  const lastFeedback = list.find((x) => x.feedback)?.feedback ?? null;
  const lastQuestionnaire = cleanQuestionnaire(list[0].questionnaire);
  const lastLessons = feedbackFacts(list[0].feedbackReview);
  return { sessions: list.length, lastAt, daysSince, streak, thisWeek, lastFeedback, lastQuestionnaire, lastLessons, exercises };
}

/** A counted rep beats every earlier session's best (only once there is a past to beat). */
export function isPersonalBest(h: PatientHistory | null, slug: string, peak: number | null): boolean {
  const e = h?.exercises[slug];
  return !!e && e.best !== null && peak !== null && peak >= e.best + PB_MARGIN;
}

/** The welcome screen's line: the streak, or how long it has been. */
export function welcomeLine(h: PatientHistory | null): string | null {
  if (!h || !h.sessions) return null;
  if (h.streak >= 2) return `🔥 ${h.streak} days in a row. Keep it going!`;
  if (h.daysSince === 0) return "Welcome back. Your second session today!";
  if (h.daysSince === 1) return "Welcome back. Your last session was yesterday.";
  if (h.daysSince !== null && h.daysSince <= 6) return `Welcome back. Your last session was ${h.daysSince} days ago.`;
  if (h.daysSince !== null) return "Welcome back. It's been a while: we'll take it gently.";
  return null;
}

/** For the AI coach (greeting, session record, finale): plain facts, in degrees it must never say aloud. */
export function historyFacts(h: PatientHistory | null, slugs: string[] = []): string[] {
  if (!h || !h.sessions) return ["This is the patient's first recorded session."];
  const out = [
    `${h.sessions} earlier session${h.sessions === 1 ? "" : "s"}; the last ${h.daysSince === 0 ? "earlier today" : h.daysSince === 1 ? "yesterday" : `${h.daysSince} days ago`}.`,
    h.streak >= 2 ? `On a ${h.streak}-day streak.` : `${h.thisWeek} session${h.thisWeek === 1 ? "" : "s"} in the last 7 days.`,
  ];
  if (h.lastFeedback === "hard") out.push("Last time the patient said the session felt hard: check in gently and reassure them.");
  if (h.lastFeedback === "great") out.push("Last time the patient said the session felt great.");
  out.push(...questionnaireFacts(h.lastQuestionnaire ?? null), ...(h.lastLessons ?? []));
  for (const slug of slugs) {
    const e = h.exercises[slug];
    if (!e) continue;
    const parts = [
      e.lastAvg !== null ? `last time averaged ${Math.round(e.lastAvg)}°` : null,
      e.best !== null ? `best rep ever ${Math.round(e.best)}°` : null,
      e.trend !== null && Math.abs(e.trend) >= 3 ? (e.trend > 0 ? `improving (+${e.trend}° on recent sessions)` : `a little lower than before (${e.trend}°)`) : null,
    ].filter(Boolean);
    if (parts.length) out.push(`${slug.replace(/_/g, " ")}: ${parts.join(", ")}.`);
  }
  return out;
}
