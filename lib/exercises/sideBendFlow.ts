// ============================================================
// lib/exercises/sideBendFlow.ts — side bends: alternating sides, and a forgiving target (v0.58.0)
// ============================================================
// Pure. Run once per frame after the rep state machine (useInferenceLoop and lib/testing/replay.ts).
//
// Alternating (`standing_side_bend_alternating`): the exercise starts leaning to the left; after each judged
// attempt (counted or missed), once the patient is back in the middle (phase ready), the prescription switches
// to the other side in place: `side`, the metric (sideBendLeftDeg <-> sideBendRightDeg) and that side's own
// target. The wrong-way check (RepCoach) and the guide read `side` every frame, so they follow the switch.
//
// Forgiving (every side bend, the owner's request): a lean that gets well on the way but stops short
// (failed_height, peak at least `REAL_TRY` of the way from the start line to the target) lowers THAT side's
// target half way toward what they reached, never below `FLOOR` of the physio's target nor within 2° of the
// start line, at most `MAX_EASES` times per side. Leena encourages ("lean a little bit more"); the screen logs
// it as an adaptation for the physio.
// ============================================================

import { formOf } from "@/lib/interpreter/formSettings";
import type { ExercisePrescription } from "@/lib/types/exercise";
import type { RuntimeRepState } from "@/lib/engine/runtimeTypes";

export type BendSide = "left" | "right";

export const ALTERNATING_SLUG = "standing_side_bend_alternating";
export const FLOOR = 0.75;       // never below 75% of the physio's target
export const EASE_SHARE = 0.5;   // half way from the target toward the peak reached
export const MAX_EASES = 2;      // per side, per exercise
export const REAL_TRY = 0.5;     // the peak got at least half way from the start line to the target
export const MIN_STEP = 0.5;     // smaller changes aren't worth it

export const isSideBend = (slug: string | null | undefined) => !!slug && slug.startsWith("standing_side_bend");
export const isAlternating = (slug: string | null | undefined) => slug === ALTERNATING_SLUG;
export const metricFor = (s: BendSide) => (s === "left" ? "sideBendLeftDeg" : "sideBendRightDeg");
export const otherSide = (s: BendSide): BendSide => (s === "left" ? "right" : "left");

export type SideBendEvent =
  | { kind: "ease"; side: BendSide; from: number; to: number; peak: number; base: number; n: number }
  | { kind: "switch"; to: BendSide; target: number };

const r1 = (v: number) => Math.round(v * 10) / 10;

/** Where an attempt that stopped short at `peak` puts the target, or null to leave it. */
export function easedTarget(target: number, base: number, start: number, peak: number, floorShare = FLOOR): number | null {
  if (!(peak < target) || floorShare >= 1) return null; // v0.78.0: the clinic may not allow lowering at all
  if (peak < start + REAL_TRY * (target - start)) return null; // a half-hearted lean: encourage, don't ease
  const floor = Math.max(floorShare * base, start + 2);
  const to = r1(Math.max(floor, target - EASE_SHARE * (target - peak)));
  return target - to >= MIN_STEP ? to : null;
}

/** Point a side bend prescription at one side (in place). */
export function pointTo(p: ExercisePrescription, side: BendSide, target: number) {
  p.side = side;
  p.target = { ...p.target, metric: metricFor(side) };
  p.targetThreshold = target;
  p.description = `Reach your ${otherSide(side)} arm up and lean over to your ${side}, hold, then come back up slowly.`;
}

export class SideBendFlow {
  readonly slug: string;
  private base: Record<BendSide, number>;
  private target: Record<BendSide, number>;
  private eases: Record<BendSide, number> = { left: 0, right: 0 };
  private peak: number | null = null;
  private switchDue = false;

  private readonly p: ExercisePrescription;

  constructor(p: ExercisePrescription) {
    this.p = p;
    this.slug = p.id ?? "";
    const t = p.targetThreshold;
    this.base = { left: t, right: t };
    this.target = { left: t, right: t };
  }

  /** Made for this prescription (the live loop keeps one flow per exercise's prescription object). */
  isFor(p: ExercisePrescription) { return this.p === p; }

  /** This side's target now (after any easing). */
  targetFor(s: BendSide) { return this.target[s]; }
  easesFor(s: BendSide) { return this.eases[s]; }

  /** One frame, after the rep state machine. May change `p` in place; returns what happened. */
  update(rep: RuntimeRepState, p: ExercisePrescription, metric: number | null): SideBendEvent[] {
    if (!isSideBend(p.id)) return [];
    const out: SideBendEvent[] = [];
    const side = (p.side === "right" ? "right" : "left") as BendSide;
    if (rep.phase === "lifting" || rep.phase === "top" || rep.phase === "holding") {
      if (metric !== null && Number.isFinite(metric)) this.peak = this.peak === null ? metric : Math.max(this.peak, metric);
    }
    if (rep.justFailedRep && rep.lastRepEvaluation.reason === "failed_height" && this.peak !== null
        && this.eases[side] < MAX_EASES) {
      const from = p.targetThreshold;
      const to = easedTarget(from, this.base[side], p.startThreshold, this.peak, formOf(p).easeFloorPct / 100);
      if (to !== null) {
        this.eases[side] += 1;
        this.target[side] = to;
        p.targetThreshold = to;
        out.push({ kind: "ease", side, from, to, peak: r1(this.peak), base: this.base[side], n: this.eases[side] });
      }
    }
    if (rep.justCompletedRep || rep.justFailedRep) {
      this.peak = null;
      if (isAlternating(p.id) && rep.phase !== "complete") this.switchDue = true;
    }
    if (this.switchDue && rep.phase === "ready" && !rep.justCompletedRep) {
      this.switchDue = false;
      const to = otherSide(side);
      pointTo(p, to, this.target[to]);
      out.push({ kind: "switch", to, target: this.target[to] });
    }
    if (rep.phase === "ready" && !rep.justFailedRep) this.peak = null;
    return out;
  }
}

/** What Leena says when she makes a side a little easier. */
export function easeLine(side: BendSide, n: number): string {
  return n === 1
    ? `Good effort, that was close. Lean a little bit more to your ${side} if you can, I've made the target a touch easier.`
    : `Nearly there. Just bend a little bit more to your ${side}, as far as is comfortable.`;
}

/** What Leena says as the alternating exercise switches side. */
export const switchLine = (to: BendSide) => `Now lean to your ${to}.`;

/** The lines to make ahead. */
export const SIDE_BEND_LINES = [
  easeLine("left", 1), easeLine("left", 2), easeLine("right", 1), easeLine("right", 2), switchLine("left"), switchLine("right"),
];
