// ============================================================
// lib/testing/replay.ts — run pose frames through the engine
// ============================================================
// Mirrors the per-frame steps of lib/session/useInferenceLoop.ts:
//   extract -> 5-frame smoothing -> facing view (flexionView) -> calibration (arm exercises) ->
//   spike filter -> interpretMovement
// If you change the order or the steps there, change them here too.
// ============================================================

import { SeatedGuard, seatedOnly } from "@/lib/interpreter/seatedGuard";
import { SideBendFlow, type SideBendEvent } from "@/lib/exercises/sideBendFlow";
import { StruggleWatch, type StruggleEvent } from "@/lib/coaching/struggle";
import { GradeWatch, type GradeEvent } from "@/lib/coaching/grade";
import { extractMovementFeatures, emptyMovementFeatures } from "@/lib/biomechanics/extractMovementFeatures";
import { smoothMovementFeatures } from "@/lib/biomechanics/smoothMovementFeatures";
import { FlexionViewEstimator } from "@/lib/biomechanics/flexionView";
import { FeatureHistory } from "@/lib/pose/poseFrameHistory";
import { createInitialRepState, dropRepInProgress } from "@/lib/interpreter/repStateMachine";
import { formOf, makeForm } from "@/lib/interpreter/formSettings";
import { applyWorld3DForm, type Arm3D } from "@/lib/biomechanics/world3d";
import { decodeFrames, type Recording, type RecEvent } from "@/lib/testing/recording";
import { interpretMovement, getEffectiveActiveMetricValue } from "@/lib/interpreter/movementInterpreter";
import { RestFirst, restFirstApplies, restNeedsMove, restRecentMs } from "@/lib/session/scanHold";
import { StallWatch, type HoldReason, type StallEvent } from "@/lib/session/stallWatch";
import { StuckExplainer, type Explain } from "@/lib/session/stuckExplain";
import { RestSettle, applySettled } from "@/lib/engine/restSettle";
import { applyThresholds, calibrateThresholds, calibrationKindFor, FeatureSpikeFilter } from "@/lib/engine/calibration";
import type { ExercisePrescription } from "@/lib/types/exercise";
import type { PoseFrame } from "@/lib/types/pose";
import { angleValues } from "@/lib/review/angleSet";
import { bendSideOf, heldMs, LineWatch, VerdictWatch, type Lines, type RepVerdict } from "@/lib/review/coachReadout";

export const CALIBRATION_WINDOW_MS = 3000; // same as useInferenceLoop
/** v0.126.0: trying while held, with gaps shorter than this, is one stretch (lib/testing/wholeSession.ts). */
export const STUCK_GAP_MS = 3000;

export type ReplayEvent = { t: number; kind: "rep" | "fail" | "hold"; reason?: string | null };

/**
 * `positioned(i)` stands in for the positioning coach's lock (the live
 * loop calibrates, and lets the first rep start, only once the patient is
 * placed). Default: always placed.
 */
export function replay(
  prescription: ExercisePrescription,
  frames: PoseFrame[],
  opts: {
    positioned?: (i: number) => boolean;
    // From a recording (lib/testing/recording.ts), as the live loop had them:
    world3d?: (i: number) => { right: Arm3D | null; left: Arm3D | null };
    repHold?: (i: number) => boolean;
    frozen?: (i: number) => boolean;
    /** v0.125.0: not sure who the patient is (the stall watchdog may let it go), and people besides the patient. */
    people?: (i: number) => boolean;
    /** v0.104.0 (docs/LEENA.md M3): each frame's features once the loop's steps have run, for the calibration replay.
     *  Reading only: it changes nothing here. */
    onFrame?: (i: number, f: ReturnType<typeof smoothMovementFeatures>, ctx: {
      now: number; calibrated: boolean; positioned: boolean; metric: number | null; p: ExercisePrescription }) => void;
  } = {}
) {
  const positioned = opts.positioned ?? (() => true);
  const repHold = opts.repHold ?? (() => false);
  const frozenOnly = opts.frozen ?? (() => false);
  const people = opts.people ?? (() => false);
  // v0.125.0, as in the loop: the stall watchdog (lib/session/stallWatch.ts).
  const stall = new StallWatch();
  const stalls: Array<StallEvent & { t: number }> = [];
  // v0.127.0, as in the loop: where Leena explains she can't get going (lib/session/stuckExplain.ts).
  const explainer = new StuckExplainer();
  const explains: Array<Explain & { t: number }> = [];
  let openPeak: number | null = null;
  const frozen = (i: number) => frozenOnly(i) || (people(i) && !stall.released("people"));
  // v0.126.0 (lib/testing/wholeSession.ts): time the patient tried while held, per hold, and the longest such stretch
  // (gaps under STUCK_GAP_MS joined).
  const heldTrying: Partial<Record<HoldReason, number>> = {};
  const stuck = { from: null as number | null, last: -Infinity, longest: 0 };
  let prevT: number | null = null;
  const p: ExercisePrescription = structuredClone(prescription);
  let rep = createInitialRepState();
  const history = new FeatureHistory(5);
  const spikes = new FeatureSpikeFilter();
  const view = new FlexionViewEstimator();
  const seatedGuard = new SeatedGuard(seatedOnly(p.id));
  // v0.58.0: side bends switch side (alternating) and ease a side's target after near misses, as in the loop.
  const bendFlow = new SideBendFlow(p);
  const bends: Array<SideBendEvent & { t: number }> = [];
  // v0.88.0: a lift that stalls short may count at the patient's limit, as in the loop (lib/coaching/struggle.ts).
  const struggle = new StruggleWatch(p);
  const struggles: Array<StruggleEvent & { t: number }> = [];
  // v0.166.0: graded reps and the live target, as in the loop (lib/coaching/grade.ts).
  const grade = new GradeWatch(p);
  const grades: Array<GradeEvent & { t: number }> = [];
  const samples: number[] = [];
  let calibStart: number | null = null;
  let calibrated = false;
  let wasPositioned = false;
  const restFirst = new RestFirst();
  const restSettle = new RestSettle();
  const settles: Array<{ t: number; rest: number; finish: number; start: number }> = [];
  const events: ReplayEvent[] = [];
  let completeAt: number | null = null;
  const metric: Array<number | null> = [];
  // v0.43.0: each side's own reading (the review screen draws it at each joint; bilateral metrics are the lower one).
  const sides: Array<{ right: number | null; left: number | null }> = [];
  // v0.74.0: every reading shown for checking against an instrument (lib/review/angleSet.ts), and the elbow's source.
  const readings: Array<Array<number | null>> = [];
  const elbow3d: Array<{ right: boolean; left: boolean }> = [];
  // v0.75.0: what the coach worked to at each frame (lib/review/coachReadout.ts): the lines, the stage and the hold,
  // each verdict with its peak, and each move of the lines.
  const coach: Array<{ lines: Lines; phase: string; held: number | null; reps: number; bend: "left" | "right" | null }> = [];
  const verdictWatch = new VerdictWatch();
  const lineWatch = new LineWatch();
  const verdicts: RepVerdict[] = [];
  const base = p.target.metric.replace(/^(right|left|bilateral)/, "");
  const sideOf = (f: object, s: "right" | "left") => {
    const key = base === "KneeExtensionDeg" ? `kneeAngle${s === "right" ? "Right" : "Left"}` : s + base;
    const v = (f as Record<string, unknown>)[key];
    return typeof v === "number" && Number.isFinite(v) ? v : null;
  };

  for (const [i, frame] of frames.entries()) {
    const now = frame.timestamp;
    if (frame.personDetected) history.push(extractMovementFeatures(frame));
    else history.clear();
    const f = frame.personDetected ? smoothMovementFeatures(history.getAll()) : emptyMovementFeatures();
    if (frame.personDetected) {
      view.apply(f);
      if (opts.world3d) applyWorld3DForm(f, opts.world3d(i), view.currentView(), formOf(prescription));
    }

    // v0.63.1, as in the loop: placed (again) -> the arm lengths are learned again.
    if (positioned(i) && !wasPositioned) view.resetArms();
    wasPositioned = positioned(i);
    if (frame.personDetected && positioned(i) && !calibrated) {
      if (calibrationKindFor(p.target.metric) === "none") calibrated = true;
      else {
        calibStart ??= now;
        const s = getEffectiveActiveMetricValue(f, p);
        if (s !== null) samples.push(s);
        if (now - calibStart >= CALIBRATION_WINDOW_MS) {
          calibrated = true;
          const t = calibrateThresholds(samples, {
            romAcceptableMin: (p as any).romAcceptableMin ?? null,
            romTargetDegrees: (p as any).romTargetDegrees ?? null,
          });
          if (t) applyThresholds(p, t);
        }
      }
    }

    spikes.apply(f, p.target.metric);

    const out = interpretMovement(rep, f, p, {
      timestampMs: now, personDetected: frame.personDetected, balanceOk: true, activeMetricValue: null,
    });
    // Position gate, as in the loop: before the first rep, nothing moves
    // until the patient is placed.
    // (And, as in the loop since v0.44.2, until the resting baseline is taken.)
    const gateClosed = rep.phase === "ready" && rep.repCount === 0 && (!positioned(i) || repHold(i) || !calibrated);
    // v0.53.2: a knee exercise done standing doesn't count (lib/interpreter/seatedGuard.ts), as in the loop.
    const standing = seatedGuard.update(now, f.thighDrop ?? null);
    // v0.63.3, as in the loop: a knee exercise starts only from rest (lib/session/scanHold.ts).
    const restRule = restFirst.update(now, !positioned(i) || repHold(i) || !calibrated || frozen(i) || standing,
      out.activeMetricValue, p.startThreshold, restFirstApplies(p.target.metric), restRecentMs(p.target.metric)) && rep.phase === "ready";
    const firstRep = rep.phase === "ready" && rep.repCount === 0;
    const holds: HoldReason[] = [];
    if (firstRep && !positioned(i)) holds.push("placement");
    if (firstRep && repHold(i)) holds.push("repHold");
    if (firstRep && !calibrated) holds.push("calibration");
    if (frozenOnly(i)) holds.push("away");
    if (standing) holds.push("standing");
    if (people(i)) holds.push("people");
    if (restRule) holds.push("restFirst");
    // v0.167.1: a limb that isn't moving isn't trying while rest-first holds (an arm resting bent on the lap).
    const trying = out.repState.phase !== "ready" && out.repState.phase !== "complete" && !(restRule && restNeedsMove(p.target.metric) && !restFirst.moving());
    for (const e of stall.update(now, holds, trying, 0)) stalls.push({ ...e, t: now });
    const holding = holds.filter((h) => !stall.released(h));
    const dtT = prevT === null ? 0 : Math.min(500, Math.max(0, now - prevT));
    prevT = now;
    if (trying && holding.length) {
      for (const h of holding) heldTrying[h] = (heldTrying[h] ?? 0) + dtT;
      if (stuck.from === null || now - stuck.last > STUCK_GAP_MS) stuck.from = now;
      stuck.last = now;
      stuck.longest = Math.max(stuck.longest, now - stuck.from);
    }
    const restBlock = restRule && !stall.released("restFirst");
    rep = (frozen(i) || standing) && rep.phase !== "complete" ? dropRepInProgress(rep)
      : gateClosed || restBlock ? { ...rep, justCompletedRep: false, justFailedRep: false, justCompletedHold: false, abdPath: out.repState.abdPath } : out.repState;
    {
      const g = grade.update(rep, p, out.activeMetricValue, now);
      rep = g.rep;
      for (const e of g.events) grades.push({ ...e, t: now });
    }
    // v0.71.0, as in the loop: the resting place follows the patient after each rep (lib/engine/restSettle.ts).
    if (calibrationKindFor(p.target.metric) === "arm" && calibrated) {
      const st = restSettle.update(now, rep.phase, out.activeMetricValue, p);
      if (st) { applySettled(p, st); settles.push({ t: now, rest: st.rest, finish: st.finish, start: st.start }); }
    }
    for (const e of bendFlow.update(rep, p, out.activeMetricValue, f, now)) bends.push({ ...e, t: now });
    for (const e of struggle.update(rep, p, out.activeMetricValue, now)) struggles.push({ ...e, t: now });
    metric.push(out.activeMetricValue);
    opts.onFrame?.(i, f, { now, calibrated, positioned: positioned(i), metric: out.activeMetricValue, p });
    sides.push({ right: sideOf(f, "right"), left: sideOf(f, "left") });
    const w3 = opts.world3d && frame.personDetected ? opts.world3d(i) : null;
    readings.push(frame.personDetected ? angleValues(p.id, f as unknown as Record<string, unknown>, w3) : angleValues(p.id, null));
    elbow3d.push({ right: w3?.right?.elbowDeg != null, left: w3?.left?.elbowDeg != null });
    const lines = { start: p.startThreshold, target: p.targetThreshold, finish: p.finishThreshold };
    lineWatch.update(now, lines);
    coach.push({ lines, phase: rep.phase, held: heldMs(rep, now), reps: rep.repCount, bend: bendSideOf(p.target.metric) });
    const verdict = verdictWatch.update(now, rep.phase, out.activeMetricValue, rep);
    if (verdict) verdicts.push(verdict);
    if (rep.justCompletedRep) events.push({ t: now, kind: "rep" });
    if (rep.justFailedRep) events.push({ t: now, kind: "fail", reason: rep.lastRepEvaluation.reason });
    if (rep.justCompletedHold) events.push({ t: now, kind: "hold" });
    {
      const v = out.activeMetricValue;
      if (!holding.length && v !== null && Number.isFinite(v)) openPeak = Math.max(openPeak ?? -Infinity, v);
      const ex = explainer.update(now, { tried: stall.triedTotals(), holds: holding,
        judged: rep.justCompletedRep || rep.justFailedRep || !!rep.justCompletedHold, peak: openPeak, start: p.startThreshold, target: p.targetThreshold });
      if (ex) explains.push({ ...ex, t: now });
    }
    if (rep.phase === "complete" && completeAt === null) completeAt = now;
  }

  return { repCount: rep.repCount, phase: rep.phase, completeAt, events, stalls, explains, stallTotals: stall.totals(), heldTrying, longestStuckMs: stuck.longest, bends, struggles, grades, settles, metric, sides, readings, elbow3d, coach, verdicts, lineNotes: lineWatch.all(), prescription: p, view: view.currentView() };
}

/** A timeline of [durationMs, value-or-function-of-progress] segments, sampled at `fps`. */
export function timeline(
  segments: Array<[number, (u: number) => number]>,
  fps = 30
): Array<{ t: number; v: number }> {
  const out: Array<{ t: number; v: number }> = [];
  let t0 = 0;
  for (const [ms, fn] of segments) {
    const n = Math.max(1, Math.round((ms / 1000) * fps));
    for (let i = 0; i < n; i++) out.push({ t: t0 + (i * 1000) / fps, v: fn(i / n) });
    t0 += (n * 1000) / fps;
  }
  return out;
}

export const hold = (v: number) => () => v;
export const ramp = (a: number, b: number) => (u: number) => a + (b - a) * u;

/**
 * A recorded exercise, replayed through the same steps with the gates and the
 * 3D readings the live loop had, and the clinic's form settings it ran with.
 */
export function replayRecording(rec: Recording, opts: {
  // Try other form references than the ones recorded (to test a change against real runs).
  forwardRef?: { right: number | null; left: number | null };
  straightRef?: { right: number | null; left: number | null };
  onFrame?: Parameters<typeof replay>[2] extends infer O ? O extends { onFrame?: infer F } ? F : never : never;
} = {}) {
  const d = decodeFrames(rec);
  // v0.77.0: the exercise carries the settings it ran with (no module settings to set and put back).
  const prescription = { ...rec.prescription, form: makeForm({
    ...rec.settings,
    forwardRef: opts.forwardRef ?? rec.settings.forwardRef,
    straightRef: opts.straightRef ?? rec.settings.straightRef,
  }) };
  const out = replay(prescription, d.map((x) => x.frame), {
    positioned: (i) => d[i].positioned,
    repHold: (i) => d[i].repHold,
    frozen: (i) => d[i].frozen,
    people: (i) => d[i].people,
    world3d: (i) => d[i].world3d,
    onFrame: opts.onFrame,
  });
  const events: RecEvent[] = out.events
    .filter((e) => e.kind !== "hold")
    .map((e) => ({ t: e.t, kind: e.kind as "rep" | "fail", ...(e.kind === "fail" ? { reason: e.reason ?? null } : {}) }));
  return { ...out, events };
}
