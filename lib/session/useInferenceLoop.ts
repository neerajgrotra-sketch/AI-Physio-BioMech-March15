// ============================================================
// lib/session/useInferenceLoop.ts
// ============================================================
// Owns the camera inference loop and wires all intelligence
// layers into it.
//
// Responsibilities:
// - Start / stop the pose detection loop
// - Extract and smooth movement features
// - Run the movement interpreter
// - Feed the framing monitor every 2 seconds
// - Feed the coaching brain every frame
// - Fire coaching events at key moments
// - Signal exercise completion to SessionRunner
//
// SessionRunner calls:
// - startLoop(video, prescription)  → when camera is ready
// - stopLoop()                       → when session ends
//
// SessionRunner reads:
// - frame, features, phase, repCount, holdRemainingMs
// - engineStatus, engineError
// - liveObservation (what the camera sees panel)
// ============================================================

import { VerdictWatch } from "@/lib/review/coachReadout";
import { SideBendFlow, isSideBend, isAlternating, type SideBendEvent } from "@/lib/exercises/sideBendFlow";
import { StruggleWatch, type StruggleEvent } from "@/lib/coaching/struggle";
import { GradeWatch, type GradeEvent } from "@/lib/coaching/grade";
import { SeatedGuard, seatedOnly } from "@/lib/interpreter/seatedGuard";
import { useRef, useState, useCallback } from "react";
import { voice } from "@/lib/voice/voice";

import { createPoseSource } from "@/lib/pose/createPoseDetector";
import type { PoseSource } from "@/lib/pose/multiPoseDetector";
import { PersonLock, lockLine, UNSURE_GRACE_MS, type LockState, type AskWhy } from "@/lib/people/personLock";
import { SeeWatch, seeSpecFor, type SeeEvent, type SeeTune } from "@/lib/session/seeWatch";
import { NoCountWatch, type NoCountEvent, type NoCountTune } from "@/lib/session/noCountWatch";
import { StallWatch, healthLine, type HoldReason, type StallEvent } from "@/lib/session/stallWatch";
import { StuckExplainer, type Explain } from "@/lib/session/stuckExplain";
import { normalizePoseFrame } from "@/lib/pose/normalizePoseFrame";
import { FeatureHistory } from "@/lib/pose/poseFrameHistory";
import { extractMovementFeatures, emptyMovementFeatures } from "@/lib/biomechanics/extractMovementFeatures";
import { smoothMovementFeatures } from "@/lib/biomechanics/smoothMovementFeatures";
import { FlexionViewEstimator } from "@/lib/biomechanics/flexionView";
import { applyWorld3DForm, arm3D, knees3D, type Arm3D, type Knees3D, type V3 } from "@/lib/biomechanics/world3d";
import { createInitialRepState, dropRepInProgress } from "@/lib/interpreter/repStateMachine";
import { Recorder, type Recording } from "@/lib/testing/recording";
import { POSE_MODELS } from "@/lib/library/recordingContext";
import { formOf, settingsOf } from "@/lib/interpreter/formSettings";
import { versionLabel } from "@/lib/app/version";
import { interpretMovement, getEffectiveActiveMetricValue } from "@/lib/interpreter/movementInterpreter";
import { RestFirst, restFirstApplies, restNeedsMove, restRecentMs } from "@/lib/session/scanHold";
import { calibrationKindFor, calibrateThresholds, applyThresholds, FeatureSpikeFilter } from "@/lib/engine/calibration";
import { RestSettle, applySettled, type Settled } from "@/lib/engine/restSettle";

import type { MovementFeatures } from "@/lib/types/movement";
import type { PoseFrame, PoseLandmarksMap } from "@/lib/types/pose";
import type { ExercisePrescription } from "@/lib/types/exercise";
import type { RuntimeRepState } from "@/lib/engine/runtimeTypes";
import type { PatientProfile, ExerciseSessionContext } from "@/lib/patient/patientTypes";

// ============================================================
// EMPTY FEATURES FACTORY
// ============================================================

// One definition, shared with the feature extractor.
export const createEmptyFeatures = emptyMovementFeatures;

// ============================================================
// LIVE OBSERVATION TYPE
// ============================================================

export type LiveObservation = {
  visibilityLines: string[];
  movementLines: string[];
};

// ============================================================
// VISIBILITY BUILDERS
// (moved here from SessionRunner)
// ============================================================

function getVisibleLandmarkNames(frame: PoseFrame | null): Set<string> {
  const names = new Set<string>();
  const landmarks = (frame as any)?.landmarks ?? null;
  if (!landmarks) return names;

  for (const [key, value] of Object.entries(landmarks)) {
    const point = value as { x?: number; y?: number; score?: number | null };
    if (
      typeof point?.x === "number" &&
      typeof point?.y === "number" &&
      (point.score ?? 1) >= 0.15
    ) {
      names.add(key);
    }
  }
  return names;
}

function buildVisibilityLines(
  frame: PoseFrame | null,
  readinessMessage: string,
  readinessReady: boolean
): string[] {
  const lines: string[] = [];
  const names = getVisibleLandmarkNames(frame);
  const personDetected = Boolean((frame as any)?.personDetected);

  if (!personDetected) return ["No person detected in frame."];

  lines.push("Person detected.");
  lines.push(names.has("nose") ? "Head visible." : "Head not clearly visible.");
  lines.push(
    names.has("left_shoulder") && names.has("right_shoulder")
      ? "Shoulders visible."
      : "Shoulders not clearly visible."
  );
  lines.push(
    names.has("left_elbow") || names.has("right_elbow")
      ? "At least one elbow visible."
      : "Elbows not clearly visible."
  );
  lines.push(
    names.has("left_wrist") || names.has("right_wrist")
      ? "At least one wrist visible."
      : "Wrists not clearly visible."
  );
  lines.push(
    names.has("left_hip") && names.has("right_hip")
      ? "Torso and hips visible."
      : "Hips not clearly visible."
  );
  lines.push(
    names.has("left_knee") || names.has("right_knee")
      ? "Lower body partially visible."
      : "Lower body mostly out of frame."
  );
  lines.push(readinessReady ? "Framing is acceptable." : readinessMessage);

  return lines;
}

function buildMovementLines(
  prescription: ExercisePrescription | null,
  phase: string,
  features: MovementFeatures,
  repCount: number,
  holdRemainingMs: number | null,
  primaryIssue: string,
  activeMetricValue: number | null
): string[] {
  const lines: string[] = [];

  if (features.isStanding) lines.push("User appears to be standing.");
  else if (features.isSeated) lines.push("User appears to be seated.");
  else lines.push("Posture state is not fully clear yet.");

  const phaseLabels: Record<string, string> = {
    ready: "ready to begin",
    lifting: "lifting phase",
    holding: "hold in progress",
    lowering: "lowering phase",
    complete: "exercise complete"
  };
  lines.push(`Movement status: ${phaseLabels[phase] ?? "tracking"}.`);

  if (prescription?.id === "right-arm-raise") {
    const angle = features.rightArmElevationDeg;
    if (angle !== null) {
      if (angle < 35) lines.push("Right arm is still below target height.");
      else if (angle < 75) lines.push("Right arm is approaching shoulder height.");
      else lines.push("Right arm is near or above target height.");
    }
  } else if (prescription?.id === "left-arm-raise") {
    const angle = features.leftArmElevationDeg;
    if (angle !== null) {
      if (angle < 35) lines.push("Left arm is still below target height.");
      else if (angle < 75) lines.push("Left arm is approaching shoulder height.");
      else lines.push("Left arm is near or above target height.");
    }
  } else if (prescription?.id === "both-arm-raise") {
    const angle = features.bilateralArmElevationDeg;
    if (angle !== null) {
      if (angle < 35) lines.push("Both arms are still below target height.");
      else if (angle < 75) lines.push("Both arms are approaching shoulder height.");
      else lines.push("Both arms are near or above target height.");
    }
  } else if (prescription?.id === "sit-to-stand") {
    lines.push(
      features.isStanding
        ? "User is near the standing position."
        : "User is near the seated position."
    );
  }

  if (holdRemainingMs !== null && phase === "holding") {
    lines.push(
      `Hold time remaining: ${Math.max(1, Math.ceil(holdRemainingMs / 1000))} second(s).`
    );
  }

  lines.push(`Rep count: ${repCount} completed.`);

  if (activeMetricValue !== null) {
    lines.push(`Active metric value: ${activeMetricValue.toFixed(1)}.`);
  }

  if (primaryIssue && primaryIssue !== "idle") {
    lines.push(
      `Primary quality note: ${primaryIssue.replaceAll("_", " ")}.`
    );
  }

  return lines;
}

// ============================================================
// COACHING EVENT CALLBACKS TYPE
// ============================================================
// SessionRunner passes these down so the inference loop
// can fire coaching events without depending on the brain.
// ============================================================

export type CoachingEventCallbacks = {
  onRepCompleted: (nowMs: number, peakMetric: number | null, holdDurationMs: number | null) => void;
  onRepFailed: (failureReason: string, nowMs: number) => void;
  onHoldStarted: (holdRequiredMs: number, nowMs: number) => void;
  onExerciseStarted: (nowMs: number) => void;
  /** v0.58.0: a side bend switched side (alternating) or eased a side's target (lib/exercises/sideBendFlow.ts). */
  onSideBend?: (event: SideBendEvent, nowMs: number) => void;
  /** v0.88.0: a lift stalled short: counted at their limit, a breather, fewer reps or moving on (lib/coaching/struggle.ts). */
  onStruggle?: (event: StruggleEvent, nowMs: number) => void;
  /** v0.166.0: graded reps and the live target (lib/coaching/grade.ts). */
  onGrade?: (event: GradeEvent, nowMs: number) => void;
  /** v0.71.0: the arm settled at a new resting place after a rep; the finish and start lines moved up to it (lib/engine/restSettle.ts). */
  onRestSettled?: (event: Settled, nowMs: number) => void;
  /** v0.125.0: the stall watchdog let a hold go, or a needed hold keeps holding a patient who is trying (lib/session/stallWatch.ts). */
  onStall?: (event: StallEvent, nowMs: number) => void;
  /** v0.127.0: Leena can't get the exercise going: what to say and record (lib/session/stuckExplain.ts). */
  onStuck?: (explain: Explain, nowMs: number) => void;
  feedFrame: (params: {
    phase: string;
    repCount: number;
    holdElapsedMs: number | null;
    holdRequiredMs: number | null;
    primaryIssue: string;
    armElevation?: number | null;
    nowMs: number;
  }) => void;
};

// ============================================================
// FRAMING EVENT CALLBACKS
// ============================================================

export type FramingEventCallbacks = {
  evaluateFraming: (
    frame: PoseFrame | null,
    features: MovementFeatures,
    prescription: ExercisePrescription,
    nowMs: number
  ) => void;
  cancelPendingEval: () => void;
  // Returns the most recent prerequisite result — read via ref, zero cost.
  getPrerequisiteResult: () => { allMet: boolean; failures: Array<{ id: string; patientMessage: string; clinicalNote: string; retryMessage?: string }> };
  /** v0.45.1: the exercise id whose set-up the positioning coach has checked on a frame. */
  setupCheckedFor?: () => string | null;
};

// ============================================================
// HOOK
// ============================================================

export function useInferenceLoop() {
  const detectorRef = useRef<PoseSource | null>(null);
  // v0.61.0, the person lock (lib/people/personLock.ts): which of the people seen is the patient. While it isn't sure
  // (two people where the patient is, or a sudden jump to someone else) reps freeze like `frozenRef`.
  const multiPersonRef = useRef(true);
  const personLockRef = useRef(new PersonLock());
  // v0.125.0: the stall watchdog, per exercise (lib/session/stallWatch.ts).
  const stallRef = useRef({ slug: "", watch: new StallWatch() });
  const stuckRef = useRef({ slug: "", x: new StuckExplainer(), peak: null as number | null });
  const peopleRef = useRef<{ state: LockState; others: number; since: number; asking: AskWhy | null; chosenAt: number }>({ state: "none", others: 0, since: 0, asking: null, chosenAt: 0 });
  const peopleLogRef = useRef<string[]>([]);
  const othersRef = useRef<PoseLandmarksMap[]>([]); // the other people in the last frame (their faces are pixelated in a look)
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const trackingActiveRef = useRef(false);
  const exerciseCompleteFiredRef = useRef(false);  // prevent repeated complete events

  const repStateRef = useRef<RuntimeRepState>(createInitialRepState());
  const verdictRef = useRef<{ for: ExercisePrescription | null; watch: VerdictWatch }>({ for: null, watch: new VerdictWatch() });
  const featureHistoryRef = useRef(new FeatureHistory(5));

  // Track previous phase to detect transitions
  const prevPhaseRef = useRef<string>("ready");
  // Track hold entry time for holdElapsedMs calculation
  const holdEnteredAtMsRef = useRef<number | null>(null);
  // Spike filter: tracks previous frame metric to reject impossible jumps (>50° per frame)
  const spikeFilterRef = useRef(new FeatureSpikeFilter());
  // Arm elevation facing the camera or side on (lib/biomechanics/flexionView.ts).
  const flexionViewRef = useRef(new FlexionViewEstimator());
  const wasPositionedRef = useRef(false);
  // EXPERIMENT: the arm read from BlazePose's own 3D estimate (keypoints3D),
  // logged next to the 2D method for comparison (lib/biomechanics/world3d.ts).
  const world3dRef = useRef<{ right: Arm3D | null; left: Arm3D | null }>({ right: null, left: null });
  // v0.156.0: the 3D knee angles (lib/biomechanics/world3d.ts knee3D), and each side's highest in the try under way
  // (from leaving "ready" to the rep's result), for the log beside the 2D peak.
  const knee3dRef = useRef<Knees3D>({ right: null, left: null });
  const knee3dPeakRef = useRef<Knees3D>({ right: null, left: null });
  // The latest features, for code that runs outside React renders (the ghost
  // loop): reading the `features` state there gave a copy frozen at start.
  const featuresRef = useRef<MovementFeatures | null>(null);
  // Peak metric reached during current rep (reset on READY→LIFTING, updated each LIFTING/HOLDING frame)
  // Passed to onRepCompleted so session results can store the actual achieved ROM
  const peakMetricThisRepRef = useRef<number | null>(null);
  // Hold duration for current rep (ms) — captured when HOLDING→LOWERING transition fires
  const lastHoldDurationMsRef = useRef<number | null>(null);
  // Frame counter for throttled debug logging
  const debugFrameCountRef = useRef<number>(0);

  // ── Prerequisite voice state machine ──────────────────────────────────────
  // States: "unsaid" → "spoken_initial" → "waiting" → "spoken_retry" → "exhausted"
  // Speaks the initial instruction once, waits 12s silently, speaks a shorter
  // retry once, then goes exhausted (visual panel only — no more speech).
  // Resets when the failure type changes or prerequisites are met.

  // ── Dynamic rest baseline calibration ─────────────────────────────────────
  // Sample activeMetricValue for 2s after exercise start to compute the true
  // resting position. TensorFlow's angle measurements have a ~20° offset at
  // rest that varies with camera distance and patient posture.
  // Once calibrated, all thresholds are offset from the real baseline.
  const calibrationSamplesRef = useRef<number[]>([]);
  const calibrationCompleteRef = useRef<boolean>(false);
  const calibrationBaselineRef = useRef<number>(0);
  const calibrationStartMsRef = useRef<number | null>(null);
  const calibrationWindowMs = 3000; // sample for 3 seconds — more resting frames
  // v0.55.0: the resting position is being taken again (SetupWatch); the target in force is kept (an eased target
  // stays eased; the target never depended on the rest anyway).
  const rebasingRef = useRef<boolean>(false);
  const getPrescriptionRef = useRef<() => ExercisePrescription | null>(() => null);
  // Held by the screen during the range check (lib/session/reachCheck.ts):
  // before the first rep, nothing counts while it is on.
  const repHoldRef = useRef(false);
  const restFirstRef = useRef<{ slug: string; rule: RestFirst }>({ slug: "", rule: new RestFirst() });
  // v0.71.0 (run A-8A613FCB): the resting place follows the patient after each rep (lib/engine/restSettle.ts).
  const restSettleRef = useRef<{ slug: string; rule: RestSettle }>({ slug: "", rule: new RestSettle() });
  // Set by the screen while the patient is away or being repositioned
  // (lib/session/presence.ts): reps stop, at any point of the exercise. A rep
  // in progress is dropped, not failed (the owner's run: stray detections in an
  // empty room started holds and read out "rep failed").
  const frozenRef = useRef<null | "away" | "reposition" | "scan" | "safety" | "breather">(null);
  // v0.53.2 (run A-27B2B914): a knee exercise done standing doesn't count (lib/interpreter/seatedGuard.ts).
  const seatedGuardRef = useRef<{ slug: string; guard: SeatedGuard } | null>(null);
  const sideBendRef = useRef<SideBendFlow | null>(null);
  const struggleRef = useRef<StruggleWatch | null>(null);
  const gradeRef = useRef<GradeWatch | null>(null);
  /** v0.51.0: when the prerequisite gate last held the rep counter (Date.now ms); the Playbook's placement ladder reads it. */
  const gateHeldAtRef = useRef(0);
  // Recordings for replay tests (lib/testing/recording.ts): one per exercise,
  // taken by the screen when the exercise ends (takeRecordings).
  const recordOnRef = useRef(false);
  const recordCtxRef = useRef<{ sessionId: string | null; index: () => number }>({ sessionId: null, index: () => 0 });
  const recorderRef = useRef<Recorder | null>(null);
  // v0.136.0: whether the camera can follow the patient in the exercise under way (lib/session/seeWatch.ts); its events
  // wait for the screen (`takeSeeEvents`), which speaks, skips and records them.
  // v0.155.0: tries that keep not counting (lib/session/noCountWatch.ts); its events wait for the screen like the see watch's.
  const noCountRef = useRef({ watch: new NoCountWatch(), slug: null as string | null, events: [] as NoCountEvent[], tune: null as Partial<NoCountTune> | null });
  const seeRef = useRef({ watch: new SeeWatch(), slug: null as string | null, light: null as number | null, events: [] as SeeEvent[], tune: null as Partial<SeeTune> | null });
  const recordingsRef = useRef<Recording[]>([]);
  const MAX_REC_FRAMES = 40000; // ~20 minutes at 30 fps: a long exercise stops recording, not the session
  const closeRecording = () => {
    const r = recorderRef.current;
    recorderRef.current = null;
    // A sliver (the frames between an exercise ending and the next starting) is not kept.
    if (r && (r.frameCount >= 60 || r.eventCount > 0)) recordingsRef.current.push(r.finish());
  };
  // State mirror of calibrationBaselineRef — exported for ROM score ring
  // (ref is used internally for zero-cost reads in the rAF loop)
  const [calibrationBaseline, setCalibrationBaseline] = useState<number>(0);

  const [engineStatus, setEngineStatus] = useState<
    "idle" | "loading" | "running" | "error"
  >("idle");
  const [engineError, setEngineError] = useState("");
  const [frame, setFrame] = useState<PoseFrame | null>(null);
  const [features, setFeatures] = useState<MovementFeatures>(
    createEmptyFeatures()
  );
  const [phase, setPhase] = useState("ready");
  const [repCount, setRepCount] = useState(0);
  const [holdRemainingMs, setHoldRemainingMs] = useState<number | null>(null);
  const [activeMetricValue, setActiveMetricValue] = useState<number | null>(
    null
  );
  const [lastPrimaryIssue, setLastPrimaryIssue] = useState("idle");
  const [liveObservation, setLiveObservation] = useState<LiveObservation>({
    visibilityLines: ["Camera is off."],
    movementLines: ["No movement is being tracked yet."]
  });

  // ----------------------------------------------------------
  // RESET TRACKING STATE
  // ----------------------------------------------------------

  const resetTrackingState = useCallback(() => {
    closeRecording(); // a new exercise starts a new recording
    exerciseCompleteFiredRef.current = false;
    repStateRef.current = createInitialRepState();
    featureHistoryRef.current.clear();
    prevPhaseRef.current = "ready";
    holdEnteredAtMsRef.current = null;
    spikeFilterRef.current.reset(); // reset spike filter on each exercise
    flexionViewRef.current.reset(); // the arm length is learned again per exercise
    peakMetricThisRepRef.current = null;
    lastHoldDurationMsRef.current = null;
    debugFrameCountRef.current = 0;

    // Reset calibration for new exercise
    calibrationSamplesRef.current = [];
    calibrationCompleteRef.current = false;
    calibrationBaselineRef.current = 0;
    calibrationStartMsRef.current = null;
    rebasingRef.current = false;
    setCalibrationBaseline(0);

    setPhase("ready");
    setRepCount(0);
    setHoldRemainingMs(null);
    setActiveMetricValue(null);
    setLastPrimaryIssue("idle");
    setLiveObservation({
      visibilityLines: ["Waiting for camera input."],
      movementLines: ["No movement is being tracked yet."]
    });
  }, []);

  // ----------------------------------------------------------
  // STOP LOOP
  // ----------------------------------------------------------

  const stopLoop = useCallback(() => {
    trackingActiveRef.current = false;

    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }

    videoRef.current = null;
    setEngineStatus("idle");
    setEngineError("");
    setFrame(null);
    setFeatures(createEmptyFeatures());
    resetTrackingState();
  }, [resetTrackingState]);

  // ----------------------------------------------------------
  // START LOOP
  // ----------------------------------------------------------

  const startLoop = useCallback(
    async (
      video: HTMLVideoElement,
      getPrescription: () => ExercisePrescription | null,
      onExerciseComplete: () => void,
      coachingCallbacks: CoachingEventCallbacks,
      framingCallbacks: FramingEventCallbacks,
      readinessEvaluator: (
        frame: PoseFrame | null,
        features: MovementFeatures,
        prescription: ExercisePrescription
      ) => { ready: boolean; message: string }
    ) => {
      getPrescriptionRef.current = getPrescription;
      try {
        setEngineStatus("loading");
        setEngineError("");
        videoRef.current = video;
        trackingActiveRef.current = true;

        resetTrackingState();

        if (!detectorRef.current) {
          detectorRef.current = await createPoseSource(multiPersonRef.current, (why) =>
            peopleLogRef.current.push(`multi-person tracking unavailable (${why}): single-person tracking`),
            (note) => peopleLogRef.current.push(note));
          peopleLogRef.current.push(detectorRef.current.kind === "multi" ? "tracking: several people (Pose Landmarker)" : "tracking: one person (BlazePose)");
        }

        setEngineStatus("running");

        // Fire exercise started coaching event
        coachingCallbacks.onExerciseStarted(Date.now());

        const loop = async () => {
          if (!trackingActiveRef.current) return;

          const liveVideo = videoRef.current;
          const detector = detectorRef.current;
          const activePrescription = getPrescription();

          if (!liveVideo || !detector || !activePrescription) {
            if (trackingActiveRef.current) {
              rafRef.current = window.requestAnimationFrame(loop);
            }
            return;
          }

          if (
            liveVideo.readyState < 2 ||
            liveVideo.videoWidth === 0 ||
            liveVideo.videoHeight === 0
          ) {
            rafRef.current = window.requestAnimationFrame(loop);
            return;
          }

          try {
            const nowMs = Date.now();
            const poses = await detector.estimatePoses(liveVideo);
            if (!trackingActiveRef.current) return;

            // v0.61.0: the patient among the people seen (lib/people/personLock.ts).
            const vw = liveVideo.videoWidth || 1, vh = liveVideo.videoHeight || 1;
            // v0.79.0: each pose's 3D points too, for the patient's build (lib/people/bodySignature.ts).
            const lock = personLockRef.current.update(
              nowMs, poses.map((p) => normalizePoseFrame(p, vw, vh).landmarks), vw / vh,
              framingCallbacks.getPrerequisiteResult().allMet,
              poses.map((p) => (p as { keypoints3D?: V3[] }).keypoints3D));
            const pr = peopleRef.current;
            // v0.125.0: the stall watchdog let the person check go (a lone patient trying, held 15 s): the patient.
            if (lock.state === "unsure" && lock.others === 0 && stallRef.current.watch.released("people")) { lock.state = "patient"; lock.asking = null; }
            if (lock.state !== pr.state) { pr.state = lock.state; pr.since = nowMs; }
            pr.others = lock.others; pr.asking = lock.asking;
            if (lock.events.includes("chosen")) pr.chosenAt = nowMs;
            if (lock.events.length) peopleLogRef.current.push(lockLine(lock));
            if (peopleLogRef.current.length > 50) peopleLogRef.current.splice(0, peopleLogRef.current.length - 50);
            // v0.146.0: only a lasting doubt pauses the reps (UNSURE_GRACE_MS); a flicker of it leaves the rep alone.
            const peopleUnsure = lock.state === "unsure" && nowMs - pr.since >= UNSURE_GRACE_MS;
            const pose = lock.index === null ? null : poses[lock.index] ?? null;
            othersRef.current = poses.filter((_, i) => i !== lock.index).map((p) => normalizePoseFrame(p, vw, vh).landmarks);
            const kp3 = (pose as { keypoints3D?: V3[] } | null)?.keypoints3D;
            world3dRef.current = { right: arm3D(kp3, "right"), left: arm3D(kp3, "left") };
            knee3dRef.current = knees3D(kp3);
            const normalized = normalizePoseFrame(
              pose,
              liveVideo.videoWidth || 1,
              liveVideo.videoHeight || 1
            );

            setFrame(normalized);

            const rawFeatures = normalized.personDetected
              ? extractMovementFeatures(normalized)
              : createEmptyFeatures();

            if (normalized.personDetected) {
              featureHistoryRef.current.push(rawFeatures);
            } else {
              featureHistoryRef.current.clear();
            }

            const smoothedFeatures = normalized.personDetected
              ? smoothMovementFeatures(featureHistoryRef.current.getAll())
              : createEmptyFeatures();

            // ── Facing the camera or side on (lib/biomechanics/flexionView.ts) ──
            // Facing the camera, arm elevation comes from the elbow's height
            // and the patient's learned arm length instead of the 2D angle.
            if (normalized.personDetected) {
              flexionViewRef.current.apply(smoothedFeatures);
              // Form checks from BlazePose's 3D estimate where it has one
              // (lib/biomechanics/world3d.ts). The replay has no 3D input,
              // so the tests exercise the 2D form path.
              applyWorld3DForm(smoothedFeatures, world3dRef.current, flexionViewRef.current.currentView(), formOf(activePrescription));
            }

            featuresRef.current = smoothedFeatures;
            setFeatures(smoothedFeatures);

            // ── Resting-baseline calibration (lib/engine/calibration.ts) ──
            // For arm exercises, sample the metric for the first few seconds
            // once the patient is in position (locked by the positioning
            // coach), not from the first frame they are seen: before that
            // they may still be walking in or sitting down. Then set start /
            // target / finish from the resting reading. Knees and
            // sit-to-stand use fixed thresholds.
            const activeMetric = activePrescription.target.metric;
            const positioned = framingCallbacks.getPrerequisiteResult().allMet;
            // v0.63.1: placed (again) -> learn the arm lengths again, from where the patient is now (run A-C6F01AAD:
            // learned while too close during the stand question, and kept).
            if (positioned && !wasPositionedRef.current) flexionViewRef.current.resetArms();
            wasPositionedRef.current = positioned;
            if (normalized.personDetected && positioned && !calibrationCompleteRef.current) {
              if (calibrationKindFor(activeMetric) === "none") {
                calibrationCompleteRef.current = true;
              } else {
                if (calibrationStartMsRef.current === null) {
                  calibrationStartMsRef.current = nowMs;
                }
                const sample = getEffectiveActiveMetricValue(smoothedFeatures, activePrescription);
                if (sample !== null) calibrationSamplesRef.current.push(sample);

                if (nowMs - calibrationStartMsRef.current >= calibrationWindowMs) {
                  calibrationCompleteRef.current = true;
                  const t = calibrateThresholds(calibrationSamplesRef.current, {
                    romAcceptableMin: (activePrescription as any).romAcceptableMin ?? null,
                    romTargetDegrees: (activePrescription as any).romTargetDegrees ?? null,
                  });
                  if (t) {
                    const keepTarget = rebasingRef.current ? activePrescription.targetThreshold : undefined;
                    applyThresholds(activePrescription, t);
                    if (keepTarget !== undefined && keepTarget !== null) activePrescription.targetThreshold = Math.max(keepTarget, t.start + 10);
                    rebasingRef.current = false;
                    calibrationBaselineRef.current = t.baseline;
                    setCalibrationBaseline(t.baseline);
                    console.log(
                      `[CALIBRATION COMPLETE] ex=${activePrescription.id}` +
                      ` | baseline=${t.baseline.toFixed(1)}° | samples=${calibrationSamplesRef.current.length}` +
                      ` | start=${t.start.toFixed(1)}° | target=${t.target.toFixed(1)}°` +
                      ` | finish=${t.finish.toFixed(1)}° | tolerance=${t.tolerance.toFixed(1)}°`
                    );
                  }
                }
              }
            }

            // ── Spike filter (lib/engine/calibration.ts) ────────────────
            // Drops single-frame pose glitches on the fields this exercise
            // reads; a change that lasts 3 frames is accepted.
            spikeFilterRef.current.apply(smoothedFeatures, activeMetric);

            // Run movement interpreter
            const output = interpretMovement(
              repStateRef.current,
              smoothedFeatures,
              activePrescription,
              {
                timestampMs: nowMs,
                personDetected: normalized.personDetected,
                balanceOk: true,
                activeMetricValue: null
              }
            );

            // Position gate (before the first rep): until the patient is
            // in position and has held still (lib/positioning), the rep
            // state machine does not move. The gate used to run AFTER this
            // update, so it never actually held anything back.
            const gateClosed =
              repStateRef.current.phase === "ready" &&
              repStateRef.current.repCount === 0 &&
              (!framingCallbacks.getPrerequisiteResult().allMet || repHoldRef.current ||
                // v0.45.1 (run A-F5D18BAB): nor until this exercise's set-up has been checked on a frame (facing
                // the camera for a side-on knee exercise), not just carried over from the last exercise.
                // (v0.125.0: unless the stall watchdog let it go.)
                (!!framingCallbacks.setupCheckedFor && framingCallbacks.setupCheckedFor() !== (activePrescription.id ?? null) && !stallRef.current.watch.released("setup")) ||
                // v0.44.2 (run A-12D1914B): nor before this exercise's resting baseline is taken. Going
                // straight on to the left arm, the default lines (start 38°) ran for 3 s against a left
                // arm resting at 42-51°: "lifting" at once, and "That's out to the side" before the intro.
                !calibrationCompleteRef.current);
            const slugNow = activePrescription.id ?? "";
            if (!seatedGuardRef.current || seatedGuardRef.current.slug !== slugNow)
              seatedGuardRef.current = { slug: slugNow, guard: new SeatedGuard(seatedOnly(slugNow)) };
            const standingNow = seatedGuardRef.current.guard.update(nowMs, smoothedFeatures.thighDrop ?? null);
            // v0.63.3 (run A-C6F01AAD): a knee exercise starts only from rest (lib/session/scanHold.ts): after the
            // reps were held (the scan, placing, a freeze), the knee must be seen bent before a rep can start; the
            // owner's knee read straight the moment the reps opened and a hold began during the scan.
            if (restFirstRef.current.slug !== slugNow) { restFirstRef.current.slug = slugNow; restFirstRef.current.rule.reset(); }
            const heldNow = !framingCallbacks.getPrerequisiteResult().allMet || repHoldRef.current ||
              (!!framingCallbacks.setupCheckedFor && framingCallbacks.setupCheckedFor() !== (activePrescription.id ?? null)) ||
              !calibrationCompleteRef.current || !!frozenRef.current || standingNow || peopleUnsure;
            const restRule = restFirstRef.current.rule.update(nowMs, heldNow, output.activeMetricValue,
              activePrescription.startThreshold, restFirstApplies(activeMetric), restRecentMs(activeMetric)) && repStateRef.current.phase === "ready";
            // v0.125.0, the stall watchdog (lib/session/stallWatch.ts): which holds are on while the patient tries.
            if (stallRef.current.slug !== slugNow) { stallRef.current.slug = slugNow; stallRef.current.watch.reset(); }
            const sw = stallRef.current.watch;
            const firstRep = repStateRef.current.phase === "ready" && repStateRef.current.repCount === 0;
            const setupOff = !!framingCallbacks.setupCheckedFor && framingCallbacks.setupCheckedFor() !== (activePrescription.id ?? null);
            const holdsNow: HoldReason[] = [];
            if (firstRep && !framingCallbacks.getPrerequisiteResult().allMet) holdsNow.push("placement");
            if (firstRep && repHoldRef.current) holdsNow.push("repHold");
            if (firstRep && setupOff) holdsNow.push("setup");
            if (firstRep && !calibrationCompleteRef.current) holdsNow.push("calibration");
            if (frozenRef.current) holdsNow.push(frozenRef.current);
            if (standingNow) holdsNow.push("standing");
            if (peopleUnsure) holdsNow.push("people");
            if (restRule) holdsNow.push("restFirst");
            // v0.167.1: a limb that isn't moving isn't trying while rest-first holds (an arm resting bent on the lap).
            const trying = output.repState.phase !== "ready" && output.repState.phase !== "complete"
              && !(restRule && restNeedsMove(activeMetric) && !restFirstRef.current.rule.moving());
            for (const ev of sw.update(nowMs, holdsNow, trying, othersRef.current.length)) coachingCallbacks.onStall?.(ev, nowMs);
            const restBlock = restRule && !sw.released("restFirst");
            if ((frozenRef.current || standingNow || peopleUnsure) && repStateRef.current.phase !== "complete") {
              output.repState = dropRepInProgress(repStateRef.current);
            } else if (gateClosed || restBlock) {
              output.repState = {
                ...repStateRef.current,
                justCompletedRep: false,
                justFailedRep: false,
                justCompletedHold: false,
                lastRepEvaluation: { outcome: "none", reason: null },
                // v0.121.0 (run A-22AEC991, the fifth): the way the arm is climbing is still followed while the reps
                // wait, so a forward raise made before they open is known as one when they do (lib/interpreter/liftPath.ts).
                abdPath: output.repState.abdPath,
              };
            }

            // v0.166.0 (docs/GRADED_REPS.md): each attempt graded; a partial one above the floor counts, and the live
            // target follows the patient between reps (lib/coaching/grade.ts). The replay does the same.
            if (!gradeRef.current || !gradeRef.current.isFor(activePrescription)) gradeRef.current = new GradeWatch(activePrescription);
            {
              const g = gradeRef.current.update(output.repState, activePrescription, output.activeMetricValue, nowMs);
              if (g.rep !== output.repState) {
                // A partial attempt counted: it's a good rep now, not the miss the interpreter saw.
                output.primaryIssue = g.rep.phase === "complete" ? "exercise_complete" : "good_rep";
                output.isComplete = g.rep.phase === "complete";
              }
              output.repState = g.rep;
              for (const ev of g.events) coachingCallbacks.onGrade?.(ev, nowMs);
            }
            repStateRef.current = output.repState;
            // v0.127.0: can't get going? Leena says why and it is recorded (lib/session/stuckExplain.ts).
            if (stuckRef.current.slug !== slugNow) { stuckRef.current.slug = slugNow; stuckRef.current.x.reset(); stuckRef.current.peak = null; }
            {
              const stillHeld = holdsNow.filter((h) => !sw.released(h));
              const v = output.activeMetricValue;
              if (!stillHeld.length && v !== null && Number.isFinite(v)) stuckRef.current.peak = Math.max(stuckRef.current.peak ?? -Infinity, v);
              const ex = stuckRef.current.x.update(nowMs, {
                tried: sw.triedTotals(), holds: stillHeld,
                judged: output.repState.justCompletedRep || output.repState.justFailedRep || !!output.repState.justCompletedHold,
                peak: stuckRef.current.peak, start: activePrescription.startThreshold, target: activePrescription.targetThreshold,
              });
              if (ex) coachingCallbacks.onStuck?.(ex, nowMs);
            }
            // v0.75.0: each attempt's peak and verdict, for the coach readout beside the angles (lib/review/coachReadout.ts).
            if (verdictRef.current.for !== activePrescription) { verdictRef.current.for = activePrescription; verdictRef.current.watch.reset(); }
            verdictRef.current.watch.update(nowMs, output.repState.phase, output.activeMetricValue, output.repState);

            // v0.71.0 (run A-8A613FCB): an arm that settles still after a rep, above the finish line, is where the
            // patient rests now; the lines move up to it, so the reps come back to "ready" (the replay does the same).
            if (restSettleRef.current.slug !== slugNow) { restSettleRef.current.slug = slugNow; restSettleRef.current.rule.reset(); }
            if (calibrationKindFor(activeMetric) === "arm" && calibrationCompleteRef.current) {
              const settled = restSettleRef.current.rule.update(nowMs, output.repState.phase, output.activeMetricValue, activePrescription);
              if (settled) { applySettled(activePrescription, settled); coachingCallbacks.onRestSettled?.(settled, nowMs); }
            }

            // v0.58.0: side bends (lib/exercises/sideBendFlow.ts): the alternating one switches side once back in
            // the middle after each attempt, and a side's target eases a little after near misses. Changes the
            // active prescription in place; the replay does the same.
            // (Every alternating exercise switches side here, the arm raise too.)
            if (isSideBend(slugNow) || isAlternating(slugNow)) {
              if (!sideBendRef.current || !sideBendRef.current.isFor(activePrescription)) sideBendRef.current = new SideBendFlow(activePrescription);
              for (const ev of sideBendRef.current.update(output.repState, activePrescription, output.activeMetricValue, smoothedFeatures, nowMs))
                coachingCallbacks.onSideBend?.(ev, nowMs);
            } else sideBendRef.current = null;
            // v0.88.0: a lift that stalls short of the target (lib/coaching/struggle.ts); may lower the target in
            // place so the rep counts at the patient's limit. The replay does the same.
            if (!struggleRef.current || !struggleRef.current.isFor(activePrescription)) struggleRef.current = new StruggleWatch(activePrescription);
            for (const ev of struggleRef.current.update(output.repState, activePrescription, output.activeMetricValue, nowMs))
              coachingCallbacks.onStruggle?.(ev, nowMs);

            // ── Recording for replay tests (lib/testing/recording.ts) ──
            // Not after the exercise is complete (its recording was sent then): the frames until the next exercise
            // started went up as a second sliver under the same slug (v0.44.2, run A-12D1914B).
            if (recordOnRef.current && prevPhaseRef.current !== "complete") {
              if (!recorderRef.current || recorderRef.current.slug !== (activePrescription.id ?? "")) {
                closeRecording();
                recorderRef.current = new Recorder({
                  app: versionLabel(), sessionId: recordCtxRef.current.sessionId, index: recordCtxRef.current.index(),
                  prescription: activePrescription, settings: settingsOf(formOf(activePrescription)), nowMs,
                  model: detectorRef.current?.kind === "multi" ? POSE_MODELS.multi : POSE_MODELS.single,
                });
              }
              const rec = recorderRef.current;
              if (rec.frameCount < MAX_REC_FRAMES) {
                rec.settings(settingsOf(formOf(activePrescription)));
                rec.frame(nowMs, normalized, world3dRef.current, {
                  positioned, repHold: repHoldRef.current, frozen: frozenRef.current !== null, people: peopleUnsure,
                }, knee3dRef.current);
                if (output.repState.justCompletedRep) rec.event(nowMs, "rep", null, output.repState.repCount);
                if (output.repState.justFailedRep) rec.event(nowMs, "fail", output.repState.lastRepEvaluation.reason ?? "unknown", output.repState.repCount);
              }
            }

            // ── v0.136.0: can the camera follow them? The same signals the recording keeps (placed, reps open, not
            // paused; a slip: the person check unsure with nobody else in view). ──
            {
              const sw = seeRef.current, slug = activePrescription.id ?? "";
              if (sw.slug !== slug) { sw.slug = slug; sw.watch.reset(sw.tune ?? undefined); sw.events = []; }
              const active = positioned && !repHoldRef.current && frozenRef.current === null && prevPhaseRef.current !== "complete";
              for (const e of sw.watch.update({ t: nowMs, active, lm: normalized.personDetected ? normalized.landmarks : null,
                slip: peopleUnsure && lock.others === 0, ...seeSpecFor(slug), brightness: sw.light }))
                sw.events.push(e);
              // v0.155.0: tries that keep not counting, with the same reps-open signal.
              const nc = noCountRef.current;
              if (nc.slug !== slug) { nc.slug = slug; nc.watch.reset(nc.tune ?? undefined); nc.events = []; }
              for (const e of nc.watch.update({ t: nowMs, active, completed: output.repState.justCompletedRep, failed: output.repState.justFailedRep,
                metric: output.activeMetricValue ?? null, target: activePrescription.targetThreshold ?? null }))
                nc.events.push(e);
            }

            const currentPhase = output.repState.phase;
            const prevPhase = prevPhaseRef.current;
            // v0.156.0: the 3D knees' highest in this try (kept until the next try starts, so the rep's log can read it).
            {
              const pk = knee3dPeakRef.current, kn = knee3dRef.current;
              if (prevPhase === "ready" && currentPhase !== "ready") { pk.right = null; pk.left = null; }
              if (currentPhase !== "ready") {
                if (kn.right !== null) pk.right = Math.max(pk.right ?? -1, kn.right);
                if (kn.left !== null) pk.left = Math.max(pk.left ?? -1, kn.left);
              }
            }

            setPhase(currentPhase);
            setRepCount(output.repState.repCount);
            setHoldRemainingMs(output.holdRemainingMs);
            setActiveMetricValue(output.activeMetricValue);
            setLastPrimaryIssue(output.primaryIssue);

            // ------------------------------------------------
            // PHASE TRANSITION EVENTS
            // Fire coaching events at key phase transitions
            // ------------------------------------------------

            // Cancel any in-flight framing evaluation the moment patient
            // starts moving — prevents stale API responses from interrupting
            // active reps with "step back" instructions mid-hold
            // (A rep can also start straight from lowering, when the patient
            // raises again before resting fully.)
            if ((prevPhase === "ready" || prevPhase === "lowering") && currentPhase === "lifting") {
              framingCallbacks.cancelPendingEval();
              // Reset peak metric tracker for this new rep
              peakMetricThisRepRef.current = null;
            }

            // Hold just started
            if (
              prevPhase !== "holding" &&
              currentPhase === "holding" &&
              activePrescription.hold.required
            ) {
              holdEnteredAtMsRef.current = nowMs;
              coachingCallbacks.onHoldStarted(
                activePrescription.hold.durationMs,
                nowMs
              );
            }

            // Hold ended — capture duration then reset entry time
            if (prevPhase === "holding" && currentPhase !== "holding") {
              lastHoldDurationMsRef.current = holdEnteredAtMsRef.current !== null
                ? nowMs - holdEnteredAtMsRef.current
                : null;
              holdEnteredAtMsRef.current = null;
            }

            // Track peak metric during lifting and holding phases
            if (currentPhase === "lifting" || currentPhase === "holding") {
              const metricNow = output.activeMetricValue;
              if (metricNow !== null && metricNow > (peakMetricThisRepRef.current ?? 0)) {
                peakMetricThisRepRef.current = metricNow;
              }
            }

            // Rep just completed
            if (output.repState.justCompletedRep) {
              console.log(
                `[REP COMPLETE] rep=${output.repState.repCount}` +
                ` | metric=${output.activeMetricValue?.toFixed(1) ?? "?"}°` +
                ` | peak=${peakMetricThisRepRef.current?.toFixed(1) ?? "?"}°` +
                ` | holdDuration=${lastHoldDurationMsRef.current ?? "?"}ms` +
                ` | finishThreshold=${activePrescription.finishThreshold.toFixed(1)}°` +
                ` | targetThreshold=${activePrescription.targetThreshold.toFixed(1)}°` +
                ` | startThreshold=${activePrescription.startThreshold.toFixed(1)}°` +
                ` | calib_baseline=${calibrationBaselineRef.current.toFixed(1)}°` +
                ` | view=${flexionViewRef.current.currentView() ?? "?"}`
              );
              coachingCallbacks.onRepCompleted(nowMs, peakMetricThisRepRef.current, lastHoldDurationMsRef.current);
            }

            // Rep just failed
            if (output.repState.justFailedRep) {
              const reason = output.repState.lastRepEvaluation.reason ?? "unknown";
              console.log(
                `[REP FAILED] reason=${reason}` +
                ` | metric=${output.activeMetricValue?.toFixed(1) ?? "?"}°` +
                ` | finishThreshold=${activePrescription.finishThreshold.toFixed(1)}°` +
                ` | targetThreshold=${activePrescription.targetThreshold.toFixed(1)}°` +
                ` | calib_baseline=${calibrationBaselineRef.current.toFixed(1)}°`
              );
              coachingCallbacks.onRepFailed(reason, nowMs);
            }

            prevPhaseRef.current = currentPhase;

            // ------------------------------------------------
            // HOLD ELAPSED CALCULATION
            // ------------------------------------------------
            const holdElapsedMs =
              holdEnteredAtMsRef.current !== null
                ? nowMs - holdEnteredAtMsRef.current
                : null;

            // ------------------------------------------------
            // THE EXERCISE'S ANGLE, FOR THE DEBUG TIMELINE
            // Streamlining step 2e: the counter's own value for the exercise's metric (output.activeMetricValue). It
            // was worked out again here from the exercise's name, and for knee straightening it read the elbow
            // angle, for sit to stand the hip's height and for side bends nothing. Only the debug timeline
            // (lib/debug/movementTimeline.ts "metric=") and the observation buffer (which doesn't read it) take it.
            // ------------------------------------------------
            const armElevation = output.activeMetricValue ?? null;

            // ------------------------------------------------
            // ABDUCTION MEASUREMENT DEBUG (fires every 30 frames)
            // Logs raw landmark positions and derived metrics to
            // diagnose 2D projection accuracy for lateral arm raise.
            // Remove once abduction metric is validated.
            // ------------------------------------------------
            if (activePrescription.id.includes("abduction") && normalized.personDetected) {
              debugFrameCountRef.current += 1;
              if (debugFrameCountRef.current % 30 === 0) {
                const lms = normalized.landmarks as Record<string, {x:number;y:number;score?:number}|undefined>;
                const ls = lms["left_shoulder"];
                const rs = lms["right_shoulder"];
                const lw = lms["left_wrist"];
                const rw = lms["right_wrist"];

                const rWristRise = rs && rw ? Math.round((rs.y - rw.y) * 1000) / 10 : null;
                const lWristRise = ls && lw ? Math.round((ls.y - lw.y) * 1000) / 10 : null;
                const rWristSpread = rs && rw ? Math.round(Math.abs(rw.x - rs.x) * 1000) / 10 : null;
                const lWristSpread = ls && lw ? Math.round(Math.abs(lw.x - ls.x) * 1000) / 10 : null;

                console.log(
                  `[ABDUCTION DEBUG] frame=${debugFrameCountRef.current} phase=${currentPhase}` +
                  ` | NEW: abdDeg(R)=${smoothedFeatures.rightShoulderAbductionDeg?.toFixed(1) ?? "null"}°` +
                  ` abdDeg(L)=${smoothedFeatures.leftShoulderAbductionDeg?.toFixed(1) ?? "null"}°` +
                  ` bilateral=${smoothedFeatures.bilateralShoulderAbductionDeg?.toFixed(1) ?? "null"}°` +
                  ` | OLD: elevDeg(R)=${smoothedFeatures.rightArmElevationDeg?.toFixed(1) ?? "null"}°` +
                  ` elevDeg(L)=${smoothedFeatures.leftArmElevationDeg?.toFixed(1) ?? "null"}°` +
                  ` | wristRise(R)=${rWristRise ?? "null"}% wristRise(L)=${lWristRise ?? "null"}%` +
                  ` | wristSpread(R)=${rWristSpread ?? "null"}% wristSpread(L)=${lWristSpread ?? "null"}%` +
                  ` | targetThresh=${activePrescription.targetThreshold.toFixed(1)}° startThresh=${activePrescription.startThreshold.toFixed(1)}°`
                );
              }
            }

            // ------------------------------------------------
            // FEED COACHING BRAIN (every frame)
            // ------------------------------------------------
            coachingCallbacks.feedFrame({
              phase: currentPhase,
              repCount: output.repState.repCount,
              holdElapsedMs,
              holdRequiredMs: activePrescription.hold.required
                ? activePrescription.hold.durationMs
                : null,
              primaryIssue: output.primaryIssue,
              armElevation,
              nowMs
            });

            // ------------------------------------------------
            // FEED FRAMING MONITOR (ready phase only)
            // ------------------------------------------------
            if (currentPhase === "ready") {
              framingCallbacks.evaluateFraming(
                normalized,
                smoothedFeatures,
                activePrescription,
                nowMs
              );
            }

            // ------------------------------------------------
            // PREREQUISITE GATE (before first rep only)
            // Hard gate: blocks ready→lifting until prerequisites
            // are met. Only applies when repCount === 0 — once
            // a session is underway, the patient has already
            // demonstrated adequate framing and the gate relaxes.
            // Between reps (repCount > 0) framing issues are
            // advisory only — shown visually, never blocking.
            // ------------------------------------------------
            // Also mid-exercise while reps are paused for repositioning (the
            // patient moved too close or out of the picture), so the
            // positioning coach guides them back; not while they are away.
            if (currentPhase === "ready" && (output.repState.repCount === 0 || frozenRef.current === "reposition")) {
              const prereq = framingCallbacks.getPrerequisiteResult();
              if (!prereq.allMet && prereq.failures.length > 0) {
                // v0.51.0 (S3 step 3): what to say while this gate holds is the Situation Playbook's placement
                // ladder (lib/playbook/playbook.ts `not_placed` / `question`, carried out in SessionRunner). This gate
                // only blocks, and says it does (`gateHeldAt`), so the ladder speaks exactly while it holds.
                gateHeldAtRef.current = Date.now();

                // Block interpretMovement this frame only
                // Jump to readiness/observation panel below
                const readiness = readinessEvaluator(normalized, smoothedFeatures, activePrescription);
                setLiveObservation({
                  visibilityLines: buildVisibilityLines(normalized, readiness.message, readiness.ready),
                  movementLines: buildMovementLines(activePrescription, currentPhase, smoothedFeatures, 0, null, "prerequisites_not_met", null)
                });
                if (trackingActiveRef.current) rafRef.current = window.requestAnimationFrame(loop);
                return;
              }
            }

            // ------------------------------------------------
            // READINESS FOR LIVE OBSERVATION PANEL
            // ------------------------------------------------
            const readiness = readinessEvaluator(
              normalized,
              smoothedFeatures,
              activePrescription
            );

            setLiveObservation({
              visibilityLines: buildVisibilityLines(
                normalized,
                readiness.message,
                readiness.ready
              ),
              movementLines: buildMovementLines(
                activePrescription,
                currentPhase,
                smoothedFeatures,
                output.repState.repCount,
                output.holdRemainingMs,
                output.primaryIssue,
                output.activeMetricValue
              )
            });

            // ------------------------------------------------
            // EXERCISE COMPLETE
            // ------------------------------------------------
            if (output.isComplete && !exerciseCompleteFiredRef.current) {
              exerciseCompleteFiredRef.current = true;
              onExerciseComplete();
            }
          } catch (error) {
            if (!trackingActiveRef.current) return;

            const message =
              error instanceof Error ? error.message : String(error);

            if (
              message.toLowerCase().includes("aborted") ||
              message.toLowerCase().includes("abort")
            ) {
              if (trackingActiveRef.current) {
                rafRef.current = window.requestAnimationFrame(loop);
              }
              return;
            }

            setEngineStatus("error");
            setEngineError(message || "Pose estimation failed.");
            return;
          }

          if (trackingActiveRef.current) {
            rafRef.current = window.requestAnimationFrame(loop);
          }
        };

        if (rafRef.current !== null) {
          cancelAnimationFrame(rafRef.current);
        }

        rafRef.current = window.requestAnimationFrame(loop);
      } catch (error) {
        trackingActiveRef.current = false;
        setEngineStatus("error");
        setEngineError(
          error instanceof Error
            ? error.message
            : "Could not initialize pose detector."
        );
      }
    },
    [resetTrackingState]
  );

  return {
    /** Facing the camera or side on, as the arm measurement judges it (null until seen). */
    getFacingView: () => flexionViewRef.current.currentView(),
    /** v0.51.0: the prerequisite gate is holding the reps now (it held within the last 250 ms). */
    gateHolding: () => Date.now() - gateHeldAtRef.current < 250,
    /** EXPERIMENT: the arm from BlazePose keypoints3D (logged only). */
    getWorld3D: () => world3dRef.current,
    /** v0.156.0: the 3D knee angles now, and their highest in the latest try. */
    getKnee3D: () => knee3dRef.current,
    getKnee3DPeak: () => knee3dPeakRef.current,
    /** The latest features (use this outside renders, not `features`). */
    getFeatures: () => featuresRef.current,
    /** v0.75.0: the rep counter now and the last verdict with its peak (the coach readout beside the angles). */
    getCoachState: () => ({ rep: repStateRef.current, last: verdictRef.current.for ? verdictRef.current.watch.last : null }),
    /** The resting baseline has been taken for this exercise (thresholds are set). */
    isCalibrated: () => calibrationCompleteRef.current,
    /** v0.55.0: take the resting position again (the patient moved, sat or stood, or came back). Between reps only;
     *  the reps wait until it is taken (the gate's `!calibrated`). False when there is nothing to take again (fixed
     *  thresholds, or not yet calibrated). */
    // v0.71.0: `force` starts it again even while it is being taken (the calibration's rest step: the patient moved).
    // v0.73.1 (run A-CE8C439D): `keepArms` keeps the learned arm lengths. The calibration's rest step started again
    // each time the arms moved, and relearning the lengths each time shifted the reading (49° to 44°), which counted as
    // moving again: the arms never read as still.
    recalibrate: (force = false, keepArms = false): boolean => {
      const p = getPrescriptionRef.current();
      if ((!force && !calibrationCompleteRef.current) || !p || calibrationKindFor(p.target.metric) === "none") return false;
      calibrationSamplesRef.current = [];
      calibrationStartMsRef.current = null;
      calibrationCompleteRef.current = false;
      rebasingRef.current = true;
      if (!keepArms) flexionViewRef.current.resetArms(); // v0.63.1: the arm lengths too, from where they are now
      return true;
    },
    /** Hold the rep counter before the first rep (the range check). */
    setRepHold: (on: boolean) => { repHoldRef.current = on; },
    /** v0.63.3: how long a knee exercise has waited for the leg to be seen resting since the reps opened (null: not waiting). */
    restWaitingMs: () => restFirstRef.current.rule.waitingMs(Date.now()),
    /** Record each exercise for replay tests; `index` gives the exercise's place in the run. */
    setRecording: (on: boolean, ctx?: { sessionId: string | null; index: () => number }) => {
      recordOnRef.current = on;
      if (ctx) recordCtxRef.current = ctx;
    },
    /** The finished recordings (and the current one, closed), handed over once. */
    takeRecordings: (): Recording[] => {
      closeRecording();
      const out = recordingsRef.current;
      recordingsRef.current = [];
      return out;
    },
    /** Stop reps (any phase) while the patient is away or being repositioned. */
    setFrozen: (why: null | "away" | "reposition" | "scan" | "safety" | "breather") => { frozenRef.current = why; },
    /** v0.88.0: the struggle watch for the exercise under way (straining now, struggles so far, an eased rep pending). */
    struggle: () => struggleRef.current,
    grade: () => gradeRef.current,
    /** v0.61.0: track several people (MediaPipe's Pose Landmarker) and follow only the patient; read when tracking
     *  starts (Coach Lab `multiPerson`). Off: the single-person detector, with the person lock as a jump guard. */
    setMultiPerson: (on: boolean) => { multiPersonRef.current = on; },
    /** The person lock now: free (before placement), patient, unsure (reps frozen), none; others in view; since when;
     *  v0.79.0: whether Leena is asking for a raised hand, and when a raised hand last chose the patient. */
    people: () => ({ ...peopleRef.current }),
    /** The other people seen in the last frame (body points), for pixelating their faces in Leena's look. */
    otherPeople: (): PoseLandmarksMap[] => othersRef.current,
    /** PEOPLE log lines since the last call. */
    takePeopleLog: (): string[] => peopleLogRef.current.splice(0),
    /** A new session: forget the locked patient. */
    /** v0.123.2: a change of position: the patient's build is learned again there (lib/people/personLock.ts). */
    newPosition: () => { personLockRef.current.newPosition(); seeRef.current.watch.newPosition(); },
    /** v0.173.1: the exercise changes posture (sit to stand): the people check doesn't judge by build. */
    setPostureMoves: (on: boolean) => personLockRef.current.setPostureMoves(on),
    /** v0.136.0: trouble seeing the patient (lib/session/seeWatch.ts): the events since the last call. */
    takeSeeEvents: (): SeeEvent[] => seeRef.current.events.splice(0),
    /** v0.155.0: tries that keep not counting (lib/session/noCountWatch.ts): the events since the last call. */
    takeNoCountEvents: (): NoCountEvent[] => noCountRef.current.events.splice(0),
    setNoCountTune: (t: Partial<NoCountTune>) => { noCountRef.current.tune = t; },
    /** v0.136.0: the picture's brightness now (0-255), for the "turn on a light" tip. */
    setSeeLight: (b: number | null) => { seeRef.current.light = b; },
    /** v0.136.0: the Coach Lab's tip and skip timings; from the next exercise (or `restart`). */
    setSeeTune: (t: Partial<SeeTune>) => { seeRef.current.tune = t; },
    /** v0.136.0: watch the exercise under way afresh (a retry at the end of the session). */
    resetSee: () => { const sw = seeRef.current; sw.watch.reset(sw.tune ?? undefined); sw.events = [];
      const nc = noCountRef.current; nc.watch.reset(nc.tune ?? undefined); nc.events = []; },
    /** v0.136.0: seconds the camera couldn't follow the patient in this exercise so far. */
    seeLostMs: () => seeRef.current.watch.lost,
    /** v0.126.0: this exercise's health line (lib/session/stallWatch.ts healthLine), or null. */
    healthLine: () => healthLine(stallRef.current.watch.totals(), stallRef.current.watch.triedTotals()),
    resetPeople: () => { personLockRef.current.reset(); peopleRef.current = { state: "none", others: 0, since: 0, asking: null, chosenAt: 0 }; },
    /** v0.53.2: the patient is standing in an exercise that must be done seated (reps stand still meanwhile). */
    standingInSeated: () => seatedGuardRef.current?.guard.now ?? false,
    /** The learned upper-arm length in torso lengths (front-view flexion), or null. */
    getArmLength: (side: "right" | "left") => flexionViewRef.current.armLength(side),
    // State
    engineStatus,
    engineError,
    frame,
    features,
    phase,
    repCount,
    holdRemainingMs,
    activeMetricValue,
    lastPrimaryIssue,
    liveObservation,
    // Calibrated resting baseline (degrees) as state — triggers re-render when set
    calibrationBaseline,
    // Also expose as ref — rAF loop reads .current synchronously without waiting for re-render
    calibrationBaselineRef,

    // Actions
    startLoop,
    stopLoop,
    resetTrackingState
  };
}
