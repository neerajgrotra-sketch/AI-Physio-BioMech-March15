// ============================================================
// lib/coaching/struggle.ts — when the patient struggles (v0.88.0, the owner after run A-25DE63B1)
// ============================================================
// Pure. Run once per frame after the rep state machine (useInferenceLoop and lib/testing/replay.ts), like
// SideBendFlow. The owner: "what will a real physio do … it's ok, you are doing great, bring it down, take a breather
// and let's try again … Leena could be forgiving: if that is the max height they can go, lower the goal and accept
// the rep and keep encouraging."
//
// A STRUGGLE is a genuine lift that stalls short of the target: while lifting, no new height (`RISE_DEG`) for
// `STALL_MS` (one "a little higher" first, at the rep coach's 1.5 s; none after a struggle in the exercise), still up (within `SAG_DEG` of the best), and at least `REAL_TRY` of the way from the start line to the
// target. Then, once per attempt:
//   - at or above the clinic's floor (Coach Lab `easeFloorPct` of the physio's target, measured from a knee bent at
//     90 for knees, from straight down for arms), the target is lowered to just under where they are
//     (`MARGIN_DEG`), so the hold starts and the rep counts at their limit ("ease"); at most `MAX_EASES` an exercise;
//     the target stays there for the rest of the exercise. The screen flags it for the physio.
//   - below the floor (or eased enough, or the clinic doesn't allow lowering): "breather": the screen reassures them,
//     asks them to bring it down and rests the reps `BREATHER_MS`, then invites another try. That attempt is not a miss.
// After `FEWER_AFTER` struggles in an exercise, fewer reps (at most `MAX_FEWER` under the physio's, never fewer than
// counted + 1); after `MOVE_ON_AFTER`, once half the reps were tried, moving on. Arm raises and knees (`appliesTo`).
// Off unless the exercise's form settings say so (`struggleOn`), so older recordings replay as they ran.
// v0.133.0 (the owner: "we should be building these as settings"): the stall time, eases, breather, fewer-reps and
// move-on counts come from the exercise's form settings (Coach Lab, "When a patient struggles"; `tuneOf`); the
// constants below are the defaults, used when a setting is absent (recordings made before).
// ============================================================

import { formOf, type FormSettings } from "@/lib/interpreter/formSettings";
import { ruleFor } from "@/lib/exercises/rulebook";
import type { ExercisePrescription } from "@/lib/types/exercise";
import type { RuntimeRepState } from "@/lib/engine/runtimeTypes";

export const STALL_MS = 2500;     // no new height for this long while lifting (RepCoach's "a little higher" comes at 1.5 s)
export const RISE_DEG = 3;        // a new height must beat the last by this much
export const SAG_DEG = 8;         // still trying: within this of the best height
export const REAL_TRY = 0.5;      // at least half way from the start line to the target
export const MARGIN_DEG = 3;      // the eased target sits this far under where they are
export const MIN_STEP = 1;        // smaller eases aren't worth it
export const MAX_EASES = 2;       // reps counted at their limit, per exercise
export const BREATHER_MS = 12000;
export const FEWER_AFTER = 3;     // struggles in an exercise before fewer reps
export const MOVE_ON_AFTER = 4;   // struggles before moving on (once half the reps were tried)
export const MAX_FEWER = 2;

export type StruggleEvent =
  | { kind: "ease"; from: number; to: number; peak: number; base: number; floor: number; n: number }
  | { kind: "breather"; peak: number; base: number; floor: number; why: "below_floor" | "eased_enough" | "no_lowering" }
  | { kind: "fewer"; from: number; to: number; left: number }
  | { kind: "move_on"; tried: number; of: number };

const r1 = (v: number) => Math.round(v * 10) / 10;

export type StruggleTune = { stallMs: number; maxEases: number; breatherMs: number; fewerAfter: number; maxFewer: number; moveOnAfter: number };

/** The struggle numbers an exercise runs with: its form settings', else the built-in ones. */
export function tuneOf(p: { form?: FormSettings | null } | null | undefined): StruggleTune {
  const f = formOf(p);
  return {
    stallMs: f.struggleStallMs ?? STALL_MS, maxEases: f.struggleMaxEases ?? MAX_EASES, breatherMs: f.breatherMs ?? BREATHER_MS,
    fewerAfter: f.struggleFewerAfter ?? FEWER_AFTER, maxFewer: f.struggleMaxFewer ?? MAX_FEWER, moveOnAfter: f.struggleMoveOnAfter ?? MOVE_ON_AFTER,
  };
}

/** Where a metric's scale starts for the floor: a knee bent at 90, else straight down / upright (0). */
export const zeroOf = (metric: string) => (/KneeExtensionDeg$|^kneeAngle/.test(metric) ? 90 : 0);

/** The lowest target a struggle may count at. */
export function struggleFloor(base: number, start: number, metric: string, pct: number): number {
  const z = zeroOf(metric);
  return Math.max(z + (Math.min(100, pct) / 100) * (base - z), start + 2);
}

// Not sit to stand (no angle) nor side bends: their range is a few degrees, and they have their own forgiving rule
// (lib/exercises/sideBendFlow.ts); a breather there would drop the very lean it eases on.
// v0.123.0 (rulebook R3): the exercise's rule (`struggle`). An exercise the rulebook doesn't know: as before (yes).
export const appliesTo = (slug: string | null | undefined) => !!slug && (ruleFor(slug)?.struggle ?? true);

type Attempt = { best: number; anchor: number; anchorAt: number; fired: boolean };

export class StruggleWatch {
  private readonly p: ExercisePrescription;
  private base: number | null = null;     // the target when the first lift began (after calibration)
  private baseReps: number;
  private attempt: Attempt | null = null;
  private eases = 0;
  private struggles = 0;
  private handled = 0;                    // struggles already weighed for fewer reps / moving on
  private judged = 0;
  private breathers = 0;
  private fewerDone = false;
  private movedOn = false;
  /** An eased attempt waiting to be judged (the screen praises it when it counts). */
  easedPending = false;

  constructor(p: ExercisePrescription) {
    this.p = p;
    this.baseReps = p.repTarget;
  }

  isFor(p: ExercisePrescription) { return this.p === p; }
  get count() { return this.struggles; }
  get easeCount() { return this.eases; }

  update(rep: RuntimeRepState, p: ExercisePrescription, metric: number | null, now: number): StruggleEvent[] {
    if (!appliesTo(p.id) || !formOf(p).struggleOn) return [];
    const out: StruggleEvent[] = [];
    const tune = tuneOf(p);
    if (rep.justCompletedRep || rep.justFailedRep) { this.judged += 1; if (!rep.justCompletedRep) this.easedPending = false; }

    if (rep.phase === "lifting" && metric !== null && Number.isFinite(metric)) {
      this.base ??= p.targetThreshold;
      const a = this.attempt ?? (this.attempt = { best: metric, anchor: metric, anchorAt: now, fired: false });
      a.best = Math.max(a.best, metric);
      if (metric >= a.anchor + RISE_DEG) { a.anchor = metric; a.anchorAt = now; }
      const target = p.targetThreshold, start = p.startThreshold;
      const real = a.best >= start + REAL_TRY * (target - start) && a.best < target;
      const stillUp = metric >= a.best - SAG_DEG;
      const stalledFor = now - a.anchorAt;
      if (!a.fired && real && stillUp && stalledFor >= tune.stallMs) {
        a.fired = true;
        const form = formOf(p);
        // v0.166.0 (docs/GRADED_REPS.md): with graded reps on (lib/coaching/grade.ts), lowering here is the live
        // target's drop mid-lift: down to grading's floor (not the AI's ease floor), as often as needed (the live
        // target rises again when they can do more), and only a stall under the floor counts as a struggle (a breather,
        // fewer reps, moving on).
        const graded = form.gradeOn === true;
        const base = this.base;
        const floorPct = graded ? Math.max(30, Math.min(100, Number(form.grade?.floorPct ?? 60))) : form.easeFloorPct;
        const floor = r1(struggleFloor(base, start, p.target.metric, floorPct));
        const to = r1(Math.min(a.best, metric) - MARGIN_DEG);
        const peak = r1(a.best);
        // Graded, and already within a degree of the live target: nothing to lower, and no struggle.
        if (graded && to >= floor && target - to < MIN_STEP) return out;
        if (!graded || to < floor || target - to < MIN_STEP) this.struggles += 1;
        if (floorPct >= 100) out.push({ kind: "breather", peak, base, floor, why: "no_lowering" });
        else if (!graded && this.eases >= tune.maxEases) out.push({ kind: "breather", peak, base, floor, why: "eased_enough" });
        else if (to < floor || target - to < MIN_STEP) out.push({ kind: "breather", peak, base, floor, why: "below_floor" });
        else {
          this.eases += 1;
          p.targetThreshold = to;
          if (p.target) p.target = { ...p.target, targetValue: to } as typeof p.target;
          this.easedPending = true;
          out.push({ kind: "ease", from: r1(target), to, peak, base, floor, n: this.eases });
        }
        if (out[out.length - 1]?.kind === "breather") this.breathers += 1;
      }
    } else if (rep.phase !== "lifting") {
      this.attempt = null;
    }

    // Back at rest after a struggle: fewer reps, or moving on.
    if (rep.phase === "ready" && this.struggles > this.handled) {
      this.handled = this.struggles;
      const tried = this.judged + this.breathers;
      const counted = rep.repCount;
      if (this.struggles >= tune.moveOnAfter && !this.movedOn && tried * 2 >= p.repTarget && counted < p.repTarget) {
        this.movedOn = true;
        out.push({ kind: "move_on", tried, of: p.repTarget });
      } else if (this.struggles >= tune.fewerAfter && !this.fewerDone) {
        const to = Math.max(this.baseReps - tune.maxFewer, counted + 1, 1);
        if (to < p.repTarget) {
          this.fewerDone = true;
          const from = p.repTarget;
          p.repTarget = to;
          out.push({ kind: "fewer", from, to, left: to - counted });
        }
      }
    }
    return out;
  }
}

// ── Leena's words (no degrees; made ahead) ──────────────────────────────

export type StruggleMove = "forward" | "side" | "knee";

// v0.123.0 (rulebook R3): from the exercise's rule (the coach's movement).
export const moveOf = (slug: string): StruggleMove => {
  const c = ruleFor(slug)?.coach;
  return c === "knee" || c === "side" ? c : "forward";
};

const downWords = (m: StruggleMove, both: boolean) =>
  m === "knee" ? (both ? "Bring your legs down" : "Bring your leg down")
  : both ? "Bring your arms down" : "Bring your arm down";

/** Reassure, bring it down, breathe (said when the reps rest). Varied by how many breathers so far. */
export function breatherLine(m: StruggleMove, both: boolean, n: number): string {
  const down = downWords(m, both);
  return n % 2 === 1
    ? `I can see that one's hard. That's okay, you're doing really well. ${down}, and take a little breather.`
    : `That's alright, it's a tough one. ${down}, relax, and take a few breaths.`;
}

export const AGAIN_LINES = ["Whenever you're ready, let's try again.", "Okay, let's have another go, nice and easy."];

/** Said when a rep counted at their limit. */
export const EASED_LINES = [
  "Well done, that one counts. That's your height today, and that's perfectly fine.",
  "That counts too. You're working hard, keep it up.",
];

export const fewerLine = (left: number) =>
  left <= 1 ? "You've worked really hard. Let's do just one more." : `You've worked really hard. Let's do just ${left} more.`;

export const MOVE_ON_LINE = "That's plenty for this one. You did really well. Let's move on.";

/** Every line, to make ahead. */
export const STRUGGLE_LINES = [...new Set([
  ...(["forward", "side", "knee"] as StruggleMove[]).flatMap((m) => [false, true].flatMap((b) => [breatherLine(m, b, 1), breatherLine(m, b, 2)])),
  ...AGAIN_LINES, ...EASED_LINES, ...[1, 2, 3, 4, 5].map(fewerLine), MOVE_ON_LINE,
])];
