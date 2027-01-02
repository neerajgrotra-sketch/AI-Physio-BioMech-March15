// ============================================================
// lib/coaching/grade.ts — graded reps and the live target (docs/GRADED_REPS.md, step 2)
// ============================================================
// Pure. Run once per frame straight after the rep state machine, in the session loop (lib/session/useInferenceLoop.ts)
// and the replay (lib/testing/replay.ts), so a recording replays as it ran.
//
// The owner, 29-30 Dec 2026: "It cannot be a yes or no … somebody is trying and they're not reaching the prescribed
// level … coach should encourage … and then from there maybe even dynamically drop the level. But then … if they're
// able to push themselves higher … coach should readjust it … and then able to actually increase it to go higher."
//
// What it does, for exercises measured by one angle (arm raise, arm out, knee straightening, curl, knee raise; not yet
// side bends, sit to stand or the alternating exercises, which have their own flows):
//   - Grades each attempt on its two amounts, how far (height) and how long (the hold): "full" at the physio's goal,
//     "partial" between the floor and the goal, "not_yet" under the floor. A miss for anything else (form, balance,
//     the other arm, both arms) is left as it is: graded "form", not counted (form grading is a later step).
//   - Counts a partial attempt (a height or hold miss above the floor) as a rep, when partial reps count
//     (`partialCounts`). The rep state is turned from a miss into a counted rep in the frame it was judged.
//   - Keeps a LIVE TARGET between the floor and the goal: after `dropAfter` attempts in a row short of it, it drops to
//     just under what they reached (`dropMarginDeg`; holds 5% of the goal's time); after a rep past it by `raiseBy`% of
//     the range, it rises to just under that rep; after `raiseAfter` reps in a row at it, it rises a step (`stepPct`% of
//     the way left to the goal). Not raised while the reps are shrinking (`fatiguePct`). Never above the goal, never
//     under the floor.
//   - A rep is judged against the target it started with: a change waits until the rep is over and the patient is
//     back at rest (or starting the next one).
//   - Says when a lift goes past the live target mid-rep ("beyond"), for "There you go!" (step 3, the words).
// The prescription's target (`targetThreshold`, `target.targetValue`) and hold (`hold.durationMs`) are changed in place,
// as the struggle rule does, so the screen's target line and Leena's figure follow it.
// Off unless the exercise's form settings say so (`gradeOn`), so recordings made before replay as they ran.
// ============================================================

import { formOf, type FormSettings } from "@/lib/interpreter/formSettings";
import { zeroOf } from "@/lib/coaching/struggle";
import { isAlternating } from "@/lib/exercises/sideBendFlow";
import { ruleFor } from "@/lib/exercises/rulebook";
import type { ExercisePrescription } from "@/lib/types/exercise";
import type { RuntimeRepState } from "@/lib/engine/runtimeTypes";
import type { CoachSettings } from "@/lib/coach/coachSettings";

export type Grade = "full" | "partial" | "not_yet" | "form";

/** The settings (Coach Lab, "Meeting the patient where they are"; carried by the exercise's form settings). */
export type GradeTune = {
  floorPct: number;        // the least that counts, % of the way from rest to the goal
  acceptablePct: number;   // "nearly there" from here (the words and the physio's review)
  holdFloorPct: number;    // the least of the hold's time that counts
  partialCounts: boolean;  // a partial attempt counts toward the reps
  dropAfter: number;       // attempts in a row short of the live target before it drops
  dropMarginDeg: number;   // the dropped target sits this far under what they reached
  raiseByPct: number;      // a rep past the live target by this % of the range raises it to that rep
  raiseAfter: number;      // reps in a row at the live target before it rises a step (0: never)
  stepPct: number;         // that step, % of the way left to the goal
  fatiguePct: number;      // reps shrinking by this % of the range: no raising
};

export const GRADE_DEFAULTS: GradeTune = {
  floorPct: 60, acceptablePct: 80, holdFloorPct: 60, partialCounts: true,
  dropAfter: 2, dropMarginDeg: 3, raiseByPct: 5, raiseAfter: 2, stepPct: 10, fatiguePct: 15,
};
export const HOLD_MARGIN_SHARE = 0.05;  // a dropped hold sits 5% of the goal's time under what they held
export const MIN_HOLD_STEP_MS = 250;
export const MIN_STEP_DEG = 1;

export const GRADE_RANGES: Record<Exclude<keyof GradeTune, "partialCounts">, readonly [number, number]> = {
  floorPct: [30, 100], acceptablePct: [50, 100], holdFloorPct: [30, 100], dropAfter: [1, 5], dropMarginDeg: [0, 10],
  raiseByPct: [1, 25], raiseAfter: [0, 5], stepPct: [0, 50], fatiguePct: [5, 50],
};

/** A complete, clamped set from any partial one. */
export function makeGradeTune(p: Partial<GradeTune> | null | undefined): GradeTune {
  const out = { ...GRADE_DEFAULTS };
  for (const k of Object.keys(GRADE_RANGES) as Array<keyof typeof GRADE_RANGES>) {
    const v = p?.[k];
    if (typeof v === "number" && Number.isFinite(v)) {
      const [lo, hi] = GRADE_RANGES[k];
      out[k] = Math.max(lo, Math.min(hi, v));
    }
  }
  if (typeof p?.partialCounts === "boolean") out.partialCounts = p.partialCounts;
  return out;
}

/** The Coach Lab's grade settings as an exercise carries them (lib/interpreter/formSettings.ts `grade`). */
export const gradeFromCoach = (c: Pick<CoachSettings, "gradeFloorPct" | "gradeAcceptablePct" | "gradeHoldFloorPct" | "gradePartialCounts"
  | "gradeDropAfter" | "gradeDropMarginDeg" | "gradeRaiseByPct" | "gradeRaiseAfter" | "gradeStepPct" | "gradeFatiguePct">): GradeTune => ({
  floorPct: c.gradeFloorPct, acceptablePct: c.gradeAcceptablePct, holdFloorPct: c.gradeHoldFloorPct, partialCounts: c.gradePartialCounts,
  dropAfter: c.gradeDropAfter, dropMarginDeg: c.gradeDropMarginDeg, raiseByPct: c.gradeRaiseByPct, raiseAfter: c.gradeRaiseAfter,
  stepPct: c.gradeStepPct, fatiguePct: c.gradeFatiguePct,
});

/** The grading an exercise runs with, or null when it's off. */
export function gradeTuneOf(p: { form?: FormSettings | null } | null | undefined): GradeTune | null {
  const f = formOf(p);
  return f.gradeOn ? makeGradeTune(f.grade) : null;
}

/** Exercises graded here: every one with a movement file (v0.171.0: side bends, Sit to Stand and the alternating
 *  exercises too; until then, only one angle with no flow of its own). */
export const gradeApplies = (slug: string | null | undefined) => !!slug && ruleFor(slug) !== null;
/** v0.171.0: its own flow sets the live target (side bends, alternating exercises): grading judges, never moves it. */
export const flowOwnsTarget = (slug: string | null | undefined) => isAlternating(slug) || ruleFor(slug)?.grading?.target === "flow";
/** v0.171.0: a partial rep counts (the clinic's setting), unless the movement says it never does (Sit to Stand). */
export const partialMayCount = (slug: string | null | undefined) => ruleFor(slug)?.grading?.partialCounts !== false;
/** Where "0% of the way" is: the movement's own, or the metric's usual (struggle.ts zeroOf). */
export const gradeZero = (slug: string | null | undefined, metric: string) => ruleFor(slug)?.grading?.zero ?? zeroOf(metric);

export type GradeEvent =
  | { kind: "graded"; n: number; grade: Grade; counted: boolean; converted: boolean; near: boolean; peak: number; pct: number;
      heldMs: number | null; reason: string | null; target: number; goal: number; holdMs: number; goalHoldMs: number }
  | { kind: "lower"; what: "height"; from: number; to: number; goal: number; floor: number }
  | { kind: "lower"; what: "hold"; from: number; to: number; goal: number; floor: number }
  | { kind: "raise"; what: "height"; from: number; to: number; goal: number; why: "beat" | "steady" }
  | { kind: "raise"; what: "hold"; from: number; to: number; goal: number; why: "steady" }
  | { kind: "beyond"; target: number; value: number };

const r1 = (v: number) => Math.round(v * 10) / 10;

/** `level`: the lowest reading while held (after HOLD_SETTLE_MS), the height they could keep; null before a hold. */
type Attempt = { peak: number; heldMs: number; beyondSaid: boolean; level: number | null; path: Array<[number, number]> };
export const HOLD_SETTLE_MS = 300;
/** v0.167.1: an attempt short of the live target is held while it stays within this of its own peak (the owner's
 *  Test 001: an arm flicked to 93° and dropped back to the lap counted as a partial curl, held 0 s of 2 s). */
export const NEAR_PEAK_DEG = 8;
const PATH_MAX = 2000;
/** The longest time a try stayed within NEAR_PEAK_DEG of its peak. */
export function nearPeakMs(path: Array<[number, number]>, peak: number): number {
  let best = 0, from: number | null = null;
  for (const [t, v] of path) {
    if (v >= peak - NEAR_PEAK_DEG) { from ??= t; best = Math.max(best, t - from); }
    else from = null;
  }
  return best;
}

export class GradeWatch {
  private readonly p: ExercisePrescription;
  private goal: number | null = null;       // the physio's target when the first lift began (after calibration)
  private goalHold = 0;
  private attempt: Attempt | null = null;
  private n = 0;
  private shortH: number[] = [];            // peaks of the attempts in a row short of the live height
  private shortT: number[] = [];            // holds of the attempts in a row short of the live hold
  private steadyH = 0;                      // reps in a row at the live height (not past it by raiseBy)
  private steadyT = 0;
  private peaks: number[] = [];
  private pending: { target?: number; holdMs?: number } | null = null;
  /** Every attempt's grade, in order (the physio's review; the screen's words in step 3). */
  readonly grades: Grade[] = [];

  constructor(p: ExercisePrescription) { this.p = p; }
  isFor(p: ExercisePrescription) { return this.p === p; }
  get goalTarget() { return this.goal; }

  /** The rep state after grading (a partial attempt turned into a counted rep), and what happened. */
  update(rep: RuntimeRepState, p: ExercisePrescription, metric: number | null, now: number): { rep: RuntimeRepState; events: GradeEvent[] } {
    const tune = gradeTuneOf(p);
    if (!tune || !gradeApplies(p.id)) return { rep, events: [] };
    const out: GradeEvent[] = [];
    const z = gradeZero(p.id, p.target.metric);

    // A change waits until the rep is over: back at rest, or starting the next one.
    if (this.pending && (rep.phase === "ready" || rep.phase === "lifting") && !rep.justFailedRep && !rep.justCompletedRep) {
      const { target, holdMs } = this.pending;
      if (target !== undefined) {
        p.targetThreshold = target;
        if (p.target) p.target = { ...p.target, targetValue: target } as typeof p.target;
      }
      if (holdMs !== undefined) p.hold = { ...p.hold, durationMs: holdMs };
      this.pending = null;
    }

    const active = rep.phase === "lifting" || rep.phase === "top" || rep.phase === "holding";
    if (active && metric !== null && Number.isFinite(metric)) {
      if (this.goal === null) { this.goal = p.targetThreshold; this.goalHold = p.hold?.required ? p.hold.durationMs : 0; }
      const a = this.attempt ?? (this.attempt = { peak: metric, heldMs: 0, beyondSaid: false, level: null, path: [] });
      a.peak = Math.max(a.peak, metric);
      if (a.path.length < PATH_MAX) a.path.push([now, metric]);
      if ((rep.phase === "holding" || rep.phase === "top") && rep.enteredTopAtMs !== null) {
        a.heldMs = Math.max(a.heldMs, (rep.dipStartedAtMs ?? now) - rep.enteredTopAtMs); // a dip's grace isn't held
        if (rep.phase === "holding" && now - rep.enteredTopAtMs >= HOLD_SETTLE_MS) a.level = Math.min(a.level ?? metric, metric);
      }
      const span = this.goal - z;
      if (!a.beyondSaid && p.targetThreshold < this.goal - 0.5 && metric >= p.targetThreshold + (tune.raiseByPct / 100) * span) {
        a.beyondSaid = true;
        out.push({ kind: "beyond", target: r1(p.targetThreshold), value: r1(metric) });
      }
    }

    const judged = rep.justCompletedRep || rep.justFailedRep;
    if (!judged || this.goal === null) {
      if (!active && !judged) this.attempt = null;
      return { rep, events: out };
    }

    // ── Grade the attempt ──
    const a = this.attempt ?? { peak: metric ?? p.targetThreshold, heldMs: 0, beyondSaid: false, level: null, path: [] };
    this.attempt = null;
    this.n += 1;
    const goal = this.goal, span = Math.max(1e-6, goal - z);
    const floor = this.floorOf(p, tune);
    const holdOn = !!p.hold?.required && this.goalHold > 0;
    const holdFloor = this.goalHold * tune.holdFloorPct / 100;
    const peak = rep.justCompletedRep ? Math.max(a.peak, p.targetThreshold) : a.peak;
    const pct = Math.max(0, Math.min(1.5, (peak - z) / span)) * 100;
    const reason = rep.justFailedRep ? rep.lastRepEvaluation.reason ?? null : null;
    // A try short of the live target never reached the hold: its hold is the time it stayed near its own peak.
    const heldMs = holdOn ? (rep.justCompletedRep ? Math.max(a.heldMs, p.hold.durationMs)
      : reason === "failed_height" ? nearPeakMs(a.path, a.peak) : a.heldMs) : null;

    let grade: Grade, converted = false;
    if (rep.justCompletedRep) {
      const fullH = p.targetThreshold >= goal - 0.5 || peak >= goal - 0.5;
      const fullT = !holdOn || p.hold.durationMs >= this.goalHold - 1;
      grade = fullH && fullT ? "full" : "partial";
    } else if (reason === "failed_height" || reason === "failed_hold") {
      const heightOk = peak >= floor;
      // The rep's grade is its lowest criterion (docs/GRADED_REPS.md): a hold under the floor is not yet, short or not.
      const holdOk = !holdOn || (heldMs ?? 0) >= holdFloor;
      grade = heightOk && holdOk ? "partial" : "not_yet";
      if (grade === "partial" && tune.partialCounts && partialMayCount(p.id)) converted = true;
    } else grade = "form";

    let next = rep;
    if (converted) {
      const repCount = rep.repCount + 1;
      next = {
        ...rep, repCount, justCompletedRep: true, justFailedRep: false,
        lastRepEvaluation: { outcome: "success", reason: null },
        // A height miss is judged back at rest ("ready"); with the last rep counted there, the exercise is done.
        phase: rep.phase === "ready" && repCount >= p.repTarget ? "complete" : rep.phase,
      };
    }
    this.grades.push(grade);
    out.push({
      kind: "graded", n: this.n, grade, counted: next.justCompletedRep, converted, near: pct >= tune.acceptablePct, peak: r1(peak), pct: Math.round(pct),
      heldMs: heldMs === null ? null : Math.round(heldMs), reason, target: r1(p.targetThreshold), goal: r1(goal),
      holdMs: holdOn ? p.hold.durationMs : 0, goalHoldMs: this.goalHold,
    });

    // ── Move the live target ──
    if (grade === "form") return { rep: next, events: out };
    // v0.171.0: a side bend or an alternating exercise eases its own targets (sideBendFlow.ts): judged only.
    if (flowOwnsTarget(p.id)) return { rep: next, events: out };
    this.peaks.push(peak);
    const live = this.pending?.target ?? p.targetThreshold;
    const liveHold = this.pending?.holdMs ?? (holdOn ? p.hold.durationMs : 0);
    const reachedH = rep.justCompletedRep || reason === "failed_hold";
    const reachedT = rep.justCompletedRep;
    const plan: { target?: number; holdMs?: number } = {};

    if (!reachedH) {
      this.shortH.push(peak); this.steadyH = 0;
      if (this.shortH.length >= tune.dropAfter) {
        const to = r1(Math.max(floor, Math.min(...this.shortH.slice(-tune.dropAfter)) - tune.dropMarginDeg));
        if (to < live - 0.5) { plan.target = to; out.push({ kind: "lower", what: "height", from: r1(live), to, goal: r1(goal), floor: r1(floor) }); }
        this.shortH = [];
      }
    } else {
      this.shortH = [];
      const fatigued = this.fatigued(span, tune);
      if (live < goal - 0.5 && !fatigued) {
        // Past it: judged on the height they held (a brief overshoot isn't a new level), else the peak (no hold).
        const kept = holdOn && a.level !== null ? Math.max(live, a.level) : peak;
        if (rep.justCompletedRep && kept >= live + (tune.raiseByPct / 100) * span) {
          const to = r1(Math.min(goal, Math.max(live, kept - tune.dropMarginDeg)));
          if (to > live + 0.5) { plan.target = to; out.push({ kind: "raise", what: "height", from: r1(live), to, goal: r1(goal), why: "beat" }); }
          this.steadyH = 0;
        } else if (rep.justCompletedRep && tune.raiseAfter > 0 && ++this.steadyH >= tune.raiseAfter) {
          // Never above what they've shown they can keep, less the margin: the count stays fair; inviting more is
          // Leena's words (step 3).
          const to = r1(Math.min(goal, live + Math.max(MIN_STEP_DEG, (tune.stepPct / 100) * (goal - live)), kept - tune.dropMarginDeg));
          if (tune.stepPct > 0 && to > live + 0.5) { plan.target = to; out.push({ kind: "raise", what: "height", from: r1(live), to, goal: r1(goal), why: "steady" }); }
          this.steadyH = 0;
        }
      }
    }

    if (holdOn && reachedH) {
      if (!reachedT) {
        this.shortT.push(a.heldMs); this.steadyT = 0;
        if (this.shortT.length >= tune.dropAfter) {
          const to = Math.round(Math.max(holdFloor, Math.min(...this.shortT.slice(-tune.dropAfter)) - HOLD_MARGIN_SHARE * this.goalHold));
          if (to < liveHold - 100) { plan.holdMs = to; out.push({ kind: "lower", what: "hold", from: liveHold, to, goal: this.goalHold, floor: Math.round(holdFloor) }); }
          this.shortT = [];
        }
      } else {
        this.shortT = [];
        if (liveHold < this.goalHold - 1 && tune.raiseAfter > 0 && !this.fatigued(span, tune) && ++this.steadyT >= tune.raiseAfter) {
          const to = Math.round(Math.min(this.goalHold, liveHold + Math.max(MIN_HOLD_STEP_MS, (tune.stepPct / 100) * (this.goalHold - liveHold))));
          if (tune.stepPct > 0 && to > liveHold) { plan.holdMs = to; out.push({ kind: "raise", what: "hold", from: liveHold, to, goal: this.goalHold, why: "steady" }); }
          this.steadyT = 0;
        }
      }
    }
    if (plan.target !== undefined || plan.holdMs !== undefined) this.pending = { ...this.pending, ...plan };
    return { rep: next, events: out };
  }

  /** The least that counts, in the metric's units: `floorPct` of the way from rest to the goal, above the start line. */
  floorOf(p: ExercisePrescription, tune: GradeTune): number {
    const z = gradeZero(p.id, p.target.metric), goal = this.goal ?? p.targetThreshold;
    return Math.max(z + (tune.floorPct / 100) * (goal - z), p.startThreshold + 2);
  }

  /** The reps getting smaller: the last two well under the best before them. v0.167.1: a rep past the goal counts as
   *  the goal (Test 001's arm raise: a first rep to 139° of 110° made every later rep look tired, so a lowered target
   *  never rose again, even after a full 127° rep). */
  private fatigued(span: number, tune: GradeTune): boolean {
    const cap = this.goal ?? Infinity;
    const k = this.peaks.map((v) => Math.min(v, cap));
    if (k.length < 4) return false;
    const best = Math.max(...k.slice(0, -2));
    const recent = (k[k.length - 1] + k[k.length - 2]) / 2;
    return recent < best - (tune.fatiguePct / 100) * span;
  }
}
