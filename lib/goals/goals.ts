// ============================================================
// lib/goals/goals.ts — the physio's goals for a patient, and how far along they are (v0.66.0)
// ============================================================
// The owner: "a way for the physio to set goals and the goals to show up on the patient portal so the patient can see
// and track against them … trophies for achieving their goals". Goals live in `patient_goals` (migration
// 20261219000000_patient_goals.sql). Three kinds:
//   movement:    reach `target_deg` (measured units; higher is always further: arms up, knees straighter, a deeper
//                side bend) in one exercise. Progress runs from where they started (`baseline_deg`, else their first
//                counted session after the goal was set) to the target, read from each session's average counted rep.
//   consistency: `days_per_week` days with a counted session in a week (Monday to Sunday, UTC), `weeks` weeks in a row.
//   personal:    the patient's own words; the physio sets the stage.
// The patient sees percentages and words, never degrees (CLAUDE.md). Pure, tested by goals.test.ts; used by the
// results route (auto-achieve), the portal and the admin's goals panel.
// ============================================================

import { ruleFor } from "@/lib/exercises/rulebook";

export type GoalKind = "movement" | "consistency" | "personal";
export type GoalStage = "not_started" | "on_the_way" | "nearly" | "achieved";
export type GoalStatus = "active" | "achieved" | "archived";

export type GoalRow = {
  id: string;
  kind: GoalKind;
  title: string;
  why?: string | null;
  exercise_slug?: string | null;
  target_deg?: number | null;
  baseline_deg?: number | null;
  days_per_week?: number | null;
  weeks?: number | null;
  stage?: GoalStage | null;
  status: GoalStatus;
  due_date?: string | null;
  achieved_at?: string | null;
  achieved_by?: string | null;
  created_at: string;
};

/** One session run, as the goals need it. */
export type GoalRun = { at: string; exercises: { slug: string | null; avg: number | null; reps: number }[] };

export type GoalProgress = {
  /** 0-100. */
  pct: number;
  /** Reached by the numbers (movement and consistency only). */
  reached: boolean;
  /** Plain words for the patient (no degrees). */
  words: string;
  /** Movement goals: % of the way per session, for a little chart. */
  points: { at: string; pct: number }[];
};

export const STAGE_WORDS: Record<GoalStage, string> = {
  not_started: "Just starting",
  on_the_way: "On the way",
  nearly: "Nearly there",
  achieved: "Achieved",
};
const STAGE_PCT: Record<GoalStage, number> = { not_started: 0, on_the_way: 40, nearly: 75, achieved: 100 };

/** Exercises a movement goal can be set for (sit to stand has no angle). */
// Streamlining step 2e: from each movement's file (`measure.angle`): any movement measured by an angle.
export const goalSlugOk = (slug: string | null | undefined): slug is string => {
  const a = ruleFor(slug)?.measure.angle;
  return !!slug && !!a && a !== "posture";
};

/** Knees are set as "within N° of straight" (CLAUDE.md, kneeThresholds): the interior angle is 180 − N. */
export const isKnee = (slug: string | null | undefined) => ruleFor(slug)?.measure.angle === "knee_interior";
export const kneeTargetFromStraight = (within: number) => 180 - within;
export const straightFromKneeTarget = (interior: number) => 180 - interior;

const counted = (runs: GoalRun[]) =>
  [...runs].filter((r) => !Number.isNaN(Date.parse(r.at)) && r.exercises.some((e) => e.reps > 0))
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));

/** Each session's average counted rep in one exercise, oldest first. */
export function valuesFor(runs: GoalRun[], slug: string): { at: string; v: number }[] {
  const out: { at: string; v: number }[] = [];
  for (const r of counted(runs)) for (const e of r.exercises) {
    if (e.slug === slug && e.reps > 0 && typeof e.avg === "number" && Number.isFinite(e.avg)) out.push({ at: r.at, v: e.avg });
  }
  return out;
}

/** Where a movement goal starts from: the last session before it was set, else null (the first after is used later). */
export function baselineAt(runs: GoalRun[], slug: string, createdAt: string): number | null {
  const before = valuesFor(runs, slug).filter((x) => Date.parse(x.at) < Date.parse(createdAt));
  return before.length ? Math.round(before[before.length - 1].v) : null;
}

const pctOf = (v: number, from: number, to: number) => {
  if (v >= to) return 100;
  if (to - from <= 0) return 0;
  return Math.max(0, Math.min(99, Math.round(((v - from) / (to - from)) * 100)));
};

/** UTC Monday of the week holding `iso`, as YYYY-MM-DD. */
export function weekOf(iso: string): string {
  const d = new Date(iso);
  const day = (d.getUTCDay() + 6) % 7;
  const m = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day));
  return m.toISOString().slice(0, 10);
}
const addWeeks = (monday: string, n: number) => {
  const d = new Date(`${monday}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 7 * n);
  return d.toISOString().slice(0, 10);
};

export function progressOf(g: GoalRow, runs: GoalRun[], now: Date = new Date()): GoalProgress {
  if (g.kind === "personal") {
    const stage: GoalStage = g.status === "achieved" ? "achieved" : g.stage ?? "not_started";
    return { pct: STAGE_PCT[stage], reached: false, words: STAGE_WORDS[stage], points: [] };
  }

  if (g.kind === "movement") {
    const slug = g.exercise_slug ?? "";
    const target = Number(g.target_deg);
    if (!slug || !Number.isFinite(target)) return { pct: 0, reached: false, words: "", points: [] };
    const after = valuesFor(runs, slug).filter((x) => Date.parse(x.at) >= Date.parse(g.created_at));
    const from = typeof g.baseline_deg === "number" && Number.isFinite(g.baseline_deg) ? g.baseline_deg : after[0]?.v ?? null;
    if (!after.length || from === null) return { pct: 0, reached: false, words: "Starts with your next session", points: [] };
    // Started at or past the target: reaching it again is the goal, so it is all or nothing.
    const base = Math.min(from, target - 1);
    const points = after.map((x) => ({ at: x.at, pct: pctOf(x.v, base, target) }));
    const reached = after.some((x) => x.v >= target);
    const best = Math.max(...points.map((p) => p.pct));
    const pct = reached ? 100 : best;
    const words = reached ? "Reached!" : pct === 0 ? "Keep going: every session counts" : `${pct}% of the way there`;
    return { pct, reached, words, points };
  }

  // consistency
  const per = Math.max(1, g.days_per_week ?? 1);
  const need = Math.max(1, g.weeks ?? 1);
  const days = new Map<string, Set<string>>();
  for (const r of counted(runs)) {
    if (Date.parse(r.at) < Date.parse(weekOf(g.created_at))) continue;
    const w = weekOf(r.at);
    const set = days.get(w) ?? new Set<string>();
    set.add(r.at.slice(0, 10));
    days.set(w, set);
  }
  const met = (w: string) => (days.get(w)?.size ?? 0) >= per;
  const first = weekOf(g.created_at);
  const thisWeek = weekOf(now.toISOString());
  // The longest run of weeks in a row with the days met, from the week the goal was set.
  let best = 0, run = 0;
  for (let w = first; w <= thisWeek; w = addWeeks(w, 1)) {
    run = met(w) ? run + 1 : 0;
    best = Math.max(best, run);
  }
  // The run still going: ending this week if met, else last week.
  let going = 0;
  for (let w = met(thisWeek) ? thisWeek : addWeeks(thisWeek, -1); w >= first && met(w); w = addWeeks(w, -1)) going += 1;
  const daysNow = days.get(thisWeek)?.size ?? 0;
  const reached = best >= need;
  const partial = met(thisWeek) ? 0 : Math.min(daysNow, per) / per;
  const pct = reached ? 100 : Math.min(99, Math.round(((going + partial) / need) * 100));
  const words = reached ? "Reached!"
    : `${Math.min(daysNow, per)} of ${per} day${per === 1 ? "" : "s"} this week${need > 1 ? ` · ${going} of ${need} weeks in a row` : ""}`;
  return { pct, reached, words, points: [] };
}

/** Active goals the numbers say are now reached (the results route marks them achieved). */
export function newlyReached(goals: GoalRow[], runs: GoalRun[], now: Date = new Date()): GoalRow[] {
  return goals.filter((g) => g.status === "active" && g.kind !== "personal" && progressOf(g, runs, now).reached);
}

/** What the patient sees for each goal: active ones with progress, and the trophies (achieved, newest first). */
export type PortalGoal = { id: string; kind: GoalKind; title: string; why: string | null; due: string | null; progress: GoalProgress };
export type Trophy = { id: string; title: string; at: string };
export function portalGoals(goals: GoalRow[], runs: GoalRun[], now: Date = new Date()): { active: PortalGoal[]; trophies: Trophy[] } {
  const active = goals.filter((g) => g.status === "active")
    .sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at))
    .map((g) => ({ id: g.id, kind: g.kind, title: g.title, why: g.why ?? null, due: g.due_date ?? null, progress: progressOf(g, runs, now) }));
  const trophies = goals.filter((g) => g.status === "achieved")
    .map((g) => ({ id: g.id, title: g.title, at: g.achieved_at ?? g.created_at }))
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  return { active, trophies };
}

/** The physio's goals in one line for Leena's Brief (titles only: the patient's own words). */
export function goalsForBrief(goals: GoalRow[]): string | null {
  const t = goals.filter((g) => g.status === "active").map((g) => g.title.trim()).filter(Boolean);
  return t.length ? t.join("; ") : null;
}

/** Checked input for a new or edited goal (the admin form). Returns an error message or the row's fields. */
export type GoalInput = {
  kind: GoalKind; title: string; why?: string; exercise_slug?: string | null; target_deg?: number | null;
  days_per_week?: number | null; weeks?: number | null; due_date?: string | null;
};
export function checkGoal(i: GoalInput): { error: string } | { row: Record<string, unknown> } {
  const title = (i.title ?? "").replace(/\s+/g, " ").trim();
  if (!title) return { error: "Write the goal in the patient's words." };
  if (title.length > 140) return { error: "Keep the goal under 140 characters." };
  const why = (i.why ?? "").replace(/\s+/g, " ").trim().slice(0, 300) || null;
  const due = i.due_date && /^\d{4}-\d{2}-\d{2}$/.test(i.due_date) ? i.due_date : null;
  const base = { kind: i.kind, title, why, due_date: due, exercise_slug: null, target_deg: null, days_per_week: null, weeks: null };
  if (i.kind === "movement") {
    if (!goalSlugOk(i.exercise_slug)) return { error: "Choose the exercise." };
    const t = Number(i.target_deg);
    if (!Number.isFinite(t) || t < 10 || t > 180) return { error: "Set a target between 10° and 180°." };
    return { row: { ...base, exercise_slug: i.exercise_slug, target_deg: Math.round(t) } };
  }
  if (i.kind === "consistency") {
    const d = Math.round(Number(i.days_per_week)), w = Math.round(Number(i.weeks));
    if (!(d >= 1 && d <= 7)) return { error: "Days a week: 1 to 7." };
    if (!(w >= 1 && w <= 26)) return { error: "Weeks in a row: 1 to 26." };
    return { row: { ...base, days_per_week: d, weeks: w } };
  }
  return { row: base };
}
