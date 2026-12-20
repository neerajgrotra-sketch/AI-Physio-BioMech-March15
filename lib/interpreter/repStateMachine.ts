import { ruleForMetric } from "@/lib/exercises/rulebook";
import type { MovementPhase, ExercisePrescription } from "@/lib/types/exercise";
import { formOf } from "@/lib/interpreter/formSettings";
import type { RepEvaluation, RuntimeRepState } from "@/lib/engine/runtimeTypes";

function buildRepEvaluation(
  outcome: RepEvaluation["outcome"],
  reason: RepEvaluation["reason"]
): RepEvaluation {
  return { outcome, reason };
}

export function createInitialRepState(): RuntimeRepState {
  return {
    phase: "ready",
    repCount: 0,

    justCompletedRep: false,
    justFailedRep: false,
    justCompletedHold: false,

    enteredTopAtMs: null,
    enteredLoweringAtMs: null,
    holdSatisfied: false,
    hasDescendedFromPeak: false,
    everReachedTarget: false,

    everViolatedIsolation: false,
    everHadBilateralParticipationGap: false,

    lastRepEvaluation: buildRepEvaluation("none", null)
  };
}

// A rep is judged and counted the moment its hold is done (or the target is
// reached, with no hold): reach the target, hold, rep counted, then lower.
// It used to be counted only once the arm was back at rest below the finish
// threshold, so a patient who came back to a hand-on-desk rest never got
// the rep, and a second raise before reaching rest re-entered a hold that
// could never complete.
//
// While lowering, the next rep starts when the arm is back at rest (below
// finish), or when it has come at least REARM_SHARE of the way down and
// starts rising again by REARM_RISE_DEG (a patient who doesn't rest fully).
export const REARM_SHARE = 0.5;
export const LAST_REP_WAIT_MS = 3000;
export const REARM_RISE_DEG = 12;
// v0.44.2 (run A-12D1914B): the arm must STAY down that long before the next rep can start (back at
// rest, or half way down and rising again). A 0.2 s tracking glitch with the arm still up (the elbow
// lost, the reading 78° between 130s) re-armed the counter and made a phantom rep that then failed.
export const REARM_LOW_MS = 300;

/** The miss for a form fault: a bent elbow, the body not upright (v0.135.0, lib/interpreter/upright.ts), else the way
 *  the limb went. */
function missOfForm(k: string | null | undefined): "failed_straight_arm" | "failed_balance" | "failed_form" {
  return k === "elbow" ? "failed_straight_arm" : k === "upright" ? "failed_balance" : "failed_form";
}

function judgeRep(
  prescription: ExercisePrescription,
  balanceOk: boolean,
  isolationOk: boolean,
  everViolatedIsolation: boolean,
  everHadBilateralParticipationGap: boolean
): RepEvaluation {
  if (prescription.side === "both" && everHadBilateralParticipationGap) {
    return buildRepEvaluation("failed", "failed_bilateral_participation");
  }
  if (!balanceOk) return buildRepEvaluation("failed", "failed_balance");
  if (!isolationOk || everViolatedIsolation) return buildRepEvaluation("failed", "failed_isolation");
  return buildRepEvaluation("success", null);
}

// How long the metric may sit below the hold floor before the hold ends.
export const HOLD_DIP_GRACE_MS = 300;
/** v0.125.1 (run A-C6F01AAD, Right Leg Straighten: holds of 2.7-2.9 s in a 3 s hold, lowered as the count ended, all
 *  failed_hold): a hold lowered at most this short of its time, with the form right, counts. */
export const HOLD_END_GRACE_MS = 500;
// A form slip mid-hold (arm drifting out to the side, elbow softening) must
// last this long before the hold pauses; and a pause keeps the time already
// held instead of starting again (the owner's run A-57EDFCAD: the sideways
// reading wavered around the limit and one hold restarted six times). Set
// from the Coach Lab (setHoldSlipMs).
// v0.77.0: the exercise's own (`prescription.form.holdSlipMs`, lib/interpreter/formSettings.ts).
export { HOLD_SLIP_GRACE_MS } from "@/lib/interpreter/formSettings";

/**
 * While the patient is away or being repositioned (useInferenceLoop
 * setFrozen): back to ready, the rep in progress dropped, not failed. Shared
 * by the live loop and the replay (lib/testing/replay.ts).
 */
export function dropRepInProgress(cur: RuntimeRepState): RuntimeRepState {
  return {
    ...cur,
    phase: "ready",
    enteredTopAtMs: null, enteredLoweringAtMs: null, holdSatisfied: false, hasDescendedFromPeak: false,
    everReachedTarget: false, everViolatedIsolation: false, everHadBilateralParticipationGap: false,
    dipStartedAtMs: null, attemptPeak: null, lowSinceMs: null, lowHeld: false, everBadForm: false, formBadSinceMs: null,
    heldBeforeSlipMs: null, badFormKind: null, liftPath: [],
    justCompletedRep: false, justFailedRep: false, justCompletedHold: false,
    lastRepEvaluation: { outcome: "none", reason: null },
  };
}
// A lift that peaks at least this far past the start threshold and comes
// back without reaching the target counts as a failed (too low) rep.
export const SHORT_ATTEMPT_DEG = 15;

export function updateRepState(
  currentState: RuntimeRepState,
  activeMetricValue: number | null,
  prescription: ExercisePrescription,
  nowMs: number,
  balanceOk: boolean,
  isolationOk: boolean,
  bilateralParticipationOk: boolean,
  formIssue: "plane" | "elbow" | "arm" | "upright" | null = null
): RuntimeRepState {
  const formOk = formIssue === null;
  // No reading this frame (the joint was not seen, or tracking dropped out):
  // keep the rep exactly where it is. It used to count as 0°, which dropped
  // a hold into "lowering" and failed the rep on a single lost frame.
  if (activeMetricValue === null) {
    return {
      ...currentState,
      justCompletedRep: false,
      justFailedRep: false,
      justCompletedHold: false,
      lastRepEvaluation: buildRepEvaluation("none", null)
    };
  }
  const value = activeMetricValue;

  let phase: MovementPhase = currentState.phase;
  let repCount = currentState.repCount;

  let justCompletedRep = false;
  let justFailedRep = false;
  let justCompletedHold = false;

  let enteredTopAtMs = currentState.enteredTopAtMs;
  let enteredLoweringAtMs = currentState.enteredLoweringAtMs;
  let holdSatisfied = currentState.holdSatisfied;
  let hasDescendedFromPeak = currentState.hasDescendedFromPeak;
  let everReachedTarget = currentState.everReachedTarget;

  let everViolatedIsolation = currentState.everViolatedIsolation;
  let everHadBilateralParticipationGap = currentState.everHadBilateralParticipationGap;
  let everBadForm = currentState.everBadForm ?? false;
  let formBadSinceMs = currentState.formBadSinceMs ?? null;
  let heldBeforeSlipMs = currentState.heldBeforeSlipMs ?? null;
  let badFormKind = currentState.badFormKind ?? null;

  let lastRepEvaluation: RepEvaluation = buildRepEvaluation("none", null);
  let dipStartedAtMs = currentState.dipStartedAtMs ?? null;
  let attemptPeak = currentState.attemptPeak ?? null;
  let lowSinceMs = currentState.lowSinceMs ?? null;
  let lowHeld = currentState.lowHeld ?? false;

  if (currentState.phase === "complete") {
    return {
      ...currentState,
      justCompletedRep: false,
      justFailedRep: false,
      justCompletedHold: false,
      lastRepEvaluation: buildRepEvaluation("none", null)
    };
  }

  // Only accumulate quality violations during the active upward phases.
  // Lowering is explicitly excluded — natural arm swing during descent is
  // not a clinically meaningful isolation failure and should not fail the rep.
  const activePhase =
    currentState.phase === "lifting" ||
    currentState.phase === "top" ||
    currentState.phase === "holding";

  if (activePhase) {
    if (!isolationOk) {
      everViolatedIsolation = true;
    }

    if (!bilateralParticipationOk) {
      everHadBilateralParticipationGap = true;
    }


  }

  switch (currentState.phase) {
    case "idle":
    case "ready": {
      if (value > prescription.startThreshold) {
        phase = "lifting";
      }

      enteredTopAtMs = null;
      enteredLoweringAtMs = null;
      holdSatisfied = false;
      hasDescendedFromPeak = false;
      everReachedTarget = false;
      everViolatedIsolation = false;
      everBadForm = false;
      everHadBilateralParticipationGap = false;
      break;
    }

    case "lifting": {
      attemptPeak = attemptPeak === null ? value : Math.max(attemptPeak, value);
      if (value >= prescription.targetThreshold) {
        phase = "top";
        enteredTopAtMs = nowMs;
        everReachedTarget = true;

        if (!prescription.hold.required || prescription.hold.durationMs <= 0) {
          holdSatisfied = true;
        }
      } else if (value < prescription.startThreshold) {
        // Came back down without reaching the target. A real attempt (it
        // got SHORT_ATTEMPT_DEG past the start) is a failed rep on height;
        // a twitch over the start line is ignored. These used to vanish,
        // so short attempts never reached the session results.
        // v0.28.0: at most 40% of the way to the target, so a small-range exercise (side bends, 15°) counts a
        // half-hearted lean as a miss too; arms and legs keep the 15°.
        const shortAttempt = Math.min(SHORT_ATTEMPT_DEG, 0.4 * (prescription.targetThreshold - prescription.startThreshold));
        if (attemptPeak !== null && attemptPeak >= prescription.startThreshold + shortAttempt) {
          justFailedRep = true;
          lastRepEvaluation =
            everBadForm
              // reached the height, but never held it the right way
              ? buildRepEvaluation("failed", missOfForm(badFormKind))
              : prescription.side === "both" && everHadBilateralParticipationGap
              ? buildRepEvaluation("failed", "failed_bilateral_participation")
              : everReachedTarget && prescription.hold.required
              ? buildRepEvaluation("failed", "failed_hold")
              : buildRepEvaluation("failed", "failed_height");
        }
        phase = "ready";
        enteredTopAtMs = null;
        holdSatisfied = false;
        hasDescendedFromPeak = false;
        everReachedTarget = false;
        everViolatedIsolation = false;
      everBadForm = false;
        everHadBilateralParticipationGap = false;
      }
      break;
    }

    case "top": {
      const tolerance = prescription.target.tolerance ?? 0;

      if (value < prescription.targetThreshold - tolerance) {
        phase = "lifting";
        enteredTopAtMs = null;
        // It reached the target: if it now goes straight back down, that is a
        // failed rep, not a twitch (v0.18.0: a forward raise in an abduction
        // exercise, held at the top and lowered, vanished without a word).
        attemptPeak = Math.max(attemptPeak ?? value, prescription.targetThreshold);
      } else if (!formOk) {
        // At the height but the wrong way (e.g. out to the side in a forward
        // raise): the hold waits, timed from when the form is right. Going
        // the wrong way on the way UP is only coached; what counts is how
        // the arm is held at the target (the owner's case: raised sideways,
        // then brought in front while up — that is now a good rep).
        // Time held before a mid-hold slip is kept: the hold resumes.
        enteredTopAtMs = nowMs - (heldBeforeSlipMs ?? 0);
        everBadForm = true;
        badFormKind = formIssue;
      } else if (!prescription.hold.required || prescription.hold.durationMs <= 0) {
        // No hold: the rep is done the moment the target is reached.
        lastRepEvaluation = judgeRep(prescription, balanceOk, isolationOk, everViolatedIsolation, everHadBilateralParticipationGap);
        if (lastRepEvaluation.outcome === "success") { repCount += 1; justCompletedRep = true; } else { justFailedRep = true; }
        holdSatisfied = true;
        phase = "lowering";
        enteredLoweringAtMs = nowMs;
        attemptPeak = value;
      } else {
        phase = "holding";
      }
      break;
    }

    case "holding": {
      const tolerance = prescription.target.tolerance ?? 0;

      if (!formOk && value >= prescription.targetThreshold - tolerance) {
        if (formBadSinceMs === null) formBadSinceMs = nowMs;
        if (nowMs - formBadSinceMs >= formOf(prescription).holdSlipMs) {
          phase = "top";           // the hold pauses, and resumes once the form is right again
          heldBeforeSlipMs = enteredTopAtMs !== null ? Math.max(0, formBadSinceMs - enteredTopAtMs) : 0;
          enteredTopAtMs = nowMs - heldBeforeSlipMs;
          everBadForm = true;
          badFormKind = formIssue;
          formBadSinceMs = null;
          break;
        }
      } else {
        formBadSinceMs = null;
      }

      if (value < prescription.targetThreshold - tolerance) {
        // A brief wobble below the hold floor is forgiven; only a dip that
        // lasts HOLD_DIP_GRACE_MS ends the hold.
        if (dipStartedAtMs === null) dipStartedAtMs = nowMs;
        if (nowMs - dipStartedAtMs >= HOLD_DIP_GRACE_MS) {
          // Came down before the hold was done: a failed rep, said now.
          justFailedRep = true;
          // If the hold was paused by the form (out to the side, elbow bent),
          // that is what went wrong, not the time: the patient held, just not
          // the right way (run A-19D3F7EA: 6 "hold it two full seconds" after
          // holds of 2-3 s with the arm reading sideways).
          // v0.121.0 (run A-22AEC991, the fifth: forward raises in Right Arm Out heard "Hold it at the top for the full
          // three seconds" six times): an arm that comes down while its form is still wrong (inside the slip grace) is
          // a miss on form too, in Arm Out: there "plane" is the lift's way up (in front), judged for the whole lift. In
          // a forward raise "plane" is also read at the top, and flickers as the arm comes down, so it is left as it was.
          const wentInFront = formIssue === "plane" && ruleForMetric(prescription.target.metric)?.direction?.must === "out_to_side";
          // v0.125.1: lowered within HOLD_END_GRACE_MS of the hold's end (timed to when the dip began): the hold is done.
          const heldToDip = enteredTopAtMs !== null ? dipStartedAtMs - enteredTopAtMs : 0;
          const nearlyDone = !everBadForm && !wentInFront && heldToDip >= prescription.hold.durationMs - HOLD_END_GRACE_MS;
          if (nearlyDone) {
            justFailedRep = false;
            justCompletedHold = true;
            lastRepEvaluation = judgeRep(prescription, balanceOk, isolationOk, everViolatedIsolation, everHadBilateralParticipationGap);
            if (lastRepEvaluation.outcome === "success") { repCount += 1; justCompletedRep = true; } else { justFailedRep = true; }
          } else lastRepEvaluation = everBadForm || wentInFront
            ? buildRepEvaluation("failed", everBadForm ? missOfForm(badFormKind) : "failed_form")
            : buildRepEvaluation("failed", "failed_hold");
          holdSatisfied = true; // judged; don't judge again while lowering
          phase = "lowering";
          enteredLoweringAtMs = nowMs;
          dipStartedAtMs = null;
          attemptPeak = value;
        }
      } else if (enteredTopAtMs !== null) {
        dipStartedAtMs = null;
        const heldForMs = nowMs - enteredTopAtMs;

        if (!holdSatisfied && heldForMs >= prescription.hold.durationMs) {
          holdSatisfied = true;
          justCompletedHold = true;
          lastRepEvaluation = judgeRep(prescription, balanceOk, isolationOk, everViolatedIsolation, everHadBilateralParticipationGap);
          if (lastRepEvaluation.outcome === "success") { repCount += 1; justCompletedRep = true; } else { justFailedRep = true; }
          phase = "lowering";
          enteredLoweringAtMs = nowMs;
          attemptPeak = value;
        }
      }
      break;
    }

    case "lowering": {
      // The rep was already judged (at hold completion, or when the hold
      // failed). Here we only wait for the arm to come back so the next
      // rep can start. attemptPeak tracks the LOWEST point while lowering.
      const low = attemptPeak === null ? value : Math.min(attemptPeak, value);
      attemptPeak = low;
      const range = prescription.targetThreshold - prescription.finishThreshold;
      const halfWayLine = prescription.targetThreshold - REARM_SHARE * range;
      if (value <= halfWayLine) {
        if (lowSinceMs === null) lowSinceMs = nowMs;
        if (nowMs - lowSinceMs >= REARM_LOW_MS) lowHeld = true;
      } else {
        lowSinceMs = null;
      }
      const cameDownEnough = lowHeld && low <= halfWayLine;
      const backAtRest = lowHeld && value <= prescription.finishThreshold;
      const risingAgain = cameDownEnough && value >= low + REARM_RISE_DEG;

      // v0.18.0: after the last rep there is no next rep to wait for. Run
      // A-556BBB87 sat 15 s after rep 6: a hand resting on the lap read 52°,
      // above the 33° "back at rest" line. Half way down (or LAST_REP_WAIT_MS
      // after the count) ends the exercise.
      const lastRepDone = repCount >= prescription.repTarget &&
        (cameDownEnough || (enteredLoweringAtMs !== null && nowMs - enteredLoweringAtMs >= LAST_REP_WAIT_MS));
      if (backAtRest || risingAgain || lastRepDone) {
        if (repCount >= prescription.repTarget) {
          phase = "complete";
        } else {
          phase = risingAgain && !backAtRest ? "lifting" : "ready";
        }
        attemptPeak = phase === "lifting" ? value : null;
        enteredTopAtMs = null;
        enteredLoweringAtMs = null;
        holdSatisfied = false;
        hasDescendedFromPeak = false;
        everReachedTarget = false;
        everViolatedIsolation = false;
      everBadForm = false;
        everHadBilateralParticipationGap = false;
      }
      break;
    }

    case "bottom": {
      break;
    }
  }

  return {
    phase,
    repCount,

    justCompletedRep,
    justFailedRep,
    justCompletedHold,

    enteredTopAtMs,
    enteredLoweringAtMs,
    holdSatisfied,
    hasDescendedFromPeak,
    everReachedTarget,

    everViolatedIsolation,
    everHadBilateralParticipationGap,

    everBadForm,
    formBadSinceMs: phase === "holding" ? formBadSinceMs : null,
    heldBeforeSlipMs: phase === "holding" || phase === "top" ? heldBeforeSlipMs : null,
    badFormKind: everBadForm ? badFormKind : null,
    dipStartedAtMs: phase === "holding" ? dipStartedAtMs : null,
    attemptPeak: phase === "lifting" || phase === "lowering" ? attemptPeak : null,
    lowSinceMs: phase === "lowering" ? lowSinceMs : null,
    lowHeld: phase === "lowering" ? lowHeld : false,

    lastRepEvaluation
  };
}
