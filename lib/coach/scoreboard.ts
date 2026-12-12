// ============================================================
// lib/coach/scoreboard.ts
// ============================================================
// The coaching scoreboard (docs/COACH_PLAN.md C5, v0.87.0): per exercise (one per movement, `specKeyOf`), for the
// clinic, over time. Five numbers, each with how many it is out of:
//   cue to fix:  of the cues for a plan's focus fault that a rep followed, the share where the fault was gone within
//                `FIX_WITHIN` reps (planTrack's `tried` / `fixed2`);
//   clean reps:  counted of tried (exercise_results);
//   completion:  counted, up to the prescription, of prescribed;
//   feeling:     the patient's answer at the end (felt good / okay / hard), each run once per exercise;
//   physio:      the physio's agreement with how Leena coached it (agree 1, partly ½, disagree 0; agreement.ts).
// Split by whether the exercise had Leena's plan in that run, so plans can be compared with no plan; by coaching spec
// version, to see whether a change to the spec helped; and by week. Pure: scoreboard.test.ts.
// ============================================================

import { specKeyOf } from "@/lib/coach/coachingSpec";
import type { SavedPlan } from "@/lib/coach/exercisePlan";
import type { ExerciseTrack } from "@/lib/coach/planTrack";
import { AGREE_SCORE, type Agreement } from "@/lib/coach/agreement";

export type ScoreRun = {
  id: string;
  at: string;                           // started_at
  feedback: "great" | "okay" | "hard" | null;
  plans: SavedPlan[];
  track: ExerciseTrack[];
  agreement: Agreement;
  exercises: { slug: string; prescribed: number; attempted: number; successful: number }[];
};

export type Ratio = { n: number; of: number };
export type Score = {
  runs: number;
  cueFix: Ratio;
  clean: Ratio;
  completion: Ratio;
  feeling: { great: number; okay: number; hard: number };
  physio: Ratio;                         // n = points (agree 1, partly 0.5), of = marks
};
export type FaultScore = { faultId: string; label: string; cueFix: Ratio; seen: number; cued: number };
export type ExerciseBoard = {
  key: string;
  withPlan: Score;
  noPlan: Score;
  faults: FaultScore[];
  versions: { version: number; score: Score }[];
  weeks: { week: string; withPlan: Score; noPlan: Score }[];
};

export const WEEKS = 8;

const empty = (): Score => ({ runs: 0, cueFix: { n: 0, of: 0 }, clean: { n: 0, of: 0 }, completion: { n: 0, of: 0 }, feeling: { great: 0, okay: 0, hard: 0 }, physio: { n: 0, of: 0 } });

/** The share, or null with nothing to count. */
export const share = (r: Ratio): number | null => (r.of > 0 ? r.n / r.of : null);

/** Monday of the run's week (UTC), as YYYY-MM-DD. */
export function weekOf(iso: string): string | null {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return null;
  const day = (d.getUTCDay() + 6) % 7;
  const m = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day));
  return m.toISOString().slice(0, 10);
}

type Item = {
  key: string; run: ScoreRun; plan: SavedPlan | null; track: ExerciseTrack | null; agreeIndex: number | null;
  prescribed: number; attempted: number; successful: number;
};

/** One run's exercises, each matched with its plan, track and agreement. */
function itemsOf(run: ScoreRun): Item[] {
  const out: Item[] = [];
  const usedPlans = new Set<SavedPlan>();
  for (const ex of run.exercises) {
    const key = specKeyOf(ex.slug);
    if (!key) continue;
    const plan = run.plans.find((p) => p.slug === ex.slug && !usedPlans.has(p)) ?? null;
    if (plan) usedPlans.add(plan);
    const track = plan ? run.track.find((t) => (plan.index != null && t.index === plan.index) || t.slug === plan.slug) ?? null : null;
    out.push({ key, run, plan, track, agreeIndex: plan ? plan.index ?? run.plans.indexOf(plan) : null, prescribed: ex.prescribed, attempted: ex.attempted, successful: ex.successful });
  }
  return out;
}

function add(s: Score, it: Item, seenRuns: Set<string>): void {
  if (!seenRuns.has(it.run.id)) {
    seenRuns.add(it.run.id);
    s.runs++;
  }
  if (it.attempted > 0) { s.clean.n += Math.min(it.successful, it.attempted); s.clean.of += it.attempted; }
  if (it.prescribed > 0) { s.completion.n += Math.min(it.successful, it.prescribed); s.completion.of += it.prescribed; }
  if (it.run.feedback) s.feeling[it.run.feedback]++;
  for (const f of it.track?.focus ?? []) if (f.measured) { s.cueFix.n += f.fixed2; s.cueFix.of += f.tried; }
  const mark = it.agreeIndex != null ? it.run.agreement.exercises[String(it.agreeIndex)] : undefined;
  if (mark) { s.physio.n += AGREE_SCORE[mark.choice]; s.physio.of++; }
}

/** The scoreboard for every exercise seen in the runs, most runs first. */
export function scoreboard(runs: ScoreRun[], now = new Date()): ExerciseBoard[] {
  const byKey = new Map<string, Item[]>();
  for (const r of runs) for (const it of itemsOf(r)) {
    const l = byKey.get(it.key) ?? [];
    l.push(it);
    byKey.set(it.key, l);
  }
  const thisWeek = weekOf(now.toISOString())!;
  const weekList: string[] = [];
  for (let i = WEEKS - 1; i >= 0; i--) {
    const d = new Date(`${thisWeek}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() - 7 * i);
    weekList.push(d.toISOString().slice(0, 10));
  }

  const boards: ExerciseBoard[] = [];
  for (const [key, items] of byKey) {
    const withPlan = empty(), noPlan = empty();
    const wRuns = new Set<string>(), nRuns = new Set<string>();
    const faults = new Map<string, FaultScore>();
    const versions = new Map<number, { score: Score; runs: Set<string> }>();
    const weeks = new Map(weekList.map((w) => [w, { withPlan: empty(), noPlan: empty(), w: new Set<string>(), n: new Set<string>() }]));
    for (const it of items) {
      if (it.plan) add(withPlan, it, wRuns); else add(noPlan, it, nRuns);
      for (const f of it.track?.focus ?? []) {
        const fs = faults.get(f.faultId) ?? { faultId: f.faultId, label: f.label, cueFix: { n: 0, of: 0 }, seen: 0, cued: 0 };
        fs.seen += f.seen; fs.cued += f.cued;
        if (f.measured) { fs.cueFix.n += f.fixed2; fs.cueFix.of += f.tried; }
        faults.set(f.faultId, fs);
      }
      const v = it.plan?.specVersion;
      if (it.plan && v != null) {
        const e = versions.get(v) ?? { score: empty(), runs: new Set<string>() };
        add(e.score, it, e.runs);
        versions.set(v, e);
      }
      const wk = weekOf(it.run.at);
      const w = wk ? weeks.get(wk) : undefined;
      if (w) { if (it.plan) add(w.withPlan, it, w.w); else add(w.noPlan, it, w.n); }
    }
    boards.push({
      key, withPlan, noPlan,
      faults: Array.from(faults.values()).sort((a, b) => b.seen - a.seen),
      versions: Array.from(versions.entries()).sort((a, b) => a[0] - b[0]).map(([version, e]) => ({ version, score: e.score })),
      weeks: weekList.map((week) => ({ week, withPlan: weeks.get(week)!.withPlan, noPlan: weeks.get(week)!.noPlan })),
    });
  }
  return boards.sort((a, b) => (b.withPlan.runs + b.noPlan.runs) - (a.withPlan.runs + a.noPlan.runs));
}

/** A ratio in words for the screen: "64% (9 of 14)", or "–". */
export function pct(r: Ratio): string {
  const s = share(r);
  if (s === null) return "–";
  const n = Number.isInteger(r.n) ? String(r.n) : r.n.toFixed(1);
  return `${Math.round(s * 100)}% (${n} of ${r.of})`;
}

/** The feeling in words: "4 good · 1 okay · 1 hard". */
export function feelingWords(f: Score["feeling"]): string {
  const t = f.great + f.okay + f.hard;
  if (!t) return "–";
  return [f.great ? `${f.great} good` : "", f.okay ? `${f.okay} okay` : "", f.hard ? `${f.hard} hard` : ""].filter(Boolean).join(" · ");
}
