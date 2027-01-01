// ============================================================
// lib/exercises/sideBendFlow.ts — side bends: alternating sides, and a forgiving target (v0.58.0)
// ============================================================
// Pure. Run once per frame after the rep state machine (useInferenceLoop and lib/testing/replay.ts).
//
// Alternating (`standing_side_bend_alternating`): the exercise starts leaning to the left; after each judged
// attempt (counted or missed), once the patient is back in the middle (phase ready), the prescription switches
// to the other side in place: `side`, the metric (sideBendLeftDeg <-> sideBendRightDeg) and that side's own
// target. The wrong-way check (RepCoach) and the guide read `side` every frame, so they follow the switch.
// v0.162.1 (run A-38ECBED2, the owner: "leena could not figure out alternating side bends, keep getting confused"): a
// missed attempt is tried again on the same side, as her correction asks ("Reach your right arm up…"); the side
// switches after a counted rep, or after `MISSES_TO_SWITCH` misses in a row on one side (so nobody is stuck). Switching
// after every miss had her correct one side while the flow had moved to the other: "Other way!" four times.
//
// Forgiving (every side bend, the owner's request): a lean that gets well on the way but stops short
// (failed_height, peak at least `REAL_TRY` of the way from the start line to the target) lowers THAT side's
// target half way toward what they reached, never below `FLOOR` of the physio's target nor within 2° of the
// start line, at most `MAX_EASES` times per side. Leena encourages ("lean a little bit more"); the screen logs
// it as an adaptation for the physio.
//
// v0.128.0 (run A-E8A38423, the owner: "patient struggle to meet the exercise and leena could not make adjustments"):
// the arm over the head eases too. The lean target was eased twice, but the reaching hand, held 0.4-0.7 torso lengths
// over the head against the 0.55 line, kept dipping under it: "Reach your left arm up and over your head" ten times,
// holds broken and missed for form. A missed attempt during which the hand was under the line for `ARM_LOW_MS` at the
// top lowers the line (`easedOver`) to a little under where the hand usually was (`ARM_MARGIN`), by at least
// `ARM_STEP`, never under `ARM_FLOOR`, so once in practice (the run before's hand-by-the-ear reaches sat about 0.5 too:
// the first ones are still missed and coached; easing is said out loud and logged for the physio, never silent). Not
// when the clinic allows no easing (easeFloorPct 100). Leena says so (`armEaseLine`).
// ============================================================

import { formOf } from "@/lib/interpreter/formSettings";
import { OVER_HEAD, overHeadOf } from "@/lib/exercises/bendArm";
import type { MovementFeatures } from "@/lib/types/movement";
import type { ExercisePrescription } from "@/lib/types/exercise";
import type { RuntimeRepState } from "@/lib/engine/runtimeTypes";
import { ruleFor, sideOf } from "@/lib/exercises/rulebook";

export type BendSide = "left" | "right";

export const ALTERNATING_SLUG = "standing_side_bend_alternating";
export const FLOOR = 0.75;       // never below 75% of the physio's target
export const EASE_SHARE = 0.5;   // half way from the target toward the peak reached
export const MAX_EASES = 2;      // per side, per exercise
export const REAL_TRY = 0.5;     // the peak got at least half way from the start line to the target
export const MIN_STEP = 0.5;     // smaller changes aren't worth it
export const ARM_FLOOR = 0.4;    // the hand still over the head (torso lengths above the nose)
export const ARM_MARGIN = 0.1;   // under the hand's usual height at the top
export const ARM_STEP = 0.1;     // each ease lowers the line at least this much
export const ARM_LOW_MS = 500;   // under the line this long at the top for the miss to be about the arm
export const MISSES_TO_SWITCH = 2;
// v0.169.0 (Test 005, the owner: "if the user was struggling and not able to hit 100%, similar to real time adjustment
// we have for other exercises, I did not see that behaviour"): the last left bend held 13-14.4° against 15° for about
// 20 s, then missed; the ease after a miss moved the target half way (to 14.8), under MIN_STEP, so nothing changed. Now a
// lean that stalls (no new best by LIVE_RISE for LIVE_STALL_MS), well on the way (REAL_TRY) and still held (within
// LIVE_SAG of its best) lowers that side's target to just under it (LIVE_MARGIN) there and then, so the hold starts;
// never below the floor, within MAX_EASES per side (shared with the eases after a miss).
export const LIVE_STALL_MS = 2500;
export const LIVE_RISE = 1;
export const LIVE_SAG = 1;
export const LIVE_MARGIN = 0.5; // v0.162.1: misses in a row on one side before an alternating exercise moves on

export const isSideBend = (slug: string | null | undefined) => !!slug && slug.startsWith("standing_side_bend");
/** Any alternating exercise (a movement's `slugs.alternating`: the side bend, the arm raise). The side switching below
 *  runs for all of them; the easing is the side bend's own. */
export const isAlternating = (slug: string | null | undefined) => !!slug && sideOf(slug) === "alternating";
/** The side an alternating exercise starts on. */
export const firstSide = (slug: string): BendSide => ruleFor(slug)?.alternate?.first ?? "left";
export const metricFor = (s: BendSide) => (s === "left" ? "sideBendLeftDeg" : "sideBendRightDeg");
export const otherSide = (s: BendSide): BendSide => (s === "left" ? "right" : "left");

export type SideBendEvent =
  | { kind: "ease"; side: BendSide; from: number; to: number; peak: number; base: number; n: number; live?: boolean }
  | { kind: "switch"; to: BendSide; target: number; afterMisses?: number }
  /** v0.162.1: a miss on an alternating exercise, tried again on the same side. */
  | { kind: "retry"; side: BendSide; misses: number }
  | { kind: "armEase"; from: number; to: number; usual: number; n: number };

const r1 = (v: number) => Math.round(v * 10) / 10;

/** Where an attempt that stopped short at `peak` puts the target, or null to leave it. */
export function easedTarget(target: number, base: number, start: number, peak: number, floorShare = FLOOR): number | null {
  if (!(peak < target) || floorShare >= 1) return null; // v0.78.0: the clinic may not allow lowering at all
  if (peak < start + REAL_TRY * (target - start)) return null; // a half-hearted lean: encourage, don't ease
  const floor = Math.max(floorShare * base, start + 2);
  const to = r1(Math.max(floor, target - EASE_SHARE * (target - peak)));
  return target - to >= MIN_STEP ? to : null;
}

/** v0.128.0: where a missed attempt with the hand usually at `usual` puts the over-the-head line, or null to leave it. */
export function easedOver(line: number, usual: number, floor = ARM_FLOOR): number | null {
  const to = Math.round(Math.max(floor, Math.min(line - ARM_STEP, usual - ARM_MARGIN)) * 100) / 100;
  return line - to >= ARM_STEP / 2 ? to : null;
}

/** Point a side bend or alternating prescription at one side (in place): the side, that side's metric (the movement's
 *  `metric`), its target and its description (the movement's `alternate.describe`). */
export function pointTo(p: ExercisePrescription, side: BendSide, target: number) {
  const rule = ruleFor(p.id);
  p.side = side;
  p.target = { ...p.target, metric: rule?.metric[side] ?? metricFor(side) };
  p.targetThreshold = target;
  p.description = rule?.alternate?.describe(side)
    ?? `Reach your ${otherSide(side)} arm up and lean over to your ${side}, hold, then come back up slowly.`;
}

export class SideBendFlow {
  readonly slug: string;
  private base: Record<BendSide, number>;
  private target: Record<BendSide, number>;
  private eases: Record<BendSide, number> = { left: 0, right: 0 };
  private peak: number | null = null;
  private switchDue = false;
  private switchAfterMisses = 0;
  private missesHere = 0;
  private armEases = 0;
  private arm: number[] = [];
  private armLowMs = 0;
  private lastT: number | null = null;
  private anchor: { v: number; at: number; best: number } | null = null;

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
  update(rep: RuntimeRepState, p: ExercisePrescription, metric: number | null,
    f?: Pick<MovementFeatures, "leftWristOverHead" | "rightWristOverHead"> | null, now?: number): SideBendEvent[] {
    const bend = isSideBend(p.id);
    if (!bend && !isAlternating(p.id)) return [];
    const out: SideBendEvent[] = [];
    const side = (p.side === "right" ? "right" : "left") as BendSide;
    // v0.128.0: the reaching hand at the top of this attempt (only when the exercise checks it is over the head).
    const form = formOf(p);
    const dt = now === undefined || this.lastT === null ? 0 : Math.max(0, Math.min(200, now - this.lastT));
    if (now !== undefined) this.lastT = now;
    if (bend && form.bendArmOver && f && (rep.phase === "top" || rep.phase === "holding")) {
      const v = overHeadOf(f, side);
      if (v !== null) {
        this.arm.push(v);
        if (v < (form.bendOverMin ?? form.bendOverLine ?? OVER_HEAD)) this.armLowMs += dt;
      }
    }
    if (bend && rep.justFailedRep && form.bendArmOver && form.easeFloorPct < 100 && this.armLowMs >= ARM_LOW_MS && this.arm.length >= 3 && this.armEases < MAX_EASES) {
      const sorted = [...this.arm].sort((a, b) => a - b);
      const usual = sorted[Math.floor(sorted.length / 2)];
      const from = form.bendOverMin ?? form.bendOverLine ?? OVER_HEAD;
      const to = easedOver(from, usual, form.bendOverFloor ?? ARM_FLOOR);
      if (to !== null) {
        this.armEases += 1;
        p.form = { ...form, bendOverMin: to };
        out.push({ kind: "armEase", from, to, usual: Math.round(usual * 100) / 100, n: this.armEases });
      }
    }
    if (rep.phase === "lifting" || rep.phase === "top" || rep.phase === "holding") {
      if (metric !== null && Number.isFinite(metric)) this.peak = this.peak === null ? metric : Math.max(this.peak, metric);
    }
    // v0.169.0: live, while the lean is held short of the target (LIVE_STALL_MS above).
    if (bend && rep.phase === "lifting" && metric !== null && Number.isFinite(metric) && now !== undefined) {
      const a = this.anchor ?? (this.anchor = { v: metric, at: now, best: metric });
      a.best = Math.max(a.best, metric);
      if (metric >= a.v + LIVE_RISE) { a.v = metric; a.at = now; }
      const from = p.targetThreshold, start = p.startThreshold;
      const floorShare = formOf(p).easeFloorPct / 100;
      if (floorShare < 1 && this.eases[side] < MAX_EASES && now - a.at >= LIVE_STALL_MS && a.best < from
          && a.best >= start + REAL_TRY * (from - start) && metric >= a.best - LIVE_SAG) {
        const floor = Math.max(floorShare * this.base[side], start + 2);
        const to = r1(Math.max(floor, Math.min(a.best - LIVE_MARGIN, metric)));
        if (from - to >= MIN_STEP / 2 && to <= metric) {
          this.eases[side] += 1;
          this.target[side] = to;
          p.targetThreshold = to;
          out.push({ kind: "ease", side, from, to, peak: r1(a.best), base: this.base[side], n: this.eases[side], live: true });
        }
        this.anchor = null;
      }
    } else if (rep.phase !== "lifting") this.anchor = null;
    // The other movements' near misses are the struggle watch's (lib/coaching/struggle.ts).
    if (bend && rep.justFailedRep && rep.lastRepEvaluation.reason === "failed_height" && this.peak !== null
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
      this.peak = null; this.arm = []; this.armLowMs = 0;
      if (isAlternating(p.id) && rep.phase !== "complete") {
        if (rep.justCompletedRep) { this.switchDue = true; this.switchAfterMisses = 0; this.missesHere = 0; }
        else if (++this.missesHere >= MISSES_TO_SWITCH) { this.switchDue = true; this.switchAfterMisses = this.missesHere; this.missesHere = 0; }
        else out.push({ kind: "retry", side, misses: this.missesHere });
      }
    }
    if (this.switchDue && rep.phase === "ready" && !rep.justCompletedRep) {
      this.switchDue = false;
      const to = otherSide(side);
      pointTo(p, to, this.target[to]);
      out.push(this.switchAfterMisses ? { kind: "switch", to, target: this.target[to], afterMisses: this.switchAfterMisses } : { kind: "switch", to, target: this.target[to] });
      this.switchAfterMisses = 0;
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

/** v0.169.0: what Leena says when she eases a side during the lean (the hold starts with it). */
export function liveEaseLine(n: number): string {
  return n === 1 ? "That's your stretch today, and that's fine. Hold it right there." : "That's plenty. Hold it there.";
}

/** v0.128.0: what Leena says when she eases the arm over the head. */
export function armEaseLine(n: number): string {
  return n === 1
    ? "That's a good reach. Keep your hand up over your head, as high as is comfortable; it doesn't need to go any further."
    : "That's fine. Keep that hand over your head while you lean, and hold it there.";
}

/** v0.162.1: moving on after misses on one side: said before the switch line. */
export const MOVE_ON_LINE = "Let's leave that side for now.";

/** v0.162.1: the switch after misses on one side: moving on, then the other side. */
export const moveOnLine = (to: BendSide, slug: string = ALTERNATING_SLUG) => `${MOVE_ON_LINE} ${switchLine(to, slug)}`;

/** What Leena says as the alternating exercise switches side (the movement's `alternate.switchLine`). */
export const switchLine = (to: BendSide, slug: string = ALTERNATING_SLUG) =>
  ruleFor(slug)?.alternate?.switchLine(to) ?? `Now lean to your ${to}.`;

/** The lines to make ahead. */
export const SIDE_BEND_LINES = [
  easeLine("left", 1), easeLine("left", 2), easeLine("right", 1), easeLine("right", 2), switchLine("left"), switchLine("right"),
  switchLine("left", "shoulder_flexion_alternating"), switchLine("right", "shoulder_flexion_alternating"),
  armEaseLine(1), armEaseLine(2), liveEaseLine(1), liveEaseLine(2),
  ...(["left", "right"] as const).flatMap((s) => [moveOnLine(s), moveOnLine(s, "shoulder_flexion_alternating")]),
];
