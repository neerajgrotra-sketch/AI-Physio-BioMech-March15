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

import { FramingMonitor } from "@/lib/framing/framingMonitor";
import {
  assessPosition, positionSetupFor, planSetup, PositionTracker, silhouetteFor, setupInstruction, HANDS_CUT_LINE,
  type PositionSetup,
  type PositionIssue, type PositionState, type Silhouette,
} from "@/lib/positioning/positionCoach";

/** v0.45.1: the stand question is heard once the voice has been quiet this long after it started (not before MIN_MS). */
const ASK_HEARD_MIN_MS = 1000;
const ASK_HEARD_QUIET_MS = 600;
const ASK_HEARD_MAX_MS = 15000;

// Set-ups that need the patient in the same place. Facing the camera,
// which arm moves doesn't change where to sit; side on, the side does.
// v0.44.2 (run A-12D1914B): "either" leaves the side out too; whether this patient's facing suits
// the new exercise is checked on the frame itself (FACING_ISSUES). Right then left arm raises facing
// the camera dropped the placement and said "Hold still for a moment" between them.
function setupFamily(s: ReturnType<typeof positionSetupFor>): string {
  return [s.view, s.view === "side" ? s.side : "", s.posture, s.coverage, s.reach].join("|");
}
const FACING_ISSUES = new Set(["face_front", "turn_side", "wrong_side"]);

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
  /** v0.35.0: the stand question is answered by raising a hand (lib/session/handRaise.ts): how far its ring has filled. */
  raise?: { progress: number; label: string };
  videoWidth: number;
  videoHeight: number;
};
import type { PrerequisiteResult } from "@/lib/framing/framingMonitor";
import { PostureWatch, StandInvite, type StandMode, type Posture } from "@/lib/session/standInvite";
import { FirstLook, LOOK_LINES, seenLine, tooCloseIn } from "@/lib/session/firstLook";
import { DWELL_MS, type TapButton } from "@/lib/session/handTap";
import { HandRaise } from "@/lib/session/handRaise";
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
const PRE_EXERCISE_MAX_ATTEMPTS   = 2;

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

export function useFramingIntelligence(patientProfile: PatientProfile, debugLogger?: DebugLogger) {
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
  // v0.45.1 (run A-F5D18BAB): set when the hands went out of the top of the picture during a rep (noteHandsCut);
  // until placed again, room for the raised arms is enforced.
  const handsCutRef = useRef(false);
  const positionForIdRef = useRef<string | null>(null);
  // The camera set-up the tracker was placed for (view, posture, framing,
  // movement; and which side faces the camera when side on). Moving to an
  // exercise with the same set-up keeps the placement (the owner's run:
  // positioning started over between right and left arm raises).
  const positionFamilyRef = useRef<string | null>(null);
  const [positionGuide, setPositionGuide] = useState<PositionGuide | null>(null);
  // v0.22.0: asking to stand for the arm exercises, once a session (lib/session/standInvite.ts),
  // the hand-pressed "I'll sit" button, and how long each exercise was done seated / standing.
  const standRef = useRef<StandInvite | null>(null);
  // v0.32.0: Leena looks first (lib/session/firstLook.ts): no ask and no outline until she has seen the patient.
  const lookRef = useRef<FirstLook | null>(null);
  // v0.42.3: how the patient sits or stands as the legs show it (never assumed): Leena sits only once she has seen it.
  const legsRef = useRef(new PostureWatch(1200, true));
  // v0.22.1: every exercise's set-up, so the first placement suits the whole protocol (planSetup).
  const planRef = useRef<PositionSetup[]>([]);
  // v0.35.0 (the owner: the on-screen buttons tested poorly): a raised hand answers the stand question.
  const handRaiseRef = useRef(new HandRaise(true));
  // v0.45.1 (run A-F5D18BAB: "we'll do them seated" 1.5 s into the question): a raise counts only once the question has
  // been said (the voice quiet ASK_HEARD_QUIET_MS after it started), or ASK_HEARD_MAX_MS at the latest.
  const askHeardRef = useRef<{ at: number; quietSince: number | null } | null>(null);
  const raiseLogRef = useRef({ at: 0, up: 0 }); // v0.35.1: what the camera saw of a raised hand, for the log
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

  // `key`: the positioning problem (its id), so the rep loop's positioning
  // voice and this one don't say the same thing twice in other words.
  const speakAfterCurrentSpeech = useCallback((text: string, key?: string) => {
    debugLog("speakAfterCurrentSpeech queued", `busy=${voice.busy()}`);
    voice.say({
      source: "position",
      text,
      key,
      stillWanted: () => preExerciseActiveRef.current,
      onDone: (said) => {
        if (said && debugLoggerRef.current) {
          debugLoggerRef.current("FRAMING_VOICE", "FRAMING_VOICE", `[FRAMING VOICE] "${text}"`, "pre-exercise framing guidance");
        }
      },
    });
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
      if (voiceAttemptCountRef.current < PRE_EXERCISE_MAX_ATTEMPTS) {
        voiceAttemptCountRef.current += 1;
        debugLog(`voice attempt ${voiceAttemptCountRef.current}/${PRE_EXERCISE_MAX_ATTEMPTS}`, msg);
        speakAfterCurrentSpeech(msg);
      }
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

    if (voiceAttemptCountRef.current < PRE_EXERCISE_MAX_ATTEMPTS) {
      voiceAttemptCountRef.current += 1;
      debugLog(`voice attempt ${voiceAttemptCountRef.current}/${PRE_EXERCISE_MAX_ATTEMPTS}`, message);
      speakAfterCurrentSpeech(message, prereqNow.failures[0]?.id);
    } else {
      debugLog("runFramingCheck — max attempts reached, no voice");
    }
    // No AI evaluator call — evaluateFraming handles framing quality assessment
  }, [patientProfile, speakAfterCurrentSpeech]);

  // ----------------------------------------------------------
  // RESET
  // ----------------------------------------------------------

  // The set-up this exercise needs, as the positioning coach checks it.
  // Arm exercises with a stand invite: posture is the patient's choice (never enforced). While
  // asking, the upper body is enough; once they stand, the whole body (the testers: a standing
  // patient was checked with the half figure).
  const setupOf = useCallback((prescription: ExercisePrescription) => {
    let setup = planSetup(positionSetupFor(prescription), planRef.current);
    const isArm = /ArmElevationDeg|ShoulderAbductionDeg/.test(prescription.target?.metric ?? "");
    const invite = isArm ? standRef.current : null;
    if (invite) setup = { ...setup, posture: "either" as const, coverage: invite.choice === "standing" ? "full_body" as const : setup.coverage };
    return { setup, invite };
  }, []);

  const reset = useCallback((message = "Position yourself in view.", keepPlacement = false, next?: ExercisePrescription) => {
    debugLog("reset", message + (keepPlacement ? " (keeping placement if the set-up matches)" : ""));
    // v0.45.1 (run A-F5D18BAB: arm raises, then Right Leg Straighten counted reps facing the camera): the placement is
    // kept only when the next exercise needs the same set-up. The check used to wait for the next ready-phase frame,
    // which never came: facing the camera a knee reads nearly straight, so the reps began at once on the old placement.
    if (keepPlacement && next && positionFamilyRef.current !== null && setupFamily(setupOf(next).setup) !== positionFamilyRef.current) {
      debugLog("position set-up", `${setupFamily(setupOf(next).setup)} (new set-up: placing again)`);
      keepPlacement = false;
    }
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
    positionForIdRef.current = null;
    positionFamilyRef.current = null;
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
    const { setup, invite } = setupOf(prescription);
    // The preview is mirrored (front camera): see CameraViewport.
    const assessment = assessPosition(frame, setup, { mirrored: true, handsCut: handsCutRef.current });
    if (positionForIdRef.current !== prescription.id) {
      positionForIdRef.current = prescription.id;
      const family = setupFamily(setup);
      const facingWrong = !!assessment.issue && FACING_ISSUES.has(assessment.issue.id);
      const same = family === positionFamilyRef.current && positionTrackerRef.current.isLocked() && !facingWrong;
      if (!same) positionTrackerRef.current.reset();
      debugLog("position set-up", `${family}${same ? " (same as before: still placed)" : facingWrong ? ` (facing: ${assessment.issue!.id})` : ""}`);
      positionFamilyRef.current = family;
    }
    let tracked = positionTrackerRef.current.update(assessment, nowMs);
    if (handsCutRef.current && tracked.state === "locked") {
      handsCutRef.current = false; // placed again with room above the head
      debugLog("hands cut", "placed again with room for the raised arms");
    }

    const sitButton: PositionGuide["sitButton"] = undefined; // v0.35.0: no on-screen button (a raised hand instead)
    let raise: PositionGuide["raise"];
    let standPending = false;
    // v0.32.0: Leena looks first. Until she has seen the patient and how they sit or stand, nothing else happens.
    const look = lookRef.current;
    const seenNow = !!frame?.personDetected && tracked.issue?.id !== "no_person";
    legsRef.current.update(nowMs, seenNow ? { legs: features.posture, hipY: features.hipCenterY, torso: features.torsoLength } : { legs: "unknown", hipY: null, torso: null });
    let lookPending = false;
    if (look && look.state !== "done") {
      const step = look.update(nowMs, { legs: features.posture, hipY: features.hipCenterY, torso: features.torsoLength }, seenNow,
        seenNow && tooCloseIn(frame as unknown as Parameters<typeof tooCloseIn>[0]));
      if (step.event) debugLog("LOOK", step.event);
      if (step.say) voice.say({ source: "position", text: step.say.text, key: step.say.key });
      lookPending = step.pending;
      if (!lookPending) {
        positionTrackerRef.current.reset(); // placement (and holding still) starts after she has said what she sees
        if (invite) invite.settled(); // the invite asks straight away, starting with "There you are."
        else voice.say({ source: "system", text: seenLine(look.posture, setup.posture), key: "look_seen" });
      }
    }
    if (lookPending) {
      tracked = { ...tracked, state: "adjusting", progress: 0,
        issue: look!.close
          ? { id: "look_close", say: LOOK_LINES.closePanel, retry: "", arrow: "back" }
          : { id: "looking", say: look!.state === "seeing" ? LOOK_LINES.looking : LOOK_LINES.findingYou, retry: "", arrow: null } };
    } else if (invite) {
      const asking = invite.state === "asking";
      if (!asking) askHeardRef.current = null;
      else {
        const a = (askHeardRef.current ??= { at: nowMs, quietSince: null });
        if (voice.busy()) a.quietSince = null; else a.quietSince ??= nowMs;
      }
      const ah = askHeardRef.current;
      const heard = !!ah && (nowMs - ah.at >= ASK_HEARD_MAX_MS ||
        (nowMs - ah.at >= ASK_HEARD_MIN_MS && ah.quietSince !== null && nowMs - ah.quietSince >= ASK_HEARD_QUIET_MS));
      const r = asking ? handRaiseRef.current.update(nowMs, frame, heard) : { progress: 0, raised: false, up: 0 };
      const hand = { progress: r.progress, pressed: r.raised };
      // v0.35.1 (run A-039231F2 left no trace of whether a raised hand was seen): log hands going up and down.
      if (asking && r.up !== raiseLogRef.current.up && nowMs - raiseLogRef.current.at > 700) {
        raiseLogRef.current = { at: nowMs, up: r.up };
        debugLog("STAND", r.up ? `hand up seen (${r.up}), ring ${Math.round(r.progress * 100)}%` : "hands down");
      }
      // v0.23.1 (the owner's testers): a click fills the ring too, and counts only when it is full.
      const clickP = asking && sitTappedRef.current !== null ? Math.min(1, (nowMs - sitTappedRef.current) / DWELL_MS) : 0;
      const tap = { progress: Math.max(hand.progress, clickP), pressed: hand.pressed || clickP >= 1 };
      if (!asking || clickP >= 1) sitTappedRef.current = null;
      const step = invite.update(nowMs,
        { legs: features.posture, hipY: features.hipCenterY, torso: features.torsoLength },
        // v0.25.1 (the owner: placed, then asked to stand and placed again): asked as soon as the patient is
        // seen, before positioning, so they are placed once, in the posture they chose.
        !!frame?.personDetected && tracked.issue?.id !== "no_person", tap.pressed);
      if (step.event) {
        debugLog("STAND", `${step.event}${invite.choice ? ` (choice: ${invite.choice})` : ""}, posture ${invite.watch.get() ?? "?"}`);
        if (tap.pressed) debugLog("STAND", hand.pressed ? "hand raised: staying seated" : "stay seated clicked");
      }
      // "system", so "Perfect, let's begin" waits for it (it used to come first).
      if (step.say) voice.say({ source: "system", text: step.say.text, key: step.say.key });
      standPending = step.pending;
      if (standPending && invite.state === "asking") raise = { progress: tap.progress, label: "Raise a hand to stay seated" };
      if (standPending) {
        const settling = invite.state === "waiting";
        tracked = { ...tracked, state: "adjusting", progress: 0,
          issue: settling
            ? { id: "stand_wait", say: "One moment…", retry: "", arrow: null }
            : { id: "stand_choice", say: invite.mode === "firm" ? "Please stand up, or raise a hand to stay seated." : "Stand up if you can, or raise a hand to stay seated.", retry: invite.retry, arrow: "stand" } };
      }
      // Seated / standing time per exercise, once chosen and placed (for the physio's result).
      const pt = (postureTimeRef.current[prescription.id] ??= { seated: 0, standing: 0, last: null });
      const now = invite.watch.get();
      if (invite.state === "done" && now && tracked.state === "locked" && pt.last !== null) pt[now] += Math.min(500, nowMs - pt.last);
      pt.last = nowMs;
    }

    // While the camera settles (v0.25.2) nothing is said: an empty message is never spoken.
    const settlingNow = standPending && standRef.current?.state === "waiting";
    const prereqResult: PrerequisiteResult = lookPending
      ? { allMet: false, failures: [{ id: "looking", patientMessage: "", retryMessage: "", clinicalNote: "first look: waiting to see the patient" }] }
      : standPending
      ? { allMet: false, failures: [settlingNow
          ? { id: "stand_wait", patientMessage: "", retryMessage: "", clinicalNote: "stand invite: camera settling" }
          : { id: "stand_choice", patientMessage: standRef.current!.ask, retryMessage: standRef.current!.retry, clinicalNote: "stand invite: waiting to stand or for I'll sit" }] }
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
      state: tracked.state,
      issue: tracked.issue,
      progress: Math.round(tracked.progress * 20) / 20,
      // No outline while looking or while the stand question is open (the owner: a standing outline showed while she
      // said "one moment"). After that, the outline for the posture she saw or they chose, when the set-up allows either.
      silhouette: lookPending || standPending ? null : silhouetteFor(outlineSetup(setup, invite?.choice ?? invite?.watch.get() ?? look?.posture ?? null)),
      looking: lookPending,
      coachSeated: invite ? invite.state === "done" && invite.choice === "seated"
        // v0.42.3 (the owner: she sat down although she had not seen him sitting): only once the legs show it.
        : !lookPending && legsRef.current.get() === "seated",
      sitButton,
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
    setFramingPanelState(buildPanelState(message, "warning", status.triggerAiEvaluation));

    if (status.triggerAiEvaluation) {
      const confidenceReport = buildConfidenceReport(frame, features, prescription, nowMs);
      evaluatorRef.current.evaluate(
        prescription, status, confidenceReport, patientProfile,
        (result) => {
          if (!result.isStillRelevant) return;
          setFramingPanelState(
            buildPanelState(result.patientInstruction ?? "Good position.", result.severity, false)
          );
        },
        (fallback) => {
          setFramingPanelState(buildPanelState(fallback, status.severity, false));
        }
      );
    }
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
  const configureStandInvite = useCallback((mode: StandMode | null, support: string | null, side?: "left" | "right") => {
    standRef.current = mode ? new StandInvite(mode, support) : null;
    lookRef.current = new FirstLook();
    legsRef.current = new PostureWatch(1200, true);
    void side; // the hand buttons' side; a raised hand needs none
    handRaiseRef.current.reset();
    postureTimeRef.current = {};
    if (mode) debugLog("STAND", `will ask to stand (${mode})`);
  }, []);
  /** The session's exercises, so positioning places the patient once for all of them (v0.22.1). */
  const setPlan = useCallback((prescriptions: ExercisePrescription[]) => {
    planRef.current = prescriptions.map(positionSetupFor);
    debugLog("position plan", planRef.current.map((q) => `${q.view}/${q.coverage}/${q.reach}`).join(", "));
  }, []);
  /** The I'll sit button tapped on the screen (mouse or touch) instead of with a hand. */
  // A click starts the ring on the loop's clock (useInferenceLoop nowMs is Date.now()).
  const tapSit = useCallback(() => { sitTappedRef.current ??= Date.now(); }, []);
  /** How an exercise was done: standing, seated or mixed (null: not watched). */
  const setupCheckedFor = useCallback(() => positionForIdRef.current ?? null, []);

  /** v0.45.1: the hands went out of the top of the picture during a rep: drop placement at once (reps stop) and
   *  ask for room above the head before carrying on. */
  const noteHandsCut = useCallback(() => {
    if (handsCutRef.current) return;
    handsCutRef.current = true;
    positionTrackerRef.current.reset();
    const failed: PrerequisiteResult = { allMet: false, failures: [{ id: "tilt_up", patientMessage: HANDS_CUT_LINE, retryMessage: "Move back a little, or tilt the camera up.", clinicalNote: "position: hands out of the top of the picture during a rep" }] };
    prerequisiteResultRef.current = failed;
    setPrerequisiteResult(failed);
    debugLog("hands cut", "hands out of the top of the picture during a rep: placing again");
    voice.say({ source: "system", text: HANDS_CUT_LINE, key: "tilt_up" });
  }, []);

  const takePosture = useCallback((prescriptionId: string): Posture | "mixed" | null => {
    const pt = postureTimeRef.current[prescriptionId];
    const total = pt ? pt.seated + pt.standing : 0;
    if (!pt || total < 2000) return null;
    const share = pt.standing / total;
    return share >= 0.8 ? "standing" : share <= 0.2 ? "seated" : "mixed";
  }, []);

  return {
    configureStandInvite,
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
    noteHandsCut,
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
