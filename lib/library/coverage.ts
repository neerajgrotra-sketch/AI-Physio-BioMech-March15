// ============================================================
// lib/library/coverage.ts
// ============================================================
// The coverage grid and the template's readiness (docs/ARCHITECTURE.md D4, step 0b PR 5).
//
// The grid: rows are what was done in an attempt (clean, or each fault), columns are profiles (normal, older, limited,
// hypermobile); each cell counts the attempts, recordings and different people against the plan's goal (people per
// cell), and says what to record next. Attempts come from the labels: a physio's review where there is one, else the
// script's. A recording can sit in more than one profile (older and limited); "normal" is none of the others.
//
// Readiness: draft -> measured (the scoreboard's bars met on enough labelled attempts) -> physio agreed (physio grades
// agree with the engine's count / don't count at least 9 in 10) -> ready for patients (reviewed therapy recordings from
// at least 3 different people). One step at a time, only with its evidence; stepping back is always allowed.
// Pure. Tested by coverage.test.ts.
// ============================================================

import { expectedOf, type Attempt, type Fault } from "@/lib/testing/labels";
import type { Profile } from "@/lib/library/library";

export type Row = "clean" | Fault;
export type ProfileCol = "normal" | "older" | "limited" | "hypermobile";
export const PROFILE_COLS: ProfileCol[] = ["normal", "older", "limited", "hypermobile"];
export const PROFILE_LABEL: Record<ProfileCol, string> = {
  normal: "Normal", older: "Older (70+)", limited: "Limited / low target", hypermobile: "Hypermobile",
};
export const ROW_LABEL: Record<Row, string> = {
  clean: "Clean", in_front: "Forward, not out", bent_elbow: "Bent elbow", too_low: "Short of target", hold: "Not held",
  other_arm: "Other arm", one_side: "One side only", trunk_lean: "Trunk lean", shoulder_hitch: "Shoulder shrug", other: "Other",
};

/** The rows that make sense for an exercise. */
export function rowsFor(slug: string): Row[] {
  const both = /_bilateral$/.test(slug);
  if (slug.startsWith("shoulder_abduction")) return ["clean", "in_front", "bent_elbow", "too_low", "hold", both ? "one_side" : "other_arm", "trunk_lean", "shoulder_hitch"];
  if (slug.startsWith("shoulder_flexion")) return ["clean", "bent_elbow", "too_low", "hold", both ? "one_side" : "other_arm", "trunk_lean", "shoulder_hitch"];
  if (slug.startsWith("knee_extension")) return ["clean", "too_low", "hold", ...(both ? ["one_side" as Row] : []), "trunk_lean"];
  if (slug === "sit_to_stand") return ["clean", "too_low", "hold", "trunk_lean"];
  return ["clean", "too_low", "hold"];
}

/** The rows an attempt falls in: clean, or each of its faults (not reaching is "too_low", not holding "hold"). */
export function rowsOf(a: Attempt): Row[] {
  const e = expectedOf(a);
  return e.kind === "counted" ? ["clean"] : e.faults;
}

const OLDER = new Set(["70-79", "80+"]);
const LIMITED_WORDS = /stiff|frozen|capsulitis|limited|restrict|post[- ]?op|weak/i;

/** Which profile columns a recording belongs to. */
export function profilesOf(o: {
  profile: Profile | null | undefined; script: string | null; target: number | null | undefined; templateTarget: number | null | undefined;
}): ProfileCol[] {
  const p = o.profile ?? {};
  const out: ProfileCol[] = [];
  if (p.age_band && OLDER.has(p.age_band)) out.push("older");
  const lowTarget = o.target != null && o.templateTarget != null && o.templateTarget > 0 && o.target <= 0.8 * o.templateTarget;
  if (o.script === "abduction_limited" || lowTarget || (p.condition && LIMITED_WORDS.test(p.condition))) out.push("limited");
  if (p.condition && /hypermob|ehlers|lax/i.test(p.condition)) out.push("hypermobile");
  return out.length ? out : ["normal"];
}

/** One recording as the grid sees it. */
export type Item = {
  recordingId: string; subjectId: string; posture: "seated" | "standing" | "unknown"; profiles: ProfileCol[]; attempts: Attempt[];
};
export type Cell = { attempts: number; recordings: number; people: number };
export type Grid = { rows: Row[]; cols: ProfileCol[]; cells: Record<string, Cell>; labelled: number; unlabelled: number };
export const cellKey = (r: Row, c: ProfileCol) => `${r}|${c}`;

export function buildGrid(items: Item[], rows: Row[], cols: ProfileCol[], posture: "any" | "seated" | "standing" = "any", unlabelled = 0): Grid {
  const acc = new Map<string, { attempts: number; recs: Set<string>; people: Set<string> }>();
  let labelled = 0;
  for (const it of items) {
    if (posture !== "any" && it.posture !== posture) continue;
    if (it.attempts.length) labelled++;
    for (const a of it.attempts) for (const r of rowsOf(a)) {
      if (!rows.includes(r)) continue;
      for (const c of it.profiles) {
        if (!cols.includes(c)) continue;
        const k = cellKey(r, c);
        const x = acc.get(k) ?? { attempts: 0, recs: new Set<string>(), people: new Set<string>() };
        x.attempts++; x.recs.add(it.recordingId); x.people.add(it.subjectId);
        acc.set(k, x);
      }
    }
  }
  const cells: Record<string, Cell> = {};
  for (const r of rows) for (const c of cols) {
    const x = acc.get(cellKey(r, c));
    cells[cellKey(r, c)] = { attempts: x?.attempts ?? 0, recordings: x?.recs.size ?? 0, people: x?.people.size ?? 0 };
  }
  return { rows, cols, cells, labelled, unlabelled };
}

/** The cells furthest from the goal (fewest people first, clean and normal first among equals). */
export function nextToRecord(g: Grid, goalPeople: number, max = 3): Array<{ row: Row; col: ProfileCol; people: number }> {
  const out: Array<{ row: Row; col: ProfileCol; people: number; order: number }> = [];
  g.rows.forEach((row, ri) => g.cols.forEach((col, ci) => {
    const people = g.cells[cellKey(row, col)].people;
    if (people < goalPeople) out.push({ row, col, people, order: ri + ci * 0.5 });
  }));
  return out.sort((a, b) => a.people - b.people || a.order - b.order).slice(0, max).map(({ row, col, people }) => ({ row, col, people }));
}

/** How much of the plan is covered: the share of cells at their goal. */
export function coverage(g: Grid, goalPeople: number): { met: number; cells: number } {
  const all = Object.values(g.cells);
  return { met: all.filter((c) => c.people >= goalPeople).length, cells: all.length };
}

// ── Physio agreement ───────────────────────────────────────

/** A physio's grade as count / don't count: full and partial would count. */
export const gradeCounts = (grade: string | null | undefined): boolean | null =>
  grade === "full" || grade === "partial" ? true : grade === "attempted" || grade === "would_not_count" ? false : null;

/** Physio grades against the engine's verdicts, attempt by attempt (only attempts with both). */
export function agreement(pairs: Array<{ physioCounts: boolean | null; engineCounted: boolean | null }>): { n: number; agree: number; kappa: number | null } {
  const both = pairs.filter((p): p is { physioCounts: boolean; engineCounted: boolean } => p.physioCounts !== null && p.engineCounted !== null);
  const n = both.length;
  if (!n) return { n: 0, agree: 0, kappa: null };
  const agree = both.filter((p) => p.physioCounts === p.engineCounted).length;
  const pa = both.filter((p) => p.physioCounts).length / n, pb = both.filter((p) => p.engineCounted).length / n;
  const pe = pa * pb + (1 - pa) * (1 - pb);
  const po = agree / n;
  return { n, agree, kappa: pe >= 1 ? null : (po - pe) / (1 - pe) };
}

// ── Readiness ──────────────────────────────────────────────

export type Readiness = "draft" | "measured" | "physio_agreed" | "ready";
export const READINESS: Readiness[] = ["draft", "measured", "physio_agreed", "ready"];
export const READINESS_LABEL: Record<Readiness, string> = {
  draft: "Draft", measured: "Measured", physio_agreed: "Physio agreed", ready: "Ready for patients",
};

/** Enough labelled attempts for the scoreboard to mean something, and graded attempts for agreement. */
export const MIN_SCORED_ATTEMPTS = 20;
export const MIN_GRADED_ATTEMPTS = 20;
export const AGREEMENT_BAR = 0.9;
export const REAL_USERS = 3;

export type Evidence = {
  /** The scoreboard: labelled attempts scored, and whether every bar with one was met. Null until it is run. */
  scored: { attempts: number; pass: boolean } | null;
  agreement: { n: number; agree: number } | null;
  /** Different people with a physio-reviewed therapy recording of this template. */
  realUsers: number;
};

/** Whether the evidence supports each step, with what's missing. */
export function readinessChecks(e: Evidence): Record<Exclude<Readiness, "draft">, { ok: boolean; why: string }> {
  const measured = !e.scored ? { ok: false, why: "Run the scoreboard." }
    : e.scored.attempts < MIN_SCORED_ATTEMPTS ? { ok: false, why: `${e.scored.attempts} of ${MIN_SCORED_ATTEMPTS} labelled attempts needed.` }
    : !e.scored.pass ? { ok: false, why: "Not every scoreboard bar is met." }
    : { ok: true, why: `Scoreboard bars met on ${e.scored.attempts} attempts.` };
  const a = e.agreement;
  const agreed = !a ? { ok: false, why: "Run the scoreboard." }
    : a.n < MIN_GRADED_ATTEMPTS ? { ok: false, why: `${a.n} of ${MIN_GRADED_ATTEMPTS} physio-graded attempts needed.` }
    : a.agree / a.n < AGREEMENT_BAR ? { ok: false, why: `Agreement ${Math.round((100 * a.agree) / a.n)}%, needs 90%.` }
    : { ok: true, why: `Physios agree with the engine on ${a.agree} of ${a.n} attempts.` };
  const ready = e.realUsers < REAL_USERS ? { ok: false, why: `${e.realUsers} of ${REAL_USERS} real users with reviewed sessions.` }
    : { ok: true, why: `${e.realUsers} real users with reviewed sessions.` };
  return { measured, physio_agreed: agreed, ready };
}

/** The steps a template may move to from where it is: back to any earlier one, or up one when its evidence (and every
 *  earlier step's) is met. */
export function allowedMoves(current: Readiness, e: Evidence): Readiness[] {
  const checks = readinessChecks(e);
  const i = READINESS.indexOf(current);
  const out = READINESS.slice(0, i);
  const next = READINESS[i + 1];
  if (next) {
    const upTo = READINESS.slice(1, i + 2) as Array<Exclude<Readiness, "draft">>;
    if (upTo.every((s) => checks[s].ok)) out.push(next);
  }
  return out;
}
