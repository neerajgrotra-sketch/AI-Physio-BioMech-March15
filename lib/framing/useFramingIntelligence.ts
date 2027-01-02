// ============================================================
// lib/framing/useFramingIntelligence.ts
// ============================================================
// M19 changes:
// - Exposes prerequisiteResult from evaluatePrerequisites()
//   so SessionRunner and useInferenceLoop can gate on it
// - Fixes hardcoded estimatedCoverage: "upper_body" bug in
//   buildConfidenceReport — now derived from the live frame
// - Pre-exercise voice guidance and AI evaluator unchanged
// ============================================================

import { useRef, useState, useCallback } from "react";
import { voice } from "@/lib/voice/voice";
import { SessionFlow } from "@/lib/conductor/flow";
import { placeFrame } from "@/lib/conductor/placement";
import { Conductor } from "@/lib/conductor/conductor";
import { EMPTY_SAMPLE } from "@/lib/conductor/state";
import { SETUP, SetupGoal, type SetupView } from "@/lib/conductor/goals/setup";

import { FramingMonitor } from "@/lib/framing/framingMonitor";
import {
  positionSetupFor, planSetup, PositionTracker, silhouetteFor, setupInstruction, HANDS_CUT_LINE, setupFamily, CALIBRATION, bodyParts,
  type PositionSetup,
  type PositionIssue, type PositionState, type Silhouette,
} from "@/lib/positioning/positionCoach";

/** v0.45.1: the stand question is heard once the voice has been quiet this long after it started (not before MIN_MS). */

// setupFamily / FACING_ISSUES live in positionCoach.ts; the per-frame placement step in lib/conductor/placement.ts.

/** v0.32.0: the outline to draw: a set-up that allows either posture is drawn in the posture seen or chosen. */
function outlineSetup(setup: PositionSetup, posture: Posture | null): PositionSetup {
  return setup.posture === "either" && posture ? { ...setup, posture } : setup;
}

// What the on-screen position guide draws (components/session/PositionGuideOverlay.tsx).
export type PositionGuide = {
  state: PositionState;
  issue: PositionIssue | null;
  progress: number;        // 0..1 toward locking in
  /** v0.32.0: null while Leena is still looking at the patient (no outline until she knows how they sit or stand). */
  silhouette: Silhouette | null;
  /** v0.32.0: Leena is still looking (the camera shows a scan, not an outline). */
  looking?: boolean;
  /** v0.34.0: Leena sits with a patient who is (or chose to stay) seated; she stands while asking them to stand. */
  coachSeated?: boolean;
  /** v0.19.2: which way a side-on outline faces on the (mirrored) preview. Right side toward the camera
   *  shows the patient facing screen-left; the outline always faced right (run A-0FAC12A3). */
  faces?: "left" | "right";
  setupLine: string;
  /** v0.22.0: the "I'll sit" button the patient touches with a hand (display coords), and its ring. */
  sitButton?: TapButton & { progress: number };
  /** v0.150.0: the body-part checklist (head, hands, hips, knees, feet), green once seen. */
  parts?: Array<{ label: string; seen: boolean }>;
  /** v0.35.0: the stand question is answered by raising a hand (lib/session/handRaise.ts): how far its ring has filled. */
  raise?: { progress: number; label: string };
  videoWidth: number;
  videoHeight: number;
};
import type { PrerequisiteResult } from "@/lib/framing/framingMonitor";
import { PostureWatch, StandInvite, legsOf, type StandMode, type Posture } from "@/lib/session/standInvite";
import { tooCloseIn } from "@/lib/session/firstLook";
import { gaugeOf } from "@/lib/setup/fitCoach";
import { type TapButton } from "@/lib/session/handTap";
import { FramingEvaluator } from "@/lib/framing/framingEvaluator";
import type { PatientProfile } from "@/lib/patient/patientTypes";
import type { FramingPanelState } from "@/lib/framing/framingTypes";
import type { PoseFrame } from "@/lib/types/pose";
import type { MovementFeatures } from "@/lib/types/movement";
import type { ExercisePrescription } from "@/lib/types/exercise";

// ============================================================
// CONSTANTS
// ============================================================

const INITIAL_CHECK_DELAY_MS      = 2000;
const PRE_EXERCISE_RETRY_DELAY_MS = 8000;

// ============================================================
// DEBUG LOGGER
// ============================================================

function framingLog(msg: string, detail?: string) {
  const time = new Date().toLocaleTimeString("en-CA", {
    hour: "2-digit", minute: "2-digit", second: "2-digit",
    fractionalSecondDigits: 2
  });
  console.log(`[FRAMING ${time}] ${msg}${detail ? " | " + detail : ""}`);
}

// ============================================================
// PANEL STATE BUILDER
// ============================================================

function buildPanelState(
  message: string,
  severity: "ok" | "warning" | "critical",
  evaluating: boolean
): FramingPanelState {
  return {
    tone: severity === "ok" ? "good" : "warning",
    message,
    evaluating,
    exercisePaused: false,
    severity
  };
}

// ============================================================
// COVERAGE ESTIMATOR
// ============================================================
// Derives estimatedCoverage from the live frame the same way
// FramingMonitor does. Replaces the previous hardcoded
// "upper_body" that was being sent to the AI evaluator.

function estimateCoverageFromFrame(
  frame: PoseFrame | null
): "none" | "head_only" | "upper_body" | "torso_and_hips" | "full_body" {
  if (!frame || !(frame as any).personDetected) return "none";

  const lm = (frame as any)?.landmarks ?? {};
  const conf = (name: string): number => {
    const p = lm[name];
    if (!p || typeof p.x !== "number") return 0;
    return typeof p.score === "number" ? p.score : 1;
  };
  const v = (name: string) => conf(name) > 0.2;

  const hasHead      = v("nose");
  const hasShoulders = v("left_shoulder") && v("right_shoulder");
  const hasHips      = v("left_hip") && v("right_hip");
  const hasKnees     = v("left_knee") || v("right_knee");
  const hasAnkles    = v("left_ankle") || v("right_ankle");

  if (hasHead && hasShoulders && hasHips && hasKnees && hasAnkles) return "full_body";
  if (hasHead && hasShoulders && hasHips && hasKnees) return "torso_and_hips";
  if (hasHead && hasShoulders && hasHips) return "torso_and_hips";
  if (hasHead && hasShoulders) return "upper_body";
  if (hasHead) return "head_only";
  return "none";
}

// ============================================================
// HOOK
// ============================================================

type DebugLogger = (level: string, category: string, message: string, detail?: string) => void;

/** v0.148.0: does Leena's figure sit? What is seen, then a posture the exercise requires, then the patient's answer,
 *  then a choice the set-up saw; not known, no (she stands: the patient in the run on 2026-12-22 stood all session
 *  while she sat on an assumed "seated"). Pure; tested by coachSits.test.ts. */
export function coachSits(seen: Posture | null, required: string | null | undefined, answered: Posture | null, setupSaw: Posture | null): boolean {
  if (seen) return seen === "seated";
  if (required === "seated" || required === "standing") return required === "seated";
  return (answered ?? setupSaw) === "seated";
}

export function useFramingIntelligence(patientProfile: PatientProfile, debugLogger?: DebugLogger, flowIn?: SessionFlow,
  conductorIn?: Conductor) {
  // The session's one picture of where it is (lib/conductor/flow.ts): placement, for which set-up, checked for which
  // exercise, the hands out of the picture. The screen passes its own; a stand-alone use gets one of its own.
  const ownFlowRef = useRef<SessionFlow | null>(null);
  const flow = flowIn ?? (ownFlowRef.current ??= new SessionFlow());
  const flowRef = useRef(flow);
  flowRef.current = flow;
  // v0.81.0: the session's conductor (lib/conductor): the first look, the stand question and the first placement are
  // its set-up goal (goals/setup.ts). The screen passes its own; a stand-alone use gets one of its own.
  const ownConductorRef = useRef<Conductor | null>(null);
  const conductor = conductorIn ?? (ownConductorRef.current ??= new Conductor());
  const conductorRef = useRef(conductor);
  conductorRef.current = conductor;
  const setupGoalRef = useRef<SetupGoal | null>(null);
  const monitorRef   = useRef(new FramingMonitor(2000));
  const evaluatorRef = useRef(new FramingEvaluator());

  const debugLoggerRef = useRef<DebugLogger | undefined>(debugLogger);
  debugLoggerRef.current = debugLogger;
  const debugLog = (msg: string, detail?: string) => {
    framingLog(msg, detail);
    if (debugLoggerRef.current) debugLoggerRef.current("info", "FRAMING", msg, detail);
  };

  const [framingPanelState, setFramingPanelState] = useState<FramingPanelState>({
    tone: "warning",
    message: "Camera is off.",
    evaluating: false,
    exercisePaused: false,
    severity: "ok"
  });

  // Exposed to useInferenceLoop — updated every frame in ready phase
  const [prerequisiteResult, setPrerequisiteResult] = useState<PrerequisiteResult>({
    allMet: true,
    failures: []
  });
  const prerequisiteResultRef = useRef<PrerequisiteResult>({ allMet: true, failures: [] });

  // Positioning coach (lib/positioning/positionCoach.ts): one tracker per
  // exercise, so a new exercise (say, the other side) asks again.
  const positionTrackerRef = useRef(new PositionTracker());
  // Which set-up the placement was found for, whether this exercise's set-up has been checked, and whether the hands
  // left the picture: the session flow (flowRef) keeps these, so the rep gate and the screen read the same facts.
  const [positionGuide, setPositionGuide] = useState<PositionGuide | null>(null);
  // v0.22.0: asking to stand for the arm exercises, once a session (lib/session/standInvite.ts),
  // the hand-pressed "I'll sit" button, and how long each exercise was done seated / standing.
  const standRef = useRef<StandInvite | null>(null);
  // v0.93.1: the stand question wants Leena's look at a still picture (it can't tell sitting from standing).
  const postureLookRef = useRef(false);
  // v0.42.3: how the patient sits or stands as the legs show it (never assumed): Leena sits only once she has seen it.
  const legsRef = useRef(new PostureWatch(1200, true));
  // v0.22.1: every exercise's set-up, so the first placement suits the whole protocol (planSetup).
  // The set-ups placement plans for (v0.22.1), by the session plan's station (v0.54.0): "" when there is no plan.
  const planRef = useRef<Map<string, PositionSetup[]>>(new Map());
  const sitTappedRef = useRef<number | null>(null); // when the I'll sit button was clicked (its ring then fills)
  const postureTimeRef = useRef<Record<string, { seated: number; standing: number; last: number | null }>>({});
  const positionGuideKeyRef = useRef<string>("");

  // Live refs — updated every frame so delayed checks read current data
  const liveFrameRef        = useRef<PoseFrame | null>(null);
  const liveFeaturesRef     = useRef<MovementFeatures | null>(null);
  const livePrescriptionRef = useRef<ExercisePrescription | null>(null);

  // Pre-exercise voice state
  const preExerciseActiveRef = useRef(false);
  const voiceAttemptCountRef = useRef(0);
  const voiceTimeoutRef      = useRef<number | null>(null);

  // Confidence accumulator
  const confidenceSamplesRef = useRef<number[]>([]);
  const prereqLastLogMsRef   = useRef<number>(0);

  // ----------------------------------------------------------
  // SPEAK FRAMING CUE
  // ----------------------------------------------------------

  // v0.14.0: through the session's one voice (lib/voice). It waits its turn
  // and is dropped if the patient has started moving by then.
  const speakFramingCue = useCallback((text: string) => {
    voice.say({ source: "position", text, interrupt: true });
  }, []);


  // ----------------------------------------------------------
  // RUN FRAMING CHECK WITH LIVE DATA
  // ----------------------------------------------------------

  const runFramingCheck = useCallback((prescription: ExercisePrescription) => {
    const frame    = liveFrameRef.current;
    const features = liveFeaturesRef.current;
    const nowMs    = Date.now();

    debugLog("runFramingCheck", `preExerciseActive=${preExerciseActiveRef.current} attempts=${voiceAttemptCountRef.current} personDetected=${frame?.personDetected ?? false}`);

    if (!preExerciseActiveRef.current) {
      debugLog("runFramingCheck SKIPPED — pre-exercise window closed (patient already moving)");
      return;
    }

    if (!frame || !frame.personDetected || !features) {
      const msg = "Please step into the camera view.";
      debugLog("runFramingCheck — no person", msg);
      setFramingPanelState(buildPanelState(msg, "warning", false));
      // v0.51.0 (S3 step 3): no voice here: the first look says it ("I can't see you yet…").
      return;
    }

    const status = monitorRef.current.forcePreExerciseCheck(frame, features, prescription, nowMs);
    debugLog("runFramingCheck status", `adequate=${status.adequate} severity=${status.severity} fallback="${status.fallbackInstruction}"`);

    if (status.adequate) {
      debugLog("runFramingCheck — adequate, no voice needed");
      setFramingPanelState(buildPanelState("Good position.", "ok", false));
      return;
    }

    // Use the prereq failure message for voice — more specific than monitor fallback.
    // Do NOT call setFramingPanelState here — evaluateFraming owns the panel and
    // runs every frame with the correct prereq message. Calling it here creates
    // a race condition where the monitor's generic message overwrites the prereq message.
    const prereqNow = prerequisiteResultRef.current;
    const message = (!prereqNow.allMet && prereqNow.failures.length > 0)
      ? prereqNow.failures[0].patientMessage
      : (status.fallbackInstruction ?? "Adjust your position so I can see you clearly.");

    // v0.51.0 (S3 step 3): the placement ladder in the Situation Playbook says it (the problem's message, then its short
    // repeat every 8 s while it lasts); this check no longer speaks, so one situation speaks at a time.
    debugLog("runFramingCheck — placement problem (spoken by the Playbook)", message);
    // No AI evaluator call — evaluateFraming handles framing quality assessment
  }, [patientProfile]);

  // ----------------------------------------------------------
  // RESET
  // ----------------------------------------------------------

  // The set-up this exercise needs, as the positioning coach checks it.
  // Arm exercises with a stand invite: posture is the patient's choice (never enforced). While
  // asking, the upper body is enough; once they stand, the whole body (the testers: a standing
  // patient was checked with the half figure).
  const setupOf = useCallback((prescription: ExercisePrescription) => {
    // v0.54.0: only the set-ups of the exercises done in this position (the session plan's station).
    let setup = planSetup(positionSetupFor(prescription), planRef.current.get(prescription.station ?? "") ?? [], prescription.station);
    if (prescription.station) setup = { ...setup, station: prescription.station };
    const isArm = /ArmElevationDeg|ShoulderAbductionDeg|sideBend(Left|Right)Deg/.test(prescription.target?.metric ?? "");
    const invite = isArm ? standRef.current : null;
    // v0.97.0 (the owner: only what the exercise needs): the posture is followed, never enforced, and standing doesn't
    // add the feet (an arm exercise is measured from the upper body).
    if (invite) setup = { ...setup, posture: "either" as const };
    return { setup, invite };
  }, []);


  const reset = useCallback((message = "Position yourself in view.", keepPlacement = false) => {
    debugLog("reset", message + (keepPlacement ? " (keeping placement if the set-up matches)" : ""));
    // v0.45.1 (run A-F5D18BAB: arm raises, then Right Leg Straighten counted reps facing the camera): whether the
    // placement carries over to the next exercise is the session flow's call (`flow.startExercise`, made by the screen
    // before this reset); a placement it dropped is not kept here either.
    if (keepPlacement && !flowRef.current.placement.locked) keepPlacement = false;
    monitorRef.current.reset();
    evaluatorRef.current.cancel();
    preExerciseActiveRef.current = false;
    voiceAttemptCountRef.current = 0;
    confidenceSamplesRef.current = [];
    livePrescriptionRef.current  = null;
    if (voiceTimeoutRef.current !== null) {
      window.clearTimeout(voiceTimeoutRef.current);
      voiceTimeoutRef.current = null;
    }
    // Between exercises, a patient already placed stays placed; the next
    // frame checks the new exercise's set-up (evaluateFraming) and starts
    // over only if it differs.
    if (keepPlacement && positionTrackerRef.current.isLocked()) return;
    // Not met until the positioning coach has seen the patient in place.
    const initial: PrerequisiteResult = { allMet: false, failures: [] };
    prerequisiteResultRef.current = initial;
    setPrerequisiteResult(initial);
    positionTrackerRef.current.reset();
    flowRef.current.unplace("reset");
    positionGuideKeyRef.current = "";
    setPositionGuide(null);
    setFramingPanelState(buildPanelState(message, "warning", false));
  }, []);

  // ----------------------------------------------------------
  // CANCEL PENDING EVALUATION
  // ----------------------------------------------------------

  const cancelPendingEval = useCallback(() => {
    debugLog("cancelPendingEval — closing pre-exercise voice window");
    evaluatorRef.current.cancel();
    preExerciseActiveRef.current = false;
    if (voiceTimeoutRef.current !== null) {
      window.clearTimeout(voiceTimeoutRef.current);
      voiceTimeoutRef.current = null;
    }
  }, []);

  // ----------------------------------------------------------
  // SAMPLE LANDMARK CONFIDENCE
  // ----------------------------------------------------------

  const sampleLandmarkConfidence = useCallback((
    frame: PoseFrame | null,
    prescription: ExercisePrescription
  ) => {
    if (!frame || !frame.personDetected) return;
    const allLandmarks = [
      ...prescription.framing.landmarks.critical,
      ...prescription.framing.landmarks.supporting,
    ];
    const scores = allLandmarks.map(name => {
      const lm = (frame as any)?.landmarks?.[name];
      return typeof lm?.score === "number" ? lm.score : (lm ? 1 : 0);
    }).filter(s => s > 0);
    if (scores.length === 0) return;
    const avg = scores.reduce((a, b) => a + b, 0) / scores.length;
    confidenceSamplesRef.current.push(avg);
  }, []);

  // ----------------------------------------------------------
  // GET LANDMARK CONFIDENCE PCT
  // ----------------------------------------------------------

  const getLandmarkConfidencePct = useCallback((): number | null => {
    const samples = confidenceSamplesRef.current;
    if (samples.length === 0) return null;
    const avg = samples.reduce((a, b) => a + b, 0) / samples.length;
    return Math.round(avg * 100);
  }, []);

  // ----------------------------------------------------------
  // EVALUATE FRAMING (called every ready-phase frame)
  // Updates live refs AND runs prerequisite check every frame.
  // Prerequisite result is written to both ref and state so
  // useInferenceLoop reads the ref (zero cost, no re-render)
  // while SessionRunner reads the state for UI.
  // ----------------------------------------------------------

  const evaluateFraming = useCallback((
    frame: PoseFrame | null,
    features: MovementFeatures,
    prescription: ExercisePrescription,
    nowMs: number
  ) => {
    liveFrameRef.current    = frame;
    liveFeaturesRef.current = features;

    sampleLandmarkConfidence(frame, prescription);

    // Positioning coach, every frame: the first thing to fix, steadied
    // over time; "met" only once the patient is placed and has held still.
    const { setup: own, invite } = setupOf(prescription);
    // v0.96.0: while the set-up goal runs, the outline (and the placement) is the posture it is working with: the one
    // chosen, else what the session needs, else what she has seen (null: the neutral outline).
    const goalNow = setupGoalRef.current && !setupGoalRef.current.done() ? setupGoalRef.current : null;
    // v0.97.0: the set-up is the exercise's own (what it needs measured); the outline only shows the posture seen.
    const setup = own;
    // The preview is mirrored (front camera): see CameraViewport. One frame of placement, the same step the flow
    // tests play (lib/conductor/placement.ts): the set-up checked once per exercise, the tracker, the flow told.
    // v0.96.1 (run A-635414C9: "Please sit down on your chair" to a seated patient): while the goal runs it alone judges
    // sitting or standing (one reading); the tracker checks only the fit, for the outline's coverage.
    let { tracked } = placeFrame(flowRef.current, positionTrackerRef.current, frame, setup, prescription.id, nowMs);

    const seenNow = !!frame?.personDetected && tracked.issue?.id !== "no_person";
    // v0.53.5 (run A-D6252B9C): standing read from knees at or just past the bottom edge too.
    const legsNow = legsOf(features.posture, frame as unknown as Parameters<typeof legsOf>[1]);
    const postureNow = { legs: legsNow, hipY: features.hipCenterY, torso: features.torsoLength };
    legsRef.current.update(nowMs, seenNow ? postureNow : { legs: "unknown", hipY: null, torso: null });
    const tooClose = seenNow && tooCloseIn(frame as unknown as Parameters<typeof tooCloseIn>[0]);
    // v0.81.0: the first look, the stand question and the first placement are the conductor's set-up goal
    // (lib/conductor/goals/setup.ts): it says the lines and says what holds the rep gate meanwhile.
    let view: SetupView | null = null;
    const goal = setupGoalRef.current;
    if (goal && !goal.done()) {
      const c = conductorRef.current;
      if (!c.has(SETUP)) c.open(goal);
      if (c.current === SETUP) {
        const move = c.tick({
          t: nowMs, voice: { busy: voice.busy() }, arm: { metric: null, sample: EMPTY_SAMPLE }, held: false,
          setup: { frame, seen: seenNow, tooClose, posture: postureNow, tracked, want: invite ? "either" : own.posture,
            gauge: gaugeOf(frame as unknown as Parameters<typeof gaugeOf>[0]), light: lightRef.current },
        });
        for (const ev of move?.events ?? []) {
          if (ev.kind === "setup_log") debugLog(ev.tag, ev.text);
          else if (ev.kind === "setup_restart") positionTrackerRef.current.reset();
          else if (ev.kind === "posture_look") postureLookRef.current = true;
        }
        if (move?.say) voice.say({ source: move.say.source, text: move.say.text, key: move.say.key, interrupt: move.say.urgent });
      }
      view = goal.done() ? null : goal.view;
    } else if (invite && invite.state === "done") {
      // After the set-up: nothing is enforced, but a change of posture is a new choice, and they are placed again in
      // that posture's outline (v0.96.0, run A-F7435B4F).
      const step = invite.update(nowMs, postureNow, seenNow, false, tooClose);
      if (step.event) debugLog("STAND", `${step.event}${invite.choice ? ` (choice: ${invite.choice})` : ""}, posture ${invite.watch.get() ?? "?"}`);
      // docs/OPENING.md step 4 (v0.107.0, run A-84145236 round 5: "You're standing now… let me fit the outline" over the
      // hands-cut line, "You've sat down… fit the outline" as the patient lifted): once the session runs, a change of
      // posture is the re-entry goal's to say (with its next instruction), not a line of its own.
      if (step.say && quietPostureRef.current && flowRef.current.phase === "running") debugLog("STAND", `not said (the session's owner says it if needed): ${step.say.text}`);
      else if (step.say) voice.say({ source: "system", text: step.say.text, key: step.say.key });
      // v0.97.0: a change of posture is followed, not re-placed: the tracker unplaces them only if the exercise can no
      // longer be measured from where they are now.
    }
    const raise = undefined as PositionGuide["raise"];
    if (view?.issue) tracked = { ...tracked, state: "adjusting", progress: 0, issue: view.issue };
    if (invite) {
      // Seated / standing time per exercise, once chosen and placed (for the physio's result).
      const pt = (postureTimeRef.current[prescription.id] ??= { seated: 0, standing: 0, last: null });
      const now = invite.watch.get();
      if (invite.state === "done" && now && tracked.state === "locked" && pt.last !== null) pt[now] += Math.min(500, nowMs - pt.last);
      pt.last = nowMs;
    }

    // While she looks or asks, the goal's failure holds the gate (an empty message is never spoken).
    const prereqResult: PrerequisiteResult = view?.failure
      ? { allMet: false, failures: [view.failure] }
      : {
      allMet: tracked.state === "locked",
      failures: tracked.issue
        ? [{
            id: tracked.issue.id,
            patientMessage: tracked.issue.say,
            retryMessage: tracked.issue.retry,
            clinicalNote: `position: ${tracked.state} (${tracked.issue.id})${tracked.issue.detail ? ` ${tracked.issue.detail}` : ""}`,
          }]
        : [],
    };
    const prev = prerequisiteResultRef.current; // a ref: this callback's state would be stale
    prerequisiteResultRef.current = prereqResult;
    if (prev.allMet !== prereqResult.allMet || prev.failures[0]?.id !== prereqResult.failures[0]?.id) {
      setPrerequisiteResult(prereqResult);
    }
    const guide: PositionGuide = {
      // v0.150.0: head, hands, hips, knees and feet light up as each is seen, while getting into position.
      ...(CALIBRATION.fullBody && tracked.state !== "locked" ? { parts: bodyParts(liveFrameRef.current, setup.spec?.minScore ?? 0.5, setup.spec?.edge ?? 0.02, setup.view === "side", setup.coverage) } : {}),
      state: tracked.state,
      issue: tracked.issue,
      progress: Math.round(tracked.progress * 20) / 20,
      // No outline while looking or while the stand question is open (the owner: a standing outline showed while she
      // said "one moment"). After that, the outline for the posture she saw or they chose, when the set-up allows either;
      // once chosen, the posture they are in now (v0.53.6: a seated patient was shown the standing outline).
      // v0.96.0: the outline is on the screen from the first frame (the owner: "Leena should put the calibration
      // outline on the screen and ask the user to position themselves against it"): the set-up goal's posture while it
      // runs, then the posture chosen (and followed: a seated patient is never shown the standing outline).
      // v0.97.0 (the owner: "forcing them to align to the calibration figure … was completely unnecessary"): the outline
      // is a hint shown only while something needs fixing, in the posture seen; never a figure to match.
      silhouette: tracked.state === "adjusting"
        ? silhouetteFor(outlineSetup(setup, goalNow ? goalNow.view.outline : (invite?.state === "done" ? invite.choice : legsRef.current.get())))
        : null,
      looking: false,
      // v0.148.0 (the run on 2026-12-22: she sat all session beside a patient standing up; the set-up had taken
      // "seated" as the default with nothing below the hips in view): what is seen first (the legs, or Leena's look),
      // then a posture the exercise requires, then the patient's answer, then a choice the set-up saw. Never a default:
      // not known, she stands.
      coachSeated: coachSits(legsRef.current.get(), setup.posture,
        invite?.state === "done" ? invite.choice : null,
        goalNow?.view.choiceSeen ? goalNow.view.choice : null),
      raise,
      faces: setup.view === "side" && setup.side === "right" ? "left" : "right",
      setupLine: setupInstruction(setup),
      videoWidth: frame?.sourceWidth ?? 1280,
      videoHeight: frame?.sourceHeight ?? 720,
    };
    const key = `${guide.state}|${guide.looking ? "L" : ""}${guide.coachSeated ? "S" : ""}|${guide.issue?.say ?? ""}|${guide.issue?.id ?? ""}|${guide.progress}|${guide.silhouette}|${guide.faces}|${guide.videoWidth}x${guide.videoHeight}|${raise ? raise.progress.toFixed(1) : ""}`;
    if (key !== positionGuideKeyRef.current) {
      positionGuideKeyRef.current = key;
      setPositionGuide(guide);
    }

    // When prerequisites fail, show the specific instruction in the framing panel
    // and skip the generic monitor evaluation. Throttle the debug log to 2s.
    if (!prereqResult.allMet && prereqResult.failures.length > 0) {
      const f = prereqResult.failures[0];
      console.log(`[PREREQ FAIL] id=${f.id} | ${f.clinicalNote}`);
      const nowForLog = nowMs;
      if (nowForLog - prereqLastLogMsRef.current >= 2000) {
        prereqLastLogMsRef.current = nowForLog;
        if (debugLoggerRef.current) {
          debugLoggerRef.current("warning", "PREREQ", `PREREQ FAIL: ${f.id}`, f.clinicalNote);
        }
      }
      setFramingPanelState(buildPanelState(f.patientMessage, "warning", false));
      return;
    }

    // Throttled monitor evaluation for framing panel
    const status = monitorRef.current.evaluate(frame, features, prescription, nowMs);
    if (!status) return;

    if (status.adequate) {
      setFramingPanelState(buildPanelState("Good position.", "ok", false));
      return;
    }

    const message = status.fallbackInstruction ?? "Adjust your position.";
    setFramingPanelState(buildPanelState(message, "warning", false));

    // v0.104.1 (run A-22AEC991): no AI call here any more. Once placed it asked Opus every ~20 s whether the framing was
    // adequate and only wrote the answer to a panel nobody sees (hidden while positioning and exercising): a paid call
    // with no effect. A lost arm is now the placement's own check (measurable.ts armLost).
  }, [patientProfile, sampleLandmarkConfidence]);

  // ----------------------------------------------------------
  // FORCE PRE-EXERCISE CHECK
  // ----------------------------------------------------------

  const forcePreExerciseCheck = useCallback((
    frame: PoseFrame | null,
    features: MovementFeatures,
    prescription: ExercisePrescription,
    nowMs: number
  ) => {
    debugLog("forcePreExerciseCheck called", `ex=${prescription.id} personDetected=${frame?.personDetected ?? false}`);

    confidenceSamplesRef.current = [];
    livePrescriptionRef.current  = prescription;
    monitorRef.current.reset();

    liveFrameRef.current    = frame;
    liveFeaturesRef.current = features;

    preExerciseActiveRef.current = true;
    voiceAttemptCountRef.current = 0;

    if (voiceTimeoutRef.current !== null) {
      window.clearTimeout(voiceTimeoutRef.current);
    }

    setFramingPanelState(buildPanelState("Checking your position…", "warning", true));

    debugLog(`pre-exercise window OPEN — first voice check in ${INITIAL_CHECK_DELAY_MS}ms`);

    voiceTimeoutRef.current = window.setTimeout(() => {
      voiceTimeoutRef.current = null;
      debugLog("first framing check firing");
      runFramingCheck(prescription);

      voiceTimeoutRef.current = window.setTimeout(() => {
        voiceTimeoutRef.current = null;
        debugLog("second framing check firing");
        runFramingCheck(prescription);
      }, PRE_EXERCISE_RETRY_DELAY_MS);

    }, INITIAL_CHECK_DELAY_MS);

  }, [runFramingCheck]);

  /** v0.22.0: ask to stand once this session (null: don't ask). */
  const configureStandInvite = useCallback((mode: StandMode | null, support: string | null, side?: "left" | "right", offered = false) => {
    standRef.current = mode ? new StandInvite(mode, support) : null;
    postureLookRef.current = false;
    legsRef.current = new PostureWatch(1200, true);
    void side; // the hand buttons' side; nothing is pressed any more
    // v0.96.0: the set-up goal, opened on the conductor: outline first, sitting or standing read from the body.
    setupGoalRef.current = new SetupGoal(standRef.current, { offered });
    conductorRef.current.open(setupGoalRef.current);
    postureTimeRef.current = {};
    if (mode) debugLog("STAND", offered ? `standing offered in the set-up line (${mode}); not asked again` : `will ask to stand (${mode})`);
  }, []);
  /** The session's exercises, so positioning places the patient once for all those done in the same position
   *  (v0.22.1; by the session plan's station since v0.54.0: the whole session's needs used to be asked for from the
   *  first exercise, the feet and room to stand during arm raises, run A-E3B09505). */
  const setPlan = useCallback((prescriptions: ExercisePrescription[]) => {
    const byStation = new Map<string, PositionSetup[]>();
    for (const p of prescriptions) {
      const k = p.station ?? "";
      byStation.set(k, [...(byStation.get(k) ?? []), positionSetupFor(p)]);
    }
    planRef.current = byStation;
    debugLog("position plan", Array.from(byStation.entries()).map(([k, qs]) => `${k || "all"}: ${qs.map((q) => `${q.view}/${q.coverage}/${q.reach}`).join(", ")}`).join(" · "));
  }, []);
  /** The I'll sit button tapped on the screen (mouse or touch) instead of with a hand. */
  // A click starts the ring on the loop's clock (useInferenceLoop nowMs is Date.now()).
  const tapSit = useCallback(() => { sitTappedRef.current ??= Date.now(); }, []);
  /** How an exercise was done: standing, seated or mixed (null: not watched). */
  const setupCheckedFor = useCallback(() => flowRef.current.placement.checkedFor, []);
  /** The set-up family an exercise needs here (the stand question's choice included), for `flow.startExercise`. */
  const familyOf = useCallback((prescription: ExercisePrescription) => setupFamily(setupOf(prescription).setup), [setupOf]);

  /** v0.45.1: the hands went out of the top of the picture during a rep: drop placement at once (reps stop) and
   *  ask for room above the head before carrying on. */
  const quietPostureRef = useRef(false);
  /** docs/OPENING.md step 4: the re-entry goal owns placement once the reps are open (posture lines, the hands-cut line). */
  const setReentryOwner = useCallback((on: boolean) => { quietPostureRef.current = on; }, []);
  const noteHandsCut = useCallback((speak = true) => {
    if (!flowRef.current.handsCut()) return;
    positionTrackerRef.current.reset();
    const failed: PrerequisiteResult = { allMet: false, failures: [{ id: "tilt_up", patientMessage: HANDS_CUT_LINE, retryMessage: "Move back a little, or tilt the camera up.", clinicalNote: "position: hands out of the top of the picture during a rep" }] };
    prerequisiteResultRef.current = failed;
    setPrerequisiteResult(failed);
    debugLog("hands cut", "hands out of the top of the picture during a rep: placing again");
    if (speak) voice.say({ source: "system", text: HANDS_CUT_LINE, key: "tilt_up" });
  }, []);

  /** v0.104.3: after a pause, the patient may have moved (run A-84145236: closer, then paused): place them again. */
  const recheckPlacement = useCallback((why: string) => {
    if (!flowRef.current.recheck(why)) return;
    positionTrackerRef.current.reset();
    debugLog("recheck", `placement checked again: ${why}`);
  }, []);

  /** v0.96.0: sitting or standing as settled with the patient (the set-up's choice, else what it has seen; null: not
   *  known). Her look at the room is told this, so it never asks for the other posture. */
  // v0.96.1: the picture's lighting, sampled by the screen while the opening runs (the backlight line).
  const lightRef = useRef<{ glare: number; brightness: number } | null>(null);
  const setLighting = useCallback((l: { glare: number; brightness: number } | null) => { lightRef.current = l; }, []);
  /** The opening is still running (the screen samples the lighting meanwhile). */
  const openingRunning = useCallback(() => !!setupGoalRef.current && !setupGoalRef.current.done(), []);

  const chosenPosture = useCallback((): Posture | null => {
    const g = setupGoalRef.current;
    if (g && !g.done()) return g.choice ?? g.posture();
    return standRef.current?.choice ?? g?.choice ?? legsRef.current.get();
  }, []);
  /** v0.93.1: whether the stand question is waiting for a look (the screen takes the picture and calls postureHint). */
  const postureLookWanted = useCallback(() => postureLookRef.current, []);
  /** v0.148.0: a posture any look saw (every look reports one): taken as seen, so Leena's figure and the posture
   *  follow it until the legs show otherwise. */
  const postureSeen = useCallback((p: Posture | null, why: string) => {
    if (!p) return;
    const was = legsRef.current.get();
    legsRef.current.set(p);
    if (was !== p) debugLog("POSTURE", `seen ${p} (Leena's look, ${why})${was ? `; was ${was}` : ""}`);
  }, []);
  /** v0.93.1: what the look saw (null: no answer or unclear). */
  const postureHint = useCallback((p: Posture | null) => {
    postureLookRef.current = false;
    setupGoalRef.current?.hint(p);
    const inv = standRef.current;
    if (!inv) return;
    inv.hint(p);
    debugLog("STAND", `Leena's look: ${p ?? "couldn't tell"}${inv.watch.get() ? `, posture ${inv.watch.get()}` : ""}`);
  }, []);

  const takePosture = useCallback((prescriptionId: string): Posture | "mixed" | null => {
    const pt = postureTimeRef.current[prescriptionId];
    const total = pt ? pt.seated + pt.standing : 0;
    if (!pt || total < 2000) return null;
    const share = pt.standing / total;
    return share >= 0.8 ? "standing" : share <= 0.2 ? "seated" : "mixed";
  }, []);

  return {
    setLighting,
    openingRunning,
    chosenPosture,
    configureStandInvite,
    postureLookWanted,
    postureHint,
    postureSeen,
    setPlan,
    tapSit,
    takePosture,
    framingPanelState,
    shouldPauseExercise: false,
    evaluateFraming,
    forcePreExerciseCheck,
    reset,
    cancelPendingEval,
    getLandmarkConfidencePct,
    sampleLandmarkConfidence,
    // v0.45.1: the exercise whose set-up the positioning coach has checked (the loop's gate waits for it).
    setupCheckedFor,
    familyOf,
    noteHandsCut,
    setReentryOwner,
    recheckPlacement,
    // New: prerequisite gate — read by useInferenceLoop via ref,
    // by SessionRunner via state
    prerequisiteResult,
    prerequisiteResultRef,
    // Positioning coach state for the on-screen guide
    positionGuide,
  };
}

// ============================================================
// HELPERS
// ============================================================

function buildConfidenceReport(
  frame: PoseFrame | null,
  features: MovementFeatures,
  prescription: ExercisePrescription,
  nowMs: number
) {
  return {
    landmarks: Object.fromEntries(
      [
        ...prescription.framing.landmarks.critical,
        ...prescription.framing.landmarks.supporting,
        ...prescription.framing.landmarks.reference,
      ].map((name) => {
        const lm = (frame as any)?.landmarks?.[name];
        const score = typeof lm?.score === "number" ? lm.score : 0;
        return [name, score];
      })
    ),
    personDetected: Boolean((frame as any)?.personDetected),
    // Fixed: derive coverage from live frame, not hardcoded "upper_body"
    estimatedCoverage: estimateCoverageFromFrame(frame),
    estimatedPosture: features.isSeated
      ? ("seated" as const)
      : features.isStanding
      ? ("standing" as const)
      : ("unknown" as const),
    isCentered: (() => {
      const nose = (frame as any)?.landmarks?.["nose"];
      return !!(nose && typeof nose.x === "number" && nose.x >= 0.18 && nose.x <= 0.82);
    })(),
    capturedAtMs: nowMs,
  };
}
