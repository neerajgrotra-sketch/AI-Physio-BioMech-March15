"use client";

// ============================================================
// components/session/SessionRunner.tsx
// ============================================================

import { bendArmOk, armUpLine } from "@/lib/exercises/bendArm";
import { stallLine, type StallEvent } from "@/lib/session/stallWatch";
import { ResumeGate, RESUME_LINE, RESUME_KEY } from "@/lib/session/resumeGate";
import { easeLine, liveEaseLine, switchLine, moveOnLine, armEaseLine, ARM_FLOOR, SIDE_BEND_LINES, isSideBend, type SideBendEvent } from "@/lib/exercises/sideBendFlow";
import { uprightOk } from "@/lib/interpreter/upright";
import { gradeFromCoach, type GradeEvent } from "@/lib/coaching/grade";
import { GradeWords, gradeMoveOf, GRADE_LINES } from "@/lib/coaching/gradeWords";
import { tuneOf, breatherLine, AGAIN_LINES, EASED_LINES, fewerLine, MOVE_ON_LINE, STRUGGLE_LINES, moveOf, type StruggleEvent } from "@/lib/coaching/struggle";
import { CAPTURE_BAR_PX, CaptureBanner, CaptureCheck, type VideoUi } from "@/components/session/CaptureOverlay";
import { scriptAttempts, type CaptureInfo } from "@/lib/library/captureScripts";
import { CaptureVideo, uploadCaptureVideo, uploadTherapyVideo, videoSupported } from "@/lib/session/videoCapture";
import { MAX_THERAPY_SECONDS, filming as therapyFilming } from "@/lib/video/therapyVideo";
import { GuideTrack, tracksFor, VoiceTrack } from "@/lib/replay/sessionTrack";
import { endReason, END_WORDS, type EndReason } from "@/lib/library/captureVideo";
import React, {
  useEffect,
  useRef,
  useState,
  useMemo,
  useCallback
} from "react";

import PositionGuideOverlay, { POSITION_ICON, POSITION_COLOR } from "@/components/session/PositionGuideOverlay";
import { positioningSteps } from "@/lib/positioning/positioningSteps";
import { drawArmLabel, drawReachGuide, reachLineY, handTargetPoint, drawHandTarget, handOffset, medianOffset, targetFromOffset } from "@/lib/pose/reachGuide";
import { drawExampleCard } from "@/lib/pose/exampleCard";
import { PeakHold, FAR_ARM_HOLD_MS, FAR_CURL_DEG, farElbowFlexion, farCurlHeld, FarLegWatch, KNEE_RAISE_UP_DEG, KNEE_RAISE_DOWN_DEG, hipFlex, OneLegWatch } from "@/lib/coaching/peakHold";
import { coachChecks } from "@/lib/coaching/limbChecks";
import { RepCoach, pathAgainLine, wrongArmLines, wrongArmMirrorLine, wrongCurlLine, wrongKneeLine, wrongLegLines, wrongWayLines, SIT_DOWN_LINE } from "@/lib/coaching/repCoach";
import { bothKnees } from "@/lib/biomechanics/legReach";
import { guideFrame, guideOf, guideYaw, type GuideFrameIn } from "@/lib/session/guideFrame";
import { guidePhase } from "@/lib/session/guidePhase";
import { HandsCutWatch } from "@/lib/positioning/handsCut";
import { SessionFlow } from "@/lib/conductor/flow";
import { DemoNarrator } from "@/lib/coaching/demoNarrator";
import { PresenceTracker, seenInFrame } from "@/lib/session/presence";
import { movementOf, ruleFor, reachOf, sideOf } from "@/lib/exercises/rulebook";
import { crossScore } from "@/lib/exercises/movements/elbowToKnee";
import { ScanPlan, planFor, reachChecksFor, scanGroupOf, scanKeyOf, type ReachPlan, type ScanGroup } from "@/lib/session/scanPlan";
import { SetupWatch, readBody, recheckLines, type Change } from "@/lib/session/setupWatch";
import { MemoryRecorder, briefFromMemory, fallbackRefs, knownScene, memoryLines, roomFrom, stationKey, type SetupMemory } from "@/lib/setup/setupMemory";
import { makeSetupPlan, setupPlanLines, stationsOf } from "@/lib/setup/setupPlan";
import { StuckWatch, stuckMove, kindOfKey, stuckLine, stuckCheckOpen, CAUSE_WORDS } from "@/lib/setup/stuck";
import { VisionWatch, sayFor, contradicts, noteLine, lookText, poseAgrees, poseLine, type IssueKind, type LookRecord, type LookTrigger } from "@/lib/vision/look";
import { grabFrame } from "@/lib/vision/frameGrab";
import { STANDING_EXERCISES } from "@/lib/patient/mobility";
import { armLine, restLine, changeLine as learnedChangeLine, type Learned, type LearnedKind } from "@/lib/session/learned";
import { changeLine as stationChangeLine, changesPosition, CHANGE_LINES } from "@/lib/plan/sessionPlan";
import { calibrationKindFor } from "@/lib/engine/calibration";
import type { ExercisePrescription } from "@/lib/types/exercise";
import { REST_FIRST_ARM_LINE, REST_FIRST_LINE, REST_FIRST_SAY_MS, SCAN_STILL_AGAIN_LINE, SCAN_STILL_LINE, restFirstApplies, restFirstLine } from "@/lib/session/scanHold";
import { SCAN_AGAIN_LINE, SCAN_DONE_LINE, SCAN_START_LINE, ScanQuality, lightingOf, scanLine, type ScanSummary } from "@/lib/session/scanQuality";
import { SCAN, ScanGoal } from "@/lib/conductor/goals/scan";
import { PROBLEM_WORDS, SetupCheckGoal } from "@/lib/conductor/goals/setupCheck";
import { announceLine } from "@/lib/coaching/announce";
import { BackWatch } from "@/lib/session/backWatch";
import { StartBudget, type HoldKind } from "@/lib/conductor/startBudget";
import { FALL, FALL_LINES, FallGoal } from "@/lib/conductor/goals/fall";
import { STOP, STOP_LINES, STOP_TELL_LINE, StopGoal, type StopChoice } from "@/lib/conductor/goals/stop";
import { FallWatch, fallLine } from "@/lib/safety/fallWatch";
import { StopSignalWatch } from "@/lib/safety/stopSignal";
import FallCheckCard from "@/components/session/FallCheckCard";
import StopCheckCard from "@/components/session/StopCheckCard";
import { EMPTY_SAMPLE } from "@/lib/conductor/state";
import { ReachCheck, AngleBias, STEADY_MS, HOLD_MS, REACH_TIMED_LINES, reachLines } from "@/lib/session/reachCheck";
import { Conductor } from "@/lib/conductor/conductor";
import { CalibrateGoal } from "@/lib/conductor/goals/calibrate";
import { OpeningGoal, PLACED_LINE, RESUME_LINE as OPENING_RESUME_LINE } from "@/lib/conductor/goals/opening";
import { ReentryGoal, NOBODY_LINE, NOBODY_RETRY } from "@/lib/conductor/goals/reentry";
import { SetVoice, setEventLine, repCueOf, DEFAULT_SOURCE, ANY_PHASE, type RepPhase, type SetKind } from "@/lib/conductor/setVoice";
import { bindSetVoice, sayInSet } from "@/lib/voice/setChannel";
import { skipLine, retryLine, SPACE_LINE, type SeeEvent } from "@/lib/session/seeWatch";
import { closingLine } from "@/lib/session/closing";
import { noCountSkipLine, noCountRetryLine, type NoCountEvent } from "@/lib/session/noCountWatch";
import { stuckRecord, type Explain } from "@/lib/session/stuckExplain";
import type { SessionState } from "@/lib/conductor/state";
import { PostureLatch } from "@/lib/pose/postureLatch";
import { demoClock, BETWEEN_REPS_REST_S, DEMO_CYCLE_S } from "@/lib/pose/ghostAnimator";
import { demoDue } from "@/lib/coaching/demoRule";
import { getEffectiveActiveMetricValue, pathSidewaysNow, abdFrontNow, planeLimitFor } from "@/lib/interpreter/movementInterpreter";
import { makeForm, formOf, sidewaysAtTop, repLines, linesWords, type ArmRefs, type RepLines } from "@/lib/interpreter/formSettings";
import { isGoodRep } from "@/lib/coaching/repCount";
import { pathLimit } from "@/lib/interpreter/liftPath";
import { oppositeOf, reachSampleOf } from "@/lib/session/reachSample";
import { checkFrom, checkLines, type CalibrationCheck, type CheckLook } from "@/lib/session/calibrationRecord";
import type { Settled } from "@/lib/engine/restSettle";
import { versionLabel, APP_VERSION, APP_COMMIT, APP_BRANCH } from "@/lib/app/version";
import { assignmentCode } from "@/lib/app/assignment";
import { exerciseSeconds } from "@/lib/app/sessionDuration";
import { liftCaption, targetPhrase, heightPhrase } from "@/lib/coaching/plainHeight";
import { resumePlan, whenWords, awayState, type AwayState, type SessionProgress } from "@/lib/session/resume";
import { resolveCoachSettings, orbitYaw, guideFigure } from "@/lib/coach/coachSettings";
import { specLine } from "@/lib/coach/coachingSpec";
import { planLine, type SavedPlan } from "@/lib/coach/exercisePlan";
import { PlanTracker, VERDICT_WORDS } from "@/lib/coach/planTrack";
import type { PlanBuilt } from "@/lib/coach/planCycle";
import { effectiveTolerances } from "@/lib/coach/patientTolerances";
import CameraViewport, {
  type CameraViewportHandle
} from "@/components/camera/CameraViewport";
import PoseCanvasOverlay from "@/components/camera/PoseCanvasOverlay";
import AngleOverlay from "@/components/session/AngleOverlay";
import AngleCheck from "@/components/session/AngleCheck";
import BodyScanOverlay, { SCAN_MS } from "@/components/session/BodyScanOverlay";
type Feedback = "great" | "okay" | "hard";
import QuestionnaireOverlay from "@/components/session/QuestionnaireOverlay";
import { feelingOf, answerWords, QUESTIONS, OVERALL_SPOKEN, type Questionnaire } from "@/lib/session/questionnaire";
/** v0.162.1: a side bend within this many degrees of upright counts as at rest for the set-up watch. */
const UPRIGHT_DEG = 8;
const THUMBS_DOWN_LINE = "Thank you for being honest. I'll look back at today's session to see what I can do better, and your physio will see what you said.";
import PatientProfileSelector from "@/components/session/PatientProfileSelector";

import { useSessionLibrary } from "@/components/providers/SessionLibraryProvider";
import { ACTIVE_EXERCISE_LIBRARY } from "@/lib/exercises/exerciseLibrary";
import { evaluateReadiness } from "@/lib/engine/readinessEngine";

import {
  useSessionQueue,
  buildQueueFromSessions,
  inferSessionGoal,
  formatDurationRange,
  type QueueItem
} from "@/lib/session/useSessionQueue";

import {
  useInferenceLoop,
  createEmptyFeatures
} from "@/lib/session/useInferenceLoop";

import { useFramingIntelligence, type PositionGuide } from "@/lib/framing/useFramingIntelligence";
import { useCoachingBrain } from "@/lib/coaching/useCoachingBrain";
import { usePatientContext } from "@/lib/patient/usePatientContext";
import { createDefaultPatientProfile } from "@/lib/patient/patientTypes";
import { getBodyFrame } from "@/lib/pose/bodyFrame";
import { drawLive, drawHoldRing } from "@/lib/pose/ghostRenderer";
import { poseFrameToLandmarkArray, mirrorLandmarks } from "@/lib/pose/poseFrameBridge";
import { getGhostConfig } from "@/lib/pose/ghostConfig";
import { computeGhostAnim } from "@/lib/pose/ghostAnimator";
import { dispatchGhostDraw } from "@/lib/pose/ghostDrawers";

import type { PatientProfile } from "@/lib/patient/patientTypes";
import MovementTimelinePanel from "@/components/debug/MovementTimelinePanel";
import { positionSetupFor, HANDS_CUT_LINE } from "@/lib/positioning/positionCoach";
import { askLines, LINES as STAND_LINES } from "@/lib/session/standInvite";
import { repeatFact } from "@/lib/session/repeats";
import { buildHistory, historyFacts, isPersonalBest, welcomeLine, type PastSession } from "@/lib/patient/history";
import { buttonSide, standAsk, supportLine } from "@/lib/patient/mobility";
import CoachAvatar, { LeenaCanvas } from "@/components/session/CoachAvatar";
import { achievementOf, pickCelebration } from "@/lib/coach/celebrations";
import { playCelebration, preloadCelebrations, stopCelebration } from "@/lib/voice/celebrate";
import { COACH, COACH_NAME, VARIANTS, blinkAt, cheerAt, noAt, openerFor, setCoach, setGuideFromMoves } from "@/lib/coach/leena";
import { Nudger } from "@/lib/coach/nudge";
import { applyTuning } from "@/lib/coach/tuning";
import { demoHeldByMovement } from "@/lib/coaching/demoHold";
import { setFullBody } from "@/lib/positioning/positionCoach";
import { cameraWords, fallbackGreeting, greetingOk, greetingPrompt, openingPoint } from "@/lib/coach/opening";
import { voice, primeAudio, mouthLevel, setVoiceRate, setNaturalVoice, setVoiceSession, preloadLines, setNaturalLog, resetVariety, setVoiceGender, setVoiceLibrary, loadVoiceLibrary } from "@/lib/voice/voice";
import { allVariantLines } from "@/lib/voice/lineVariants";
import type { VoiceStage } from "@/lib/voice/director";
import { SessionLedger, NOTE_ASK } from "@/lib/coaching/sessionLedger";
import { BrainGate } from "@/lib/brain/gate";
import { viewText, type BrainView } from "@/lib/brain/view";
import type { BrainDecision, ExerciseLimits } from "@/lib/brain/guardrails";
import { ceilingReading, HIGH_ENOUGH_LINES, overCeiling } from "@/lib/brief/precautions";
import { hearingTip, rateFactor } from "@/lib/brief/communication";
import { eventLine, mayCoach, Playbook, summaryLine } from "@/lib/playbook/playbook";
import { placementLine } from "@/lib/playbook/placementLines";
import { peopleLine, CHOSEN_LINE } from "@/lib/people/personLock";
import { situationsOf, type Situation } from "@/lib/brain/situations";
import { setCoachContext } from "@/lib/coaching/useCoachingBrain";
import { uploadRecording } from "@/lib/session/recordingUpload";
import { encodePatientSummary, headline, patientPrompt, patientSummary, type SummaryInput } from "@/lib/session/patientSummary";
import { keepLog } from "@/lib/debug/logKeep";
import { buildSetupReport, entriesFromLog, type SetupReport } from "@/lib/session/setupReport";
import { SetupReportCard } from "@/components/session/SetupReportCard";
import {
  recordSnapshot,
  recordRepCompleted,
  recordRepFailed,
  recordHoldStarted,
  recordMessage,
  recordExerciseStart,
  recordExerciseComplete
} from "@/lib/debug/movementTimeline";

// ============================================================
// DEBUG LOG
// ============================================================

type LogLevel = "info" | "success" | "warning" | "error" | "api_out" | "api_in" | "FRAMING_VOICE" | "FRAMING_SNAP";

type DebugLogEntry = {
  id: string;
  timestamp: string;
  level: LogLevel;
  category: string;
  message: string;
  detail?: string;
};

let globalDebugLog: DebugLogEntry[] = [];
let globalSetDebugLog: React.Dispatch<React.SetStateAction<DebugLogEntry[]>> | null = null;

function writeDebugLog(level: LogLevel, category: string, message: string, detail?: string) {
  const entry: DebugLogEntry = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toLocaleTimeString("en-CA", {
      hour: "2-digit", minute: "2-digit", second: "2-digit", fractionalSecondDigits: 2
    }),
    level, category, message, detail
  };
  // The noisy kinds keep their newest 2,000, the rest their newest 3,000 (keepLog, v0.87.2: a flat 1,500 lost the start).
  globalDebugLog = keepLog([entry, ...globalDebugLog]);
  if (globalSetDebugLog) globalSetDebugLog([...globalDebugLog]);
}

/** v0.116.0: the coach's set-up report from this session's log (null if it can't be built). */
function safeSetupReport(): SetupReport | null {
  try { return buildSetupReport(entriesFromLog(globalDebugLog), COACH.name, COACH.gender === "male"); }
  catch { return null; }
}

let fetchPatched = false;
// The session every AI call on this page is for (v0.44.3): added to /api/coach bodies that don't carry one, so the
// server logs their tokens and cost against the session (ai_usage).
let aiSessionId: string | null = null;

function patchFetch() {
  if (fetchPatched || typeof window === "undefined") return;
  fetchPatched = true;
  const originalFetch = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input.toString();
    if (url.includes("/api/coach")) {
      if (aiSessionId && typeof init?.body === "string") {
        try {
          const b = JSON.parse(init.body);
          if (b && typeof b === "object" && !b.sessionId) init = { ...init, body: JSON.stringify({ ...b, sessionId: aiSessionId }) };
        } catch { /* not JSON: leave it */ }
      }
      let promptSnippet = "";
      try {
        const body = JSON.parse((init?.body as string) ?? "{}");
        promptSnippet = (body.prompt ?? body.messages?.[0]?.content ?? "").slice(0, 200);
      } catch { promptSnippet = "(could not parse)"; }
      writeDebugLog("api_out", "API", "POST /api/coach →", promptSnippet + (promptSnippet.length >= 200 ? "…" : ""));
      try {
        const response = await originalFetch(input, init);
        const cloned = response.clone();
        cloned.json().then((data) => {
          if (data.error) {
            writeDebugLog("error", "API", `Error: ${data.error}`, data.detail ?? "");
          } else {
            const text = (data.text ?? "").slice(0, 300);
            writeDebugLog("api_in", "API", `← Response received${data.ms ? ` (${data.ms} ms, ${data.model ?? "?"})` : ""}`, text);
          }
        }).catch(() => writeDebugLog("error", "API", "Could not parse response"));
        return response;
      } catch (error) {
        writeDebugLog("error", "API", "Fetch failed", error instanceof Error ? error.message : String(error));
        throw error;
      }
    }
    return originalFetch(input, init);
  };
}

// Copy text to clipboard helper
function copyToClipboard(text: string) {
  navigator.clipboard.writeText(text).catch(() => {
    // fallback
    const el = document.createElement("textarea");
    el.value = text;
    document.body.appendChild(el);
    el.select();
    document.execCommand("copy");
    document.body.removeChild(el);
  });
}

// ============================================================
// SESSION TIMER HOOK
// ============================================================

function useSessionTimer(running: boolean) {
  const [elapsedMs, setElapsedMs] = useState(0);
  const startTimeRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    if (running) {
      startTimeRef.current = Date.now() - elapsedMs;
      const tick = () => {
        if (startTimeRef.current !== null) {
          setElapsedMs(Date.now() - startTimeRef.current);
        }
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
    } else {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    }
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, [running]);

  // Reset when session stops
  useEffect(() => {
    if (!running) {
      setElapsedMs(0);
      startTimeRef.current = null;
    }
  }, [running]);

  const formatted = useMemo(() => {
    const totalSec = Math.floor(elapsedMs / 1000);
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }, [elapsedMs]);

  return formatted;
}

// ============================================================
// HELPERS
// ============================================================

function formatPhase(phase: string): string {
  const labels: Record<string, string> = {
    lifting: "Lift", holding: "Hold", lowering: "Lower", ready: "Ready", complete: "Complete"
  };
  return labels[phase] ?? "Tracking";
}

// Lines nearly every session says, fetched ahead for the natural voice (v0.20.0).
const COMMON_LINES = [
  "That's it. Hold still for a moment.", "Perfect — I can see you clearly. Let's begin.", PLACED_LINE, OPENING_RESUME_LINE, NOBODY_LINE, NOBODY_RETRY, HANDS_CUT_LINE, "Step into view of the camera.",
  "Hold it there.", "And again.", "Good form on the first one.", "Halfway there.", "One more.", "That's all of them. Well done.",
  "And down, slowly.", "A little higher.", "Keep your arm straight.", "Straighten it a little more.", "And lower it slowly.",
  "Turn sideways, so your right side faces the screen.", "Turn sideways, so your left side faces the screen.", "Turn to face the screen.",
  "Hold… 2… 1.", "Hold… 3… 2… 1.", "Hold… 4… 3… 2… 1.", "Hold… 5… 4… 3… 2… 1.", "2… 1.", "3… 2… 1.", "4… 3… 2… 1.", "5… 4… 3… 2… 1.",
  ...FALL_LINES, // v0.82.0: ready before they are needed
  ...STOP_LINES, STOP_TELL_LINE, // v0.83.0
  ...QUESTIONS.map((q) => q.spoken), "Thank you! Your physio will see your answers.", // v0.92.0: the after-session questions
  OVERALL_SPOKEN, THUMBS_DOWN_LINE, // v0.93.0
  "Thank you for telling me. Your physio will see your answers and can adjust things for you.", "That's okay. Thank you for today.",
];

function getExerciseRequirement(id: string | undefined): string {
  switch (id) {
    case "shoulder_flexion_right":     return "Raise your right arm forward and up. Hold at the target position, then lower slowly.";
    case "shoulder_flexion_left":      return "Raise your left arm forward and up. Hold at the target position, then lower slowly.";
    case "shoulder_flexion_bilateral": return "Raise both arms forward and up together. Hold at the target, then lower slowly.";
    case "shoulder_flexion_alternating": return "Raise your right arm forward and up, hold, and lower it. Then your left arm. Right and left in turn.";
    // The height is said from the actual target elsewhere (heightPhrase): "level with your shoulder"
    // was wrong for the 100° target (v0.18.0).
    case "shoulder_abduction_right":   return "Raise your right arm out to the side, elbow straight. Hold at the target, then lower slowly.";
    case "shoulder_abduction_left":    return "Raise your left arm out to the side, elbow straight. Hold at the target, then lower slowly.";
    case "shoulder_abduction_bilateral": return "Raise both arms out to the sides, elbows straight. Hold at the target, then lower slowly.";
    case "sit_to_stand":               return "Rise to standing fully, hold briefly at full extension, then sit back down with control.";
    case "knee_extension_right":       return "Seated: straighten your right knee fully, hold at full extension, then lower slowly.";
    case "knee_extension_left":        return "Seated: straighten your left knee fully, hold at full extension, then lower slowly.";
    case "knee_extension_bilateral":   return "Seated: straighten both knees together, hold at full extension, then lower slowly.";
    case "standing_side_bend_left":    return "Reach your right arm up and lean over to your left. Hold, then come back up slowly.";
    case "standing_side_bend_right":   return "Reach your left arm up and lean over to your right. Hold, then come back up slowly.";
    case "standing_side_bend_alternating": return "Lean over to your left, hold, and come back up. Then to your right. Left and right in turn.";
    // Step 5: a movement's own words (its file's `words`).
    default: { const w = ruleFor(id)?.words; return w && id ? w.requirement(sideOf(id) ?? "right") : "Perform the exercise with slow, controlled movement."; }
  }
}

function getPositionRequirement(id: string | undefined): string {
  switch (id) {
    case "sit_to_stand": return "Start seated. Rise to full standing, then sit back down with control.";
    case "knee_extension_right": return "Remain seated throughout. Keep your hips level.";
    case "shoulder_flexion_right":
    case "shoulder_flexion_left":
    case "shoulder_flexion_bilateral":
    case "shoulder_flexion_alternating": return "Remain upright. Seated or standing is fine.";
    case "shoulder_abduction_right":
    case "shoulder_abduction_left":
    case "shoulder_abduction_bilateral": return "Face the camera directly. Seated or standing is fine.";
    case "standing_side_bend_left":
    case "standing_side_bend_right":
    case "standing_side_bend_alternating": return "Face the camera. Stand, or sit up tall. Keep your hips still.";
    default: return ruleFor(id)?.words?.position ?? "Remain upright and centered in view.";
  }
}

const LOG_COLORS: Record<LogLevel, { bg: string; color: string; label: string }> = {
  info:    { bg: "rgba(124,198,255,0.08)", color: "#7cc6ff", label: "INFO" },
  success: { bg: "rgba(100,220,150,0.08)", color: "#9be7b0", label: "OK" },
  warning: { bg: "rgba(255,200,80,0.08)",  color: "#ffcc80", label: "WARN" },
  error:   { bg: "rgba(255,100,100,0.08)", color: "#ff8f8f", label: "ERR" },
  api_out: { bg: "rgba(180,130,255,0.08)", color: "#c4a0ff", label: "OUT" },
  api_in:        { bg: "rgba(100,220,200,0.08)", color: "#6ee7d4",  label: "IN"     },
  FRAMING_VOICE: { bg: "rgba(210,153,34,0.10)",  color: "#ffcc80",  label: "FRAME" },
  FRAMING_SNAP:  { bg: "rgba(108,99,255,0.10)",   color: "#a78bfa",  label: "FRAME" }
};

// ============================================================
// REST SCREEN OVERLAY
// ============================================================
// Shown between protocol blocks. Counts down and auto-advances.

/** v0.44.6: quiet this long (longer than the voice's gap between lines) before the first demonstration starts. */
const DEMO_QUIET_MS = 600;

function RestScreenOverlay({ restMs, onDone, label }: { restMs: number; onDone: () => void; label?: string }) {
  const [remaining, setRemaining] = useState(Math.ceil(restMs / 1000));
  // v0.44.6 (the owner, run A-6F600ED1: the countdown stayed on 15): `onDone` is a new function on every render of the
  // session screen, which re-renders many times a second, so an effect keyed on it restarted its 1 s timer each time
  // and never fired. The countdown now runs from a fixed end time, and onDone is read from a ref.
  const doneRef = useRef(onDone);
  doneRef.current = onDone;
  useEffect(() => {
    const end = Date.now() + restMs;
    let fired = false;
    const id = window.setInterval(() => {
      const left = Math.max(0, Math.ceil((end - Date.now()) / 1000));
      setRemaining(left);
      if (left <= 0 && !fired) { fired = true; window.clearInterval(id); doneRef.current(); }
    }, 250);
    return () => window.clearInterval(id);
  }, [restMs]);

  const pct = Math.max(0, remaining / Math.ceil(restMs / 1000));

  return (
    <div style={{
      position: "fixed", inset: 0, background: "rgba(13,17,23,0.97)",
      zIndex: 500, display: "flex", flexDirection: "column",
      alignItems: "center", justifyContent: "center", gap: 24,
      fontFamily: "system-ui, sans-serif",
    }}>
      <div style={{ fontSize: 13, color: "#7cc6ff", textTransform: "uppercase", letterSpacing: "0.1em", fontWeight: 700 }}>
        {label ? "A short rest" : "Rest Period"}
      </div>
      {/* Countdown ring */}
      <div style={{ position: "relative", width: 160, height: 160 }}>
        <svg width="160" height="160" style={{ transform: "rotate(-90deg)" }}>
          <circle cx="80" cy="80" r="70" fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="8" />
          <circle cx="80" cy="80" r="70" fill="none" stroke="#7cc6ff" strokeWidth="8"
            strokeDasharray={`${2 * Math.PI * 70}`}
            strokeDashoffset={`${2 * Math.PI * 70 * (1 - pct)}`}
            strokeLinecap="round"
            style={{ transition: "stroke-dashoffset 1s linear" }}
          />
        </svg>
        <div style={{
          position: "absolute", inset: 0,
          display: "flex", flexDirection: "column",
          alignItems: "center", justifyContent: "center",
        }}>
          <div style={{ fontSize: 48, fontWeight: 800, color: "white", lineHeight: 1 }}>{remaining}</div>
          <div style={{ fontSize: 12, color: "#7d8590", marginTop: 4 }}>seconds</div>
        </div>
      </div>
      <div style={{ fontSize: 15, color: "#e6edf3", fontWeight: 500 }}>
        {label ?? "Next exercise coming up…"}
      </div>
      <button
        onClick={onDone}
        style={{
          marginTop: 8, padding: "10px 28px",
          background: "rgba(56,139,253,0.12)", color: "#388bfd",
          border: "1px solid rgba(56,139,253,0.3)", borderRadius: 8,
          fontSize: 13, fontWeight: 600, cursor: "pointer", fontFamily: "inherit",
        }}
      >
        {label ? "I'm ready →" : "Skip Rest →"}
      </button>
    </div>
  );
}

// ============================================================
// POST-SESSION SUMMARY OVERLAY
// ============================================================
// Shown when all exercises complete, or the session is ended. v0.64.0 (the owner: the clinical summary shown here was
// "super complicated"): the patient's own summary (lib/session/patientSummary.ts): a headline, the session score, one
// thing that went well, one thing for next time, and each exercise's reps. The clinical summary goes to the physio only.

type EndSummary = {
  headline: string;
  well: string;
  next: string;
  notDone: string[];
  mobilityScore: number;
  durationMs: number;
  exerciseResults: { name: string; successful: number; prescribed: number; failed: number; }[];
  partial?: boolean;
  paused?: boolean;
  /** v0.66.0: the physio's goals this session reached (from the results route). */
  trophies?: string[];
  /** v0.116.0: the coach's set-up report (placing and calibration), from the session's log. */
  setupReport?: SetupReport | null;
};

function SessionSummaryOverlay({ summary, sessionTitle, onDone, onViewLogs, doneLabel, showLogs }: {
  doneLabel?: string;
  summary: EndSummary;
  sessionTitle?: string;
  showLogs?: boolean;
  onDone: () => void;
  onViewLogs: () => void;
}) {
  const scoreColor = summary.mobilityScore >= 80 ? "#3fb950" : summary.mobilityScore >= 60 ? "#d29922" : "#f85149";
  const mins = Math.max(1, Math.round(summary.durationMs / 60000));
  const label = { fontSize: 13, color: "#7d8590", textTransform: "uppercase" as const, letterSpacing: "0.06em", fontWeight: 700, marginBottom: 8 };

  return (
    <div style={{
      position: "fixed", inset: 0, background: "rgba(13,17,23,0.98)",
      zIndex: 500, display: "flex", flexDirection: "column",
      alignItems: "center", justifyContent: "flex-start",
      overflowY: "auto", padding: "40px 20px",
      fontFamily: "system-ui, sans-serif",
    }}>
      <div style={{ width: "100%", maxWidth: 560, display: "flex", flexDirection: "column", gap: 18 }}>

        <div style={{ textAlign: "center" }}>
          <div style={{ fontSize: 44, marginBottom: 10 }}>{summary.partial ? "👏" : "🎉"}</div>
          <div style={{ fontSize: 26, fontWeight: 800, color: "#e6edf3", lineHeight: 1.3 }}>{summary.headline}</div>
          {summary.paused && (
            <div style={{ fontSize: 16, color: "#d29922", marginTop: 8 }}>Your progress is saved. You can carry on where you left off.</div>
          )}
          {sessionTitle && <div style={{ fontSize: 15, color: "#7d8590", marginTop: 6 }}>{sessionTitle} · {mins} min</div>}
        </div>

        {!!summary.trophies?.length && (
          <div style={{ background: "rgba(234,179,8,0.12)", border: "1px solid rgba(234,179,8,0.5)", borderRadius: 16, padding: "18px 20px", textAlign: "center" }}>
            <div style={{ fontSize: 40, lineHeight: 1 }}>🏆</div>
            <div style={{ fontSize: 20, fontWeight: 800, color: "#facc15", marginTop: 8 }}>{summary.trophies.length === 1 ? "Goal achieved!" : `${summary.trophies.length} goals achieved!`}</div>
            {summary.trophies.map((t, i) => <div key={i} style={{ fontSize: 17, color: "#e6edf3", marginTop: 6 }}>{t}</div>)}
            <div style={{ fontSize: 14, color: "#7d8590", marginTop: 8 }}>It's on your trophy shelf in your portal.</div>
          </div>
        )}

        <div style={{ background: scoreColor + "12", border: `1px solid ${scoreColor}40`, borderRadius: 16, padding: "20px", textAlign: "center" }}>
          <div style={label}>Session score</div>
          <div style={{ fontSize: 72, fontWeight: 800, color: scoreColor, lineHeight: 1 }}>{summary.mobilityScore}</div>
          <div style={{ fontSize: 15, color: "#7d8590", marginTop: 6 }}>out of 100 · how many of your reps counted</div>
        </div>

        <div style={{ background: "#3fb95014", border: "1px solid #3fb95040", borderRadius: 14, padding: "16px 18px" }}>
          <div style={{ ...label, color: "#3fb950" }}>✓ What went well</div>
          <div style={{ fontSize: 19, color: "#e6edf3", lineHeight: 1.5 }}>{summary.well}</div>
        </div>
        <div style={{ background: "#58a6ff14", border: "1px solid #58a6ff40", borderRadius: 14, padding: "16px 18px" }}>
          <div style={{ ...label, color: "#58a6ff" }}>→ For next time</div>
          <div style={{ fontSize: 19, color: "#e6edf3", lineHeight: 1.5 }}>{summary.next}</div>
        </div>

        <div>
          <div style={label}>Your exercises</div>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {summary.exerciseResults.map((ex, i) => {
              const full = ex.prescribed > 0 && ex.successful >= ex.prescribed;
              return (
                <div key={i} style={{ background: "#161b22", border: "1px solid #21262d", borderRadius: 10, padding: "12px 16px", display: "flex", alignItems: "center", gap: 12 }}>
                  <span style={{ fontSize: 18, color: full ? "#3fb950" : "#d29922", width: 22 }}>{full ? "✓" : "•"}</span>
                  <span style={{ flex: 1, fontSize: 16, fontWeight: 600, color: "#e6edf3" }}>{ex.name}</span>
                  <span style={{ fontSize: 15, color: "#adbac7" }}>{ex.successful} of {ex.prescribed} reps</span>
                </div>
              );
            })}
            {summary.notDone.map((n, i) => (
              <div key={`n${i}`} style={{ border: "1px dashed #30363d", borderRadius: 10, padding: "12px 16px", display: "flex", alignItems: "center", gap: 12 }}>
                <span style={{ fontSize: 18, color: "#484f58", width: 22 }}>○</span>
                <span style={{ flex: 1, fontSize: 16, color: "#7d8590" }}>{n}</span>
                <span style={{ fontSize: 15, color: "#484f58" }}>not done yet</span>
              </div>
            ))}
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <button onClick={onDone} style={{ padding: "16px 0", width: "100%", background: "#3fb950", color: "#0d1117", border: "none", borderRadius: 12, fontSize: 18, fontWeight: 800, cursor: "pointer", fontFamily: "inherit" }}>
            {doneLabel ?? "Done ✓"}
          </button>
          {showLogs && (
            <button onClick={onViewLogs} style={{ padding: "11px 0", width: "100%", background: "transparent", color: "#7d8590", border: "1px solid #30363d", borderRadius: 10, fontSize: 13, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>
              View Debug Logs
            </button>
          )}
        </div>

        {summary.setupReport && <SetupReportCard report={summary.setupReport} coach={COACH.name} male={COACH.gender === "male"} />}
      </div>
    </div>
  );
}

// ============================================================
// SESSION RUNNER
// ============================================================

interface SessionRunnerProps {
  /** v0.47.0: the Session Brief (lib/brief/brief.ts): the goal, the objective, the physio's notes. */
  brief?: import("@/lib/brief/brief").SessionBrief;
  /** v0.54.0: the session plan in words (lib/plan/sessionPlan.ts), logged as PLAN at Begin. */
  planLines?: string[];
  /** v0.95.0: the extra round this run is (the assignment was already finished), and how many are left after it today (null = no limit). */
  repeatRound?: number | null;
  repeatsLeft?: number | null;
  prescriptionQueue?: import("@/lib/types/exercise").ExercisePrescription[];
  /** Rest periods between protocol blocks. afterIndex = last exercise index before rest. */
  restBoundaries?: { afterIndex: number; restMs: number }[];
  sessionTitle?: string;
  initialPatientProfile?: import("@/lib/patient/patientTypes").PatientProfile;
  /** Supabase UUID of the session — used to write results and update status */
  prescriptionId?: string;
  /** Supabase UUID of the patient in patients — written to session_results */
  patientId?: string;
  /** v0.63.2: the patient uses the portal; the summary's Done goes back to it. */
  portalActive?: boolean;
  /** Registered patient full name — shown in pre-session card and coaching panel */
  patientName?: string;
  /** Previous session summary fetched server-side — used for greeting */
  previousSession?: { mobilityScore: number; sessionTitle: string; claudeSummary: string };
  /** v0.23.0: the patient's recent sessions (app/session/page.tsx), for the coach's memory. */
  pastSessions?: PastSession[];
  /** v0.102.0 (docs/LEENA.md M1): how the patient was set up last time, if within MEMORY_DAYS. */
  lastSetup?: SetupMemory | null;
  /** Saved status and progress of this assignment, to offer resuming it. */
  savedStatus?: string | null;
  savedPauseReason?: string | null;
  savedProgress?: SessionProgress | null;
  /** The clinic's coach settings from the Coach Lab (resolved and clamped here). */
  coachSettings?: unknown;
  /** "Record new" (step 0b PR 3): a Movement Library capture, with its script (CaptureOverlay). */
  capture?: CaptureInfo;
  /** v0.69.0 (step 4): film each exercise (lib/video/therapyVideo.ts). */
  sessionVideo?: { quality: "480" | "360" | "240" };
}

// Debug entry types — defined outside component to avoid SWC/Next.js issues
type GhostLogEntry = { id: string; time: string; phase: string; score: number; rep: number; detail: string; };

// Rep cycle debug entry
type RepCycleEntry = {
  id: string; time: string; event: string;
  metricValue: number | null; targetThreshold: number | null;
  startThreshold: number | null; romAcceptableMin: number | null;
  romNormDegrees: number | null; romTargetDegrees: number | null;
  encourageThreshold: number | null; repCount: number; detail: string;
};

/** v0.31.0: the camera picture's brightness and contrast, from a tiny copy of the current frame (for the scan's log). */
let lightCanvas: HTMLCanvasElement | null = null;

function sampleLighting(v: HTMLVideoElement | null): { brightness: number; contrast: number; glare: number } | null {
  try {
    if (!v || !v.videoWidth || typeof document === "undefined") return null;
    lightCanvas ??= document.createElement("canvas");
    lightCanvas.width = 32; lightCanvas.height = 18;
    const c = lightCanvas.getContext("2d", { willReadFrequently: true } as any) as CanvasRenderingContext2D | null;
    if (!c) return null;
    c.drawImage(v, 0, 0, 32, 18);
    return lightingOf(c.getImageData(0, 0, 32, 18).data);
  } catch { return null; }
}

/** The range check that belongs to an exercise (one per arm and movement per session), or null. */
function reachKey(slug: string, side: string | null | undefined): string | null {
  const kind = reachOf(slug);
  if (!kind) return null;
  return `${kind}:${side === "left" || side === "right" ? side : "both"}`;
}

const SIT_BACK_LINE = "This one is done sitting down. Please sit back on your chair, then straighten your knees from there.";
const CAMERA_STALLED_LINE = "I've lost the camera picture for a moment. Hold on while I reconnect it.";
const CAMERA_BACK_LINE = "That's better, I can see again.";
const CAMERA_LOST_LINE = "I can't get the camera picture back, so I'll save your session for now. You can carry on later today.";

export default function SessionRunner({ prescriptionQueue, restBoundaries: fullBoundaries = [], sessionTitle, initialPatientProfile, prescriptionId, patientId, portalActive, patientName, previousSession, pastSessions, lastSetup = null, savedStatus, savedPauseReason, savedProgress, coachSettings: savedCoach, capture, sessionVideo, brief, planLines, repeatRound = null, repeatsLeft = null }: SessionRunnerProps = {}) {
  const { sessions } = useSessionLibrary();
  const exercises = ACTIVE_EXERCISE_LIBRARY;
  const cameraRef = useRef<CameraViewportHandle | null>(null);
  const videoElementRef = useRef<HTMLVideoElement | null>(null); // stored on camera ready for pause/resume
  const sessionStartedAtMsRef = useRef<number | null>(null);
  // Ghost silhouette refs
  const ghostCanvasRef  = useRef<HTMLCanvasElement | null>(null);
  // The guide's own panel, left of the camera (the 10-foot layout): the
  // guide figure is drawn here for forward raises facing the camera.
  const guideCanvasRef  = useRef<HTMLCanvasElement | null>(null);
  const handsCutRef = useRef(new HandsCutWatch()); // v0.45.1: hands out of the top of the picture during a rep
  const resumeGateRef = useRef(new ResumeGate());
  const [guideInPanel, setGuideInPanel] = useState(false);
  // The words of the spoken greeting, shown in the coach panel while it plays.
  const [greetingCaption, setGreetingCaption] = useState<string | null>(null);
  const guideInPanelRef = useRef(false);
  // Refs hold latest values for rAF ghost loop - avoids stale closures
  const ghostFrameRef   = useRef<import("@/lib/types/pose").PoseFrame | null>(null);
  const ghostSlugRef    = useRef<string>("");
  const ghostHoldMsRef      = useRef<number>(0);
  const ghostPhaseInfRef    = useRef<string>("ready");  // inferenceLoop.phase
  // v0.109.1: the opening's "the patient has started": the measured joint past the start line for STARTED_MS 0.5 s.
  const STARTED_MS = 500;
  const introAskedRef = useRef(false);
  const introSkipUntilRef = useRef(0);
  const startedSinceRef = useRef<number | null>(null);
  // v0.167.1: for a movement that starts from rest (knee, curl), "started" needs the joint seen below the start line in
  // this exercise first: an arm resting bent on the lap sat past the curl's start line, so the opening took it as a
  // start and cut the intro (the owner's Test 001).
  const restSeenRef = useRef<{ slug: string; seen: boolean }>({ slug: "", seen: false });
  const startedNow = (now: number): boolean => {
    const m = ghostActiveMetricRef.current, p = ghostPrescriptionRef.current;
    if (restSeenRef.current.slug !== ghostSlugRef.current) restSeenRef.current = { slug: ghostSlugRef.current, seen: false };
    if (typeof m === "number" && p && m < p.startThreshold) restSeenRef.current.seen = true;
    if (p && restFirstApplies(p.target.metric) && !restSeenRef.current.seen) { startedSinceRef.current = null; return false; }
    const past = typeof m === "number" && !!p && guidePhase(ghostSlugRef.current, "lifting", m, p.startThreshold) !== "ready"
      && m > p.startThreshold;
    if (!past) { startedSinceRef.current = null; return false; }
    startedSinceRef.current ??= now;
    return now - startedSinceRef.current >= STARTED_MS;
  };
  const ghostHoldRemRef     = useRef<number|null>(null); // inferenceLoop.holdRemainingMs
  // ROM score ring: kept current via render-time assignment (same pattern as ghostHoldMsRef)
  const ghostTargetThreshRef  = useRef<number | null>(null);
  const ghostCalibBaselineRef = useRef<number>(0);
  // Direct ref to active prescription object — reads post-calibration mutated targetThreshold
  const ghostPrescriptionRef  = useRef<import("@/lib/types/exercise").ExercisePrescription | null>(null);
  // Active metric value — state is stale in rAF closure, must use ref
  const ghostActiveMetricRef  = useRef<number | null>(null);
  // Auto-frame viewport: CSS transform applied to the camera container div
  const cameraContainerRef = useRef<HTMLDivElement | null>(null);
  const vpScaleRef  = useRef(1);
  const vpOXRef     = useRef(0);
  const vpOYRef     = useRef(0);
  const vpRafRef    = useRef<number>(0);
  const ghostAnimRef      = useRef<number>(0);
  const ghostLastFrameRef    = useRef<import("@/lib/pose/bodyFrame").BodyFrame | null>(null);
  const ghostSmoothedOriginX = useRef<number>(0);
  const ghostSmoothedOriginY = useRef<number>(0);
  const ghostSmoothedADX     = useRef<number>(0);
  const ghostSmoothedADY     = useRef<number>(1);
  const ghostSmoothedARX     = useRef<number>(1);
  const ghostSmoothedARY     = useRef<number>(0);
  const ghostSmoothedTorso   = useRef<number>(0);
  const ghostSmoothedSW      = useRef<number>(0);
  const ghostFrameInitRef    = useRef<boolean>(false);
  const ghostRepCountRef   = useRef<number>(0);   // tracks reps to distinguish first-rep ready vs between-rep ready
  const ghostPrevPhaseRef  = useRef<string>("");  // detect phase transitions for debug log
  const ghostReadyStartRef = useRef<number>(0);
  const lastTraceMsRef = useRef<number>(0);
  const repCoachRef = useRef(new RepCoach());  // coaching through the rep
  // v0.167.3: a one-arm curl's far arm, side on, held at its highest reading over FAR_ARM_HOLD_MS (lib/coaching/peakHold.ts).
  const farArmRef = useRef(new PeakHold(FAR_ARM_HOLD_MS));
  const farLegRef = useRef(new FarLegWatch());
  // v0.170.0: a one-side Knee Raise lifting the other knee (hip flexion: 0 standing, 90 the thigh level).
  const kneeRaiseRef = useRef(new FarLegWatch(KNEE_RAISE_UP_DEG, KNEE_RAISE_DOWN_DEG));
  const oneLegRef = useRef(new OneLegWatch());   // v0.171.0: Both Legs Straight, one leg only
  // The clinic's coach settings (Coach Lab in /admin; lib/coach/coachSettings.ts).
  const coach = useMemo(() => resolveCoachSettings(savedCoach), [savedCoach]);
  const coachRef = useRef(coach);
  // v0.109.0: Leena or Shawn, set before anything is drawn or said (the name, the figure, the voice).
  setCoach(coach.coach);
  setGuideFromMoves(coach.guideFromMoves);
  setVoiceGender(COACH.gender);
  coachRef.current = coach;
  // v0.130.0: the Coach Lab's "How Leena coaches" numbers, read live by the coaching modules (lib/coach/tuning.ts).
  applyTuning(coach);
  // v0.150.0: calibration step 1, the whole body in the picture (lib/positioning/positionCoach.ts CALIBRATION).
  setFullBody(coach.fullBodyOn);
  useEffect(() => {
    repCoachRef.current.configure({
      stallMs: coach.stallSeconds * 1000,
      wrongArmRiseDeg: coach.wrongArmRiseDeg,
      wrongArmPersistMs: coach.wrongArmSeconds * 1000,
      restTauMs: coach.restSettleSeconds * 1000,
    });
  }, [coach]);
  const narratorRef = useRef(new DemoNarrator()); // the guide talks while demonstrating
  // Where this patient's hand is when a rep reaches the target (wrist offset
  // from the shoulder, recorded at each crossing): the hand circle moves there.
  const handSamplesRef = useRef<Array<{ dx: number; dy: number }>>([]);
  // The range check before each arm's first forward raise (lib/session/reachCheck.ts).
  const reachRef = useRef<ReachCheck | null>(null);
  // v0.45.0 (docs/LEENA.md S3): the conductor decides what Leena does; the quick check is its first goal.
  const conductorRef = useRef(new Conductor((w) => writeDebugLog("info", "CONDUCTOR", w)));
  /** v0.104.1: when the quick check lost the patient (out of place), to stop its clocks meanwhile. */
  const reachAwayRef = useRef<number | null>(null);
  const calibGoalRef = useRef<CalibrateGoal | null>(null);
  // v0.44.6: the first showing of the demonstration starts once Leena has been quiet DEMO_QUIET_MS (see its use).
  const demoGateRef = useRef({ lastRun: 0, lastReps: 0, quietSince: 0, released: false });
  // v0.30.0 (the owner's request): Leena's "no, no" on a wrong move, and her celebration when a set is done.
  const noStartRef = useRef(-1e9);
  /** v0.129.0 (lib/coach/nudge.ts): the head shake goes with the words, and a fault named a moment ago gets a shake alone. */
  const nudgeRef = useRef({ ex: -1, n: new Nudger() });
  const cheerStartRef = useRef(-1e9);
  const celebrateRef = useRef<{ n: number; last: string | null }>({ n: 0, last: null });
  const cheeredForRef = useRef<string | null>(null);
  // v0.31.0 (the owner: "we should not be calibrating and scanning before every exercise"): each body group is
  // scanned once, the arm exercises share one quick check (lib/session/scanPlan.ts).
  // v0.55.0 (station set-up): scans per station, the arm checks one arm at a time (`reachChecksRef`; the one running
  // is `currentReachRef`), and SetupWatch notices the patient moving, turning, sitting or standing, or coming back, and
  // says whether to take the resting position again or re-check (lib/session/setupWatch.ts). What she measured and
  // decided goes into `learnedRef` ("What Leena learned", saved as session_results.calibration).
  const scanPlanRef = useRef(new ScanPlan());
  const reachChecksRef = useRef<ReachPlan[]>([]);
  const currentReachRef = useRef<{ plan: ReachPlan; index: number; again: boolean } | null>(null);
  const setupWatchRef = useRef(new SetupWatch());
  // v0.102.0 (docs/LEENA.md M1): how this patient is set up today, saved for the next session (lib/setup/setupMemory.ts).
  const memoryRef = useRef(new MemoryRecorder());
  /** The body at a station, for the memory: the one remembered after its calibration, else the last steady one. */
  const noteStation = (station: string | null | undefined) => {
    const body = setupWatchRef.current.remembered() ?? setupWatchRef.current.latest();
    memoryRef.current.station(stationKey(station), body, new Date().toISOString());
  };
  const learnedRef = useRef<Learned[]>([]);
  // v0.56.0 (the owner's decision 2026-12-06): Leena's look, a few still pictures of the set-up (face pixelated,
  // never stored) to the AI (lib/vision/look.ts): when each station is placed, a poor scan, placing stuck, repeated misses.
  const visionRef = useRef(new VisionWatch());
  /** v0.94.0: notices when the set-up is stuck (lib/setup/stuck.ts), for a look and one move. */
  const stuckRef = useRef(new StuckWatch());
  /** v0.113.0 (run A-AF4BADA2): the calibration check each stuck look was asked about, by the look's key. */
  const stuckChecksRef = useRef(new Map<string, ReachCheck>());
  /** v0.67.0: every look's answer (the space as Claude saw it), saved with the results as `looks`. */
  const looksRef = useRef<LookRecord[]>([]);
  const visionSaidRef = useRef(new Set<IssueKind>());
  const visionPlacedRef = useRef<string | null>(null); // the station last placed (its first placement is looked at)
  const rebaseWhyRef = useRef<string | null>(null); // the resting position is being taken again, and why
  const wasCalibratedRef = useRef(false);
  const scanQRef = useRef<{ q: ScanQuality; lastLight: number } | null>(null);
  const scanResultsRef = useRef<Array<ScanSummary & { at: string }>>([]);
  const [rescanTick, setRescanTick] = useState(0);
  const reachRangeRef = useRef<Record<number, number>>({}); // queue index -> comfortable range (measured degrees)
  const angleBiasRef = useRef(new AngleBias());            // 3D minus measured near the top, for the hand circle
  // docs/OPENING.md step 3: one owner of each exercise's start (lib/conductor/goals/opening.ts).
  // Placement, the quick check and the scan still run as before and report to it; it decides when "Perfect" is said,
  // when her look's remarks are said (before the calibration only), when the intro is asked for, and when the reps open.
  const openingRef = useRef<OpeningGoal | null>(null);
  const openingStateRef = useRef<SessionState | null>(null);
  const perfectSaidRef = useRef(false);
  const placeKeptRef = useRef(false);   // v0.172.0: the flow kept the placement into this exercise
  // v0.172.0 (docs/SESSION_SPEC.md R3, between exercises 15 s or less): the time from the last exercise's end to the
  // next one's first try, logged once per exercise ("TRANSITION"), so every live session measures it.
  const TRANSITION_BUDGET_S = 15;   // docs/SESSION_SPEC.md R3
  const transitionRef = useRef<{ at: number; name: string } | null>(null);
  const logTransition = () => {
    const tr = transitionRef.current;
    if (!tr) return;
    transitionRef.current = null;
    const s = (Date.now() - tr.at) / 1000;
    writeDebugLog(s > TRANSITION_BUDGET_S ? "warning" : "info", "TRANSITION", `${tr.name}: ${s.toFixed(1)} s from the last exercise's end to the first try (R3: at most ${TRANSITION_BUDGET_S} s)`);
  };
  const openingHolds = () => !!openingRef.current && !openingRef.current.done();
  // docs/OPENING.md step 4: placement lost once the reps are open has one owner
  // (lib/conductor/goals/reentry.ts): the placement ladder, the hands-cut line, the posture lines and the resume gate
  // are quiet while it runs.
  const reentryRef = useRef<ReentryGoal | null>(null);
  const reentryHolds = () => !!reentryRef.current && !reentryRef.current.done();
  // v0.108.0: during a set every coaching line is proposed (lib/voice/setChannel.ts) and the
  // conductor picks one at a time, only while it fits what the patient is doing (lib/conductor/setVoice.ts).
  const setVoiceRef = useRef(new SetVoice());
  const frozenNowRef = useRef<string | null>(null);
  const deferredIntroRef = useRef(false);                  // the exercise intro waits for the range check
  // v0.96.0 (run A-F7435B4F: the check gave up, its closing line was dropped behind a look's line and the intro was cut
  // by the first hold, so calibration seemed to end in silence): after the last check, its closing line is said, then
  // any remark from her look held back during the check, then the exercise intro; the reps open after that.
  const afterCalibRef = useRef<{ stage: "closing" | "intro"; at: number; quietAt: number | null } | null>(null);
  // v0.98.0 (docs/LEENA.md Part 7): how long the start took, for the log: camera on, placed, the reps open.
  const startClockRef = useRef<{ cam: number; placed: number | null; logged: boolean } | null>(null);
  // v0.99.0 (docs/LEENA.md Part 7 A2): every hold on an exercise's start, timed against its limit (startBudget.ts).
  const startBudgetRef = useRef(new StartBudget());
  const budgetSummaryRef = useRef<{ key: string; said: boolean } | null>(null);
  const heldVisionLineRef = useRef<string | null>(null);
  const openLightAtRef = useRef(0);
  // The session's one picture of where it is (lib/conductor/flow.ts): phase (ending / done replace the old
  // sessionDoneRef and endingRef), the exercise, the placement and for which set-up, presence. Positioning, the rep
  // gate, the freeze, the voice stage and the walk-away watcher all read it.
  const flowRef = useRef(new SessionFlow((w) => writeDebugLog("info", "FLOW", w)));
  // v0.49.0 (S3, docs/LEENA.md Part 4): the Situation Playbook watches every situation (log only for now).
  const playbookRef = useRef(new Playbook());
  const chosenSaidRef = useRef(0); // v0.79.0: the last raised-hand choice thanked
  const closePlaybook = (why: string) => {
    for (const e of playbookRef.current.close(Date.now())) writeDebugLog("info", "SITUATION", eventLine(e));
    writeDebugLog("info", "SITUATION", `summary (${why}): ${summaryLine(playbookRef.current.summary())}`);
  };
  // A range check is still to come for the current exercise (before its first rep).
  const reachDue = () => {
    const p = sessionQueue.getActivePrescription();
    const k = p ? reachKey(p.id ?? "", p.side) : null;
    // v0.138.0: the set-up check replaces the range check (it checks the camera can measure them, not their range).
    return !!k && scanPlanRef.current.needsReach(reachChecksRef.current.length) && coachRef.current.reachCheckOn && !coachRef.current.setupCheckOn
      && (!runIndexesRef.current || scanPlanRef.current.again) && !flowRef.current.over;
  };
  // v0.63.3 (run A-C6F01AAD: knee reps were counted while the station's scan ran): the reps stand still while a
  // station's scan is due, running, or about to run again after a poor one (lib/session/scanHold.ts).
  // v0.80.0: the scan itself is a conductor goal (lib/conductor/goals/scan.ts): its words, timing, "keep still" and the
  // retry after a poor scan. It holds the reps while it is open (`scanHeld`); the screen draws it and keeps the results.
  // v0.138.0: or the set-up check (lib/conductor/goals/setupCheck.ts) in its place, when the Coach Lab has it on.
  const scanGoalRef = useRef<ScanGoal | SetupCheckGoal | null>(null);
  // v0.82.0 (S4, the owner's decision 4): a possible fall (lib/safety/fallWatch.ts) opens the fall check
  // (lib/conductor/goals/fall.ts): Leena asks if they're all right, the reps wait, the screen shows FallCheckCard.
  const fallWatchRef = useRef(new FallWatch());
  // v0.82.1: the stop signal, log only (lib/safety/stopSignal.ts): crossed arms are logged, nothing is done yet.
  const stopWatchRef = useRef(new StopSignalWatch());
  const stopHeldRef = useRef(0);
  // v0.83.0: the stop signal, live (Coach Lab stopSignalOn): the stop check (lib/conductor/goals/stop.ts) asks if they
  // want to stop; StopCheckCard in the coach panel. Ending waits for "we'll stop here" to be said (stopEndAtRef).
  const stopGoalRef = useRef<StopGoal | null>(null);
  const stopClickRef = useRef<StopChoice | null>(null);
  const stopEndAtRef = useRef<number | null>(null);
  const [stopConfirm, setStopConfirm] = useState<number | null>(null);
  const fallGoalRef = useRef<FallGoal | null>(null);
  const fallClickRef = useRef(false);
  const [fallRaise, setFallRaise] = useState<number | null>(null);
  const scanHeld = () => conductorRef.current.has(SCAN);
  const scanLightAtRef = useRef(0);
  const scanLandmarksRef = useRef<any>(null);
  const restSaidAtRef = useRef(0);
  /** The station's scan is still to come for the current exercise (placed, no quick check covering it). */
  const stationScanDue = () => {
    if ((!coachRef.current.bodyScanOn && !coachRef.current.setupCheckOn) || !framingIntelligence.prerequisiteResultRef.current.allMet || flowRef.current.over) return false;
    const p = sessionQueue.getActivePrescription();
    if (!p) return false;
    const key = scanKeyOf(p.id ?? "", p.station);
    if (!scanGroupOf(p.id ?? "") || !key || !scanPlanRef.current.needsScan(key)) return false;
    return !(reachKey(p.id ?? "", p.side) && reachDue());
  };
  /** v0.138.0: the set-up check's result: logged, and anything left kept for the physio (the results' alerts). */
  const noteSetupCheck = (g: SetupCheckGoal) => {
    const r = g.report(Date.now());
    writeDebugLog(r.passed ? "success" : "warning", "SETUP CHECK", `${g.outcome()} in ${(r.ms / 1000).toFixed(1)} s`,
      g.trackNotes.length ? `tracking: ${g.trackNotes.join(" · ")}` : undefined);
    const p = sessionQueue.getActivePrescription();
    // v0.143.0: kept for next time: a pass with nothing left lets a returning patient be checked quietly here.
    if (!capture) memoryRef.current.checked(stationKey(p?.station), { passed: r.passed, caveats: r.caveats, quiet: r.quiet });
    if (r.passed && !r.problems.length) return;
    const qi = sessionQueue.getActiveQueueIndex();
    const note = r.passed ? `fixed: ${r.problems.map((k) => PROBLEM_WORDS[k]).join(", ")}` : r.caveats.map((k) => PROBLEM_WORDS[k]).join(", ");
    brainRef.current.adaptations.push({ at: new Date().toISOString(), exercise: p?.id ?? "", index: ledgerRef.current.current?.index ?? qi,
      situations: ["setup_check"], action: r.passed ? "fixed" : "caveat", detail: { ...r, station: p?.station ?? null, note },
      say: null, why: r.outOfTime ? "the set-up check ran out of time" : "the set-up check" } as any);
  };
  /** v0.55.0: one line of "What Leena learned" (logged as LEARNED). */
  const learn = (kind: LearnedKind, text: string) => {
    const station = sessionQueue.getActivePrescription()?.station ?? null;
    learnedRef.current = [...learnedRef.current, { at: new Date().toISOString(), station, kind, text }].slice(-60);
    writeDebugLog("info", "LEARNED", text);
  };
  const WHY_AGAIN: Record<Change["why"], string> = {
    back: "came back", back_long: "came back after a long break", back_changed: "came back, changed",
    moved: "moved", turned: "turned", posture: "sat down or stood up", away: "turned to face the camera again",
  };
  /** v0.55.0: what Leena does about a change SetupWatch noticed: the resting position again (silent), or a re-check
   *  with a spoken reason (the arm checks again, briefly; elsewhere the station's scan). */
  const applyChange = (c: Change, p: ExercisePrescription) => {
    // v0.114.0 (run A-880C2AA6): turned away from the camera: said, and placed again (the reps wait meanwhile, as after a
    // pause); the placement holds until they face it (`turned_away`), then the resting position is taken again.
    if (c.why === "away") {
      writeDebugLog("warning", "SETUP", `away: ${c.detail}`);
      learn("change", learnedChangeLine(c));
      if (c.line) voice.say({ source: "system", text: c.line, key: "turned_away" });
      framingIntelligence.recheckPlacement("turned away from the camera");
      if (inferenceLoop.recalibrate()) rebaseWhyRef.current = WHY_AGAIN.away;
      return;
    }
    // v0.106.2 (run A-84145236 round 5, the owner: "it forced into a recalibration and calibration counted towards the
    // set"): once reps have been counted in this exercise, a re-check is not started mid-set. The patient has just
    // been placed again (the tracker found the arm measurable), so the resting position is taken again instead, and a
    // long break (back_long) still re-checks. Between exercises the next exercise's start checks again as usual.
    const midSet = c.kind === "recheck" && c.why !== "back_long" && ghostRepCountRef.current > 0;
    if (midSet) writeDebugLog("info", "SETUP", `recheck held until the set ends (${ghostRepCountRef.current} reps counted): resting position taken again instead`);
    writeDebugLog(c.kind === "recheck" && !midSet ? "warning" : "info", "SETUP", `${c.kind}: ${c.detail}`);
    learn("change", learnedChangeLine(c));
    if (c.kind === "recheck" && !midSet) {
      if (c.line) voice.say({ source: "system", text: c.line });
      const arm = reachOf(p.id) !== null;
      if (arm && reachChecksRef.current.length && coachRef.current.reachCheckOn && !coachRef.current.setupCheckOn) {
        scanPlanRef.current.recheckArms();
        inferenceLoop.setRepHold(true);
      } else {
        const key = scanKeyOf(p.id ?? "", p.station);
        if (key) { scanPlanRef.current.unscan(key); setRescanTick((n) => n + 1); }
      }
    }
    const why = c.why === "moved" ? (c.diffs.includes("closer") ? "moved closer" : "moved further back") : WHY_AGAIN[c.why];
    if (inferenceLoop.recalibrate()) rebaseWhyRef.current = why;
  };
  /** v0.55.0: the resting position has just been taken: learned (arm exercises), and the body remembered (unless the
   *  arm checks are still to come: they remember it when done). */
  const onCalibrated = () => {
    const p = sessionQueue.getActivePrescription();
    if (!p) return;
    if (calibrationKindFor(p.target.metric) === "arm" && inferenceLoop.calibrationBaselineRef.current > 0) {
      learn("rest", restLine(p.name, inferenceLoop.calibrationBaselineRef.current, rebaseWhyRef.current));
    }
    rebaseWhyRef.current = null;
    if (!reachDue() && !reachRef.current) setupWatchRef.current.remember();
  };
  const prevMetricForHandRef = useRef<number | null>(null);
  // The next exercise's spoken intro waits until the patient is placed (the
  // owner's run: "raise your left arm" played over the positioning voice).
  const pendingIntroRef = useRef(false);
  const guideYawRef = useRef(90);                 // the guide figure's current viewing angle
  // v0.24.2 (the physio's request): "How was today's session?" at the end, answered with a hand or a touch.
  const [feedbackAsk, setFeedbackAsk] = useState(false);
  // "Record new": the script's planned attempts, which one is next (moved on by every judged attempt, corrected with
  // ◀ ▶), and the check card at the end (components/session/CaptureOverlay.tsx).
  const capturePlan = useMemo(() => {
    const first = prescriptionQueue?.[0];
    return capture && first ? scriptAttempts(capture.script, first.id, first.repTarget) : [];
  }, [capture, prescriptionQueue]);
  const [captureStep, setCaptureStep] = useState(0);
  const [captureCheck, setCaptureCheck] = useState(false);
  // v0.43.0: the capture's video (lib/session/videoCapture.ts): filmed only during the calibration and the attempts.
  const captureVideoRef = useRef<CaptureVideo | null>(null);
  const captureVideoDoneRef = useRef(false);
  const captureEndingRef = useRef(false);
  const [videoUi, setVideoUi] = useState<VideoUi | null>(null);
  const videoUiAtRef = useRef(0);
  /** Stops the video and sends it (once). */
  const finishCaptureVideo = (why: EndReason | null) => {
    const v = captureVideoRef.current;
    captureVideoRef.current = null;
    captureVideoDoneRef.current = true;
    if (!v || !prescriptionId) return;
    const sid = prescriptionId;
    void v.finish(Date.now(), why).then((r) => {
      if (!r) { writeDebugLog("info", "VIDEO", "Nothing was filmed"); return; }
      writeDebugLog("info", "VIDEO", `Filmed ${Math.round(r.meta.recordedMs / 1000)} s in ${r.meta.segments.length} part(s), ${(r.blob.size / 1e6).toFixed(1)} MB; sending`);
      return uploadCaptureVideo(sid, r.blob, r.meta, (ok, msg) => writeDebugLog(ok ? "info" : "warning", "VIDEO", msg));
    });
  };
  // v0.69.0 (step 4): therapy video, one file per exercise (lib/video/therapyVideo.ts), only with the clinic's setting
  // and the patient's consent (sessionVideo). Filmed from the exercise's first movement while placed and in view.
  const therapyVideoRef = useRef<{ v: CaptureVideo; index: number; slug: string | null; title: string | null } | null>(null);
  const therapyDoneRef = useRef<Set<number>>(new Set());
  // v0.72.0: what Leena did and said, added to each exercise's recording for the physio's replay (lib/replay/sessionTrack.ts).
  const voiceTrackRef = useRef(new VoiceTrack());
  const guideTrackRef = useRef(new GuideTrack());
  const gestureSeenRef = useRef({ no: -1, cheer: -1 });
  const therapyOffRef = useRef(false);
  const [filmingNow, setFilmingNow] = useState(false);
  const filmingNowRef = useRef(false);
  const therapyFinishRef = useRef((why: string) => {});
  therapyFinishRef.current = (why: string) => {
    const cur = therapyVideoRef.current;
    therapyVideoRef.current = null;
    if (filmingNowRef.current) { filmingNowRef.current = false; setFilmingNow(false); }
    if (!cur || !prescriptionId) return;
    therapyDoneRef.current.add(cur.index);
    const sid = prescriptionId;
    void cur.v.finish(Date.now(), null).then((r) => {
      if (!r) { writeDebugLog("info", "VIDEO", `Nothing filmed for ${cur.title ?? cur.slug} (${why})`); return; }
      writeDebugLog("info", "VIDEO", `Filmed ${cur.title ?? cur.slug}: ${Math.round(r.meta.recordedMs / 1000)} s in ${r.meta.segments.length} part(s), ${(r.blob.size / 1e6).toFixed(1)} MB (${why}); sending`);
      return uploadTherapyVideo(sid, { index: cur.index, slug: cur.slug, title: cur.title }, r.blob, r.meta, (ok, msg) => writeDebugLog(ok ? "info" : "warning", "VIDEO", msg));
    });
  };
  const captureBumpRef = useRef(() => {});
  captureBumpRef.current = () => { if (capture) setCaptureStep((n) => Math.min(capturePlan.length, n + 1)); };
  // v0.35.0: the raised-hand answer counts only once the question has been asked (the finale line has ended).
  const [feedbackListen, setFeedbackListen] = useState(false);
  const feedbackRef = useRef<Feedback | null>(null);
  const questionnaireRef = useRef<Questionnaire | null>(null); // v0.92.0: the after-session questions
  const feedbackSentRef = useRef(false);           // included in the saved results, or sent after
  const resultIdRef = useRef<string | null>(null);  // the saved session_results row
  // v0.93.0: after a thumbs down is saved, Claude reviews the run with its log (app/api/coach/feedback-review): the log
  // is saved once more first, so the review reads the questions too. Once per run.
  const reviewAskedRef = useRef(false);
  const reviewThumbsDown = () => {
    if (questionnaireRef.current?.overall !== "down" || reviewAskedRef.current || !resultIdRef.current || !prescriptionId) return;
    reviewAskedRef.current = true;
    const resultId = resultIdRef.current;
    Promise.resolve(flushRef.current("session_end")).catch(() => {}).finally(() => {
      fetch("/api/coach/feedback-review", { method: "POST", keepalive: true, headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId: prescriptionId, resultId }) })
        .then((r) => r.json().catch(() => ({})).then((j: any) => writeDebugLog(r.ok ? "info" : "warning", "RESULTS",
          r.ok ? `Thumbs-down review written: ${j?.review?.complaint ?? ""}` : `Thumbs-down review not written (${r.status}): ${j?.error ?? ""}`)))
        .catch(() => {});
    });
  };
  const sendFeedback = useCallback(() => {
    const f = feedbackRef.current, q = questionnaireRef.current;
    if ((!f && !q) || feedbackSentRef.current || !resultIdRef.current || !prescriptionId) return;
    feedbackSentRef.current = true;
    fetch("/api/session/feedback", { method: "POST", keepalive: true, headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId: prescriptionId, resultId: resultIdRef.current, ...(f ? { feedback: f } : {}), ...(q ? { questionnaire: q } : {}) }) })
      .then((r) => { writeDebugLog(r.ok ? "success" : "error", "RESULTS", `Feedback saved: ${f ?? "-"}${q ? " with the questions" : ""}${r.ok ? "" : ` (failed ${r.status})`}`); if (r.ok) reviewThumbsDown(); })
      .catch(() => writeDebugLog("error", "RESULTS", "Feedback not saved"));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prescriptionId]);
  // v0.92.0: the after-session questions (QuestionnaireOverlay) replace the raised-hand "felt good / felt hard".
  const onAskQuestion = useCallback((spoken: string) => {
    voice.say({ source: "celebrate", text: spoken, interrupt: true, cutOwn: true });
  }, []);
  const onQuestionnaire = useCallback((q: Questionnaire, how: "finished" | "timed_out") => {
    const answered = Object.keys(q.answers).length;
    if (answered || q.skipped.length || q.overall || q.comment) {
      questionnaireRef.current = q;
      feedbackRef.current = feelingOf(q.answers);
    }
    writeDebugLog("success", "SESSION", `Questions ${how === "finished" ? "answered" : "timed out"}: ${answered} of ${QUESTIONS.length}`,
      [...QUESTIONS.map((x) => `${x.id}=${answerWords(x.id, q.answers[x.id]) ?? (q.skipped.includes(x.id) ? "skipped" : "-")}`),
        `overall=${q.overall ?? "-"}`, `comment=${q.comment ? `${q.comment.length} characters` : "-"}`].join(", "));
    const pain = q.answers.pain ?? 0;
    voice.say({ source: "celebrate", interrupt: true, cutOwn: true, text: q.overall === "down" ? THUMBS_DOWN_LINE
      : !answered && !q.overall && !q.comment ? "That's okay. Thank you for today."
      : pain >= 4 || q.answers.pain_change === 1 ? "Thank you for telling me. Your physio will see your answers and can adjust things for you."
      : "Thank you! Your physio will see your answers." });
    sendFeedback();
    window.setTimeout(() => setFeedbackAsk(false), 600);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sendFeedback]);

  // v0.24.0: the body scan (BodyScanOverlay), once per exercise when the patient is first placed.
  const [scanAt, setScanAt] = useState<number | null>(null);
  const [scanMs, setScanMs] = useState(SCAN_MS);
  const scanClearRef = useRef<number | null>(null);
  const reachScanRef = useRef(false); // the current quick check has started its scan
  // v0.71.0: the calibration record (lib/session/calibrationRecord.ts), the AI's look at each check's hold, and the
  // rest step's restarts (each one takes the resting baseline again).
  const calibChecksRef = useRef<CalibrationCheck[]>([]);
  const calibLooksRef = useRef<Map<string, CheckLook>>(new Map());
  const calibByKeyRef = useRef<Map<string, CalibrationCheck>>(new Map());
  const calibKeyRef = useRef<string | null>(null);
  const calibMetaRef = useRef<Map<string, { side: "right" | "left" | "both"; kind: "forward" | "side" }>>(new Map());
  const calibLookedRef = useRef(false);
  const restRestartsSeenRef = useRef(0);
  const scanTimeRef = useRef<{ at: number; ms: number } | null>(null); // for the animation loop (state would be stale there)
  const videoAspect = () => {
    const v = videoElementRef.current;
    return v && v.videoHeight ? v.videoWidth / v.videoHeight : 16 / 9;
  };
  // The quick check's silent scans (the spoken station scan is the conductor's ScanGoal, v0.80.0).
  const startScan = useCallback((ms: number, why: string, group: ScanGroup) => {
    writeDebugLog("info", "SESSION", `Body scan: ${why}`);
    // v0.31.0: measure how good the scan is while it plays (lib/session/scanQuality.ts).
    scanQRef.current = { q: new ScanQuality(group, why, videoAspect()), lastLight: 0 };
    showScan(ms);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  /** The scan's animation over the camera. */
  const showScan = (ms: number) => {
    const at = performance.now();
    scanTimeRef.current = { at, ms };
    setScanMs(ms);
    setScanAt(at);
    if (scanClearRef.current !== null) window.clearTimeout(scanClearRef.current);
    scanClearRef.current = window.setTimeout(() => setScanAt(null), ms + 1400);
  };
  const guideFacesLeftRef = useRef<boolean | null>(null);
  const preExerciseRef = useRef(false);            // a quick check is due or running: no counters yet
  const [preExercise, setPreExercise] = useState(false); // side on: which way the patient faces on screen
  const postureLatchRef = useRef<PostureLatch | null>(null); // steady seated / standing for the guide
  const ghostPhaseSeenRef = useRef<string>("");   // phase timing for the ghost
  const ghostLowerStartRef = useRef<number>(0);   // when lowering began  // when ready phase started, for animation after wait
  // Transition state — ghostT fades to 0 over 300ms when switching exercises (prevents snapping)
  const ghostTransitionRef = useRef<{ active: boolean; startMs: number; fromGhostT: number }>({
    active: false, startMs: 0, fromGhostT: 0,
  });
  // ghostPhaseRef, ghostStartRef, ghostHoldRef, ghostLowRef, ghostRepRef, ghostHistRef
  // removed — replaced by computeGhostAnim() in ghostAnimator.ts
  const [ghostScore, setGhostScore]         = useState(0);
  const [ghostHoldMs, setGhostHoldMs]       = useState(0);
  const [ghostPhase, setGhostPhase]         = useState<"demo"|"attempt"|"holding"|"rep_complete">("demo");
  const [ghostDemoProgress, setGhostDemoProgress] = useState(0);

  useEffect(() => { patchFetch(); }, []);

  // The AI status light in the header shows the real state from the start.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { checkAiEngine(true); }, []);

  // Voice toggle
  const [voiceOn, setVoiceOn] = useState(true);
  const handleVoiceToggle = () => {
    const next = !voiceOn;
    setVoiceOn(next);
    coachingBrain.setVoiceEnabled(next);
  };
  // The session's one voice (lib/voice): muted with the button, at the
  // clinic's speaking rate, and every line it says, cuts or drops is logged.
  useEffect(() => { voice.setMuted(!voiceOn); }, [voiceOn]);
  // v0.48.0: slower for a patient who needs a slower pace or is hard of hearing (the Brief's communication needs).
  useEffect(() => { setVoiceRate(coach.voiceRate * (brief?.patient.communication ? rateFactor(brief.patient.communication) : 1)); }, [coach.voiceRate, brief]);
  // v0.20.0: the natural voice (Marin); /api/tts answers only for this session's id.
  useEffect(() => { setNaturalVoice(coach.naturalVoice); }, [coach.naturalVoice]);
  // v0.173.0: the recorded voice (public/voice/), free; the natural or browser voice says what it hasn't recorded.
  useEffect(() => { setVoiceLibrary(coach.recordedVoice); if (coach.recordedVoice) loadVoiceLibrary(); }, [coach.recordedVoice]);
  useEffect(() => { if (coach.celebrationSoundOn) preloadCelebrations(); }, [coach.celebrationSoundOn]);
  useEffect(() => () => stopCelebration(), []);
  useEffect(() => { setVoiceSession(prescriptionId ?? null); aiSessionId = prescriptionId ?? null; }, [prescriptionId]);
  useEffect(() => {
    setNaturalLog((what) => writeDebugLog("warning", "VOICE", what));
    return () => setNaturalLog(undefined);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    voice.setLogger((e, src, text, why) => {
      // v0.72.0: the voice's timeline for the physio's replay (lib/replay/sessionTrack.ts).
      if (src !== "test") {
        const vt = voiceTrackRef.current, t = Date.now();
        if (e === "said") vt.said(t, src, text);
        else if (e === "sound") vt.sound(t);
        else if (e === "ended") vt.end(t);
        else if (e === "cut") vt.end(t, true);
      }
      if (e === "sound") return;
      if (e === "said" && src !== "test") { ledgerRef.current.noteSaid(text, src, Date.now()); planTrackRef.current.said(text, src, Date.now()); }
      if (e === "ended") { writeDebugLog("info", "VOICE", `Ended [${src}] ${why ?? ""}: "${text.slice(0, 60)}"`); return; }
      writeDebugLog(e === "said" ? "info" : "warning", "VOICE",
        `${e === "said" ? "Said" : e === "cut" ? "Cut" : "Dropped"} [${src}]${why ? ` (${why})` : ""}: "${text.slice(0, 140)}"`);
    });
    return () => { voice.setLogger(() => {}); voice.stopAll("left the page"); voice.setStage("idle"); bindSetVoice(null); };
  }, []);

  const [debugLog, setDebugLog] = useState<DebugLogEntry[]>([]);
  const [debugOpen, setDebugOpen] = useState(false);
  // Ghost intelligence log — phase transitions and key events
  const [ghostLog, setGhostLog] = useState<GhostLogEntry[]>([]);
  const [ghostLogOpen, setGhostLogOpen] = useState(false);
  const ghostLogRef = useRef<GhostLogEntry[]>([]);
  const ghostSetLogRef = useRef<React.Dispatch<React.SetStateAction<GhostLogEntry[]>> | null>(null);
  ghostSetLogRef.current = setGhostLog;

  // ── Rep Cycle Debug Log ────────────────────────────────────────────────
  const [repCycleLog, setRepCycleLog] = useState<RepCycleEntry[]>([]);
  const [repCycleOpen, setRepCycleOpen] = useState(false);
  const repCycleLogRef = useRef<RepCycleEntry[]>([]);
  const [aiEngineStatus, setAiEngineStatus] = useState<"untested" | "ok" | "error" | "checking">("untested");
  const [expandedLogId, setExpandedLogId] = useState<string | null>(null);
  const [expandedExerciseRow, setExpandedExerciseRow] = useState<number | null>(null);
  const [patientProfile, setPatientProfile] = useState<PatientProfile>(
  initialPatientProfile ?? createDefaultPatientProfile()
);
  const [selectedSessionIds, setSelectedSessionIds] = useState<string[]>([]);
  const [voiceEnabled, setVoiceEnabledState] = useState(true);
  const [selectorCollapsed, setSelectorCollapsed] = useState(false);
  const [isMobile, setIsMobile] = useState(false);
  // A screen taller than it is wide (a monitor turned upright, a tablet on a
  // stand): the guide goes above the camera so both use the full width.
  const [isPortrait, setIsPortrait] = useState(false);
  const stacked = isMobile || isPortrait; // guide above the camera
  // Soft pause state — inference stops, camera stays on, timer freezes
  const [isPaused, setIsPaused] = useState(false);
  // v0.104.3 (run A-84145236: "it just paused the session … no instruction from Leena … the paused counter does not
  // work"): why and since when, shown over the camera with a running count; said aloud when she can be heard.
  const [pauseInfo, setPauseInfo] = useState<{ why: "tab" | "button"; at: number } | null>(null);
  const [pauseTick, setPauseTick] = useState(0);
  useEffect(() => {
    if (!pauseInfo) return;
    const id = window.setInterval(() => setPauseTick((n) => n + 1), 1000);
    return () => window.clearInterval(id);
  }, [pauseInfo]);
  const resumingRef = useRef(false);
  // End session asks: save and finish later, or finish now.
  const [endDialog, setEndDialog] = useState(false);
  // Walking away (lib/session/resume.ts awayState): when the patient was last
  // seen, and what that means now.
  const lastSeenMsRef = useRef(Date.now());
  // Steady presence (lib/session/presence.ts): stray detections don't count.
  const presenceRef = useRef(new PresenceTracker(Date.now()));
  const frozenLoggedRef = useRef<string | null>(null);
  const [away, setAway] = useState<AwayState>({ kind: "present" });

  // ── SESSION PHASE STATE MACHINE ──────────────────────────────────────────
  // Controls the pre-session sequence:
  //   idle       → patient has not clicked Begin
  //   greeting   → greeting is speaking (camera off)
  //   framing    → camera on, waiting for prerequisites to pass
  //   confirmed  → prerequisites just passed, "Perfect" spoken, 1s pause
  //   running    → exercise is underway
  type SessionPhase = "idle" | "greeting" | "framing" | "confirmed" | "running";
  const [sessionPhase, setSessionPhase] = useState<SessionPhase>("idle");
  // v0.53.2: set when End is pressed (or the session ends itself), so the placement panel never flashes up while it saves.
  const [endingUi, setEndingUi] = useState(false);
  const standSeatedRef = useRef<{ since: number | null; saidAt: number }>({ since: null, saidAt: 0 });
  const sessionPhaseRef = useRef<SessionPhase>("idle");
  const greetingSpokenRef = useRef(false);
  const framingConfirmedRef = useRef(false);
  const prereqWasFailingRef = useRef(false); // tracks transition from fail→pass for auto-advance
  // Rest screen state — shown between protocol blocks
  const [restScreen, setRestScreen] = useState<{ restMs: number; onDone: () => void; label?: string } | null>(null);
  const restScreenRef = useRef(false);
  restScreenRef.current = !!restScreen;
  // What the AI coach knows (lib/coaching/sessionLedger.ts): every rep, the
  // range check and what was last said; every AI prompt starts with it.
  const ledgerRef = useRef(new SessionLedger());
  // v0.44.0, Leena's brain (lib/brain): when to ask, its limits, and what it changed (saved as adaptations).
  const brainRef = useRef(new BrainGate());
  const brainActiveAtRef = useRef<number | null>(null);  // the patient moving or Leena speaking, last seen
  const brainBackAtRef = useRef<number | null>(null);    // came back into view mid-exercise
  const backWatchRef = useRef(new BackWatch());
  const handleExerciseCompleteRef = useRef<() => void>(() => {});
  // v0.23.0: what the coach remembers from earlier sessions (streak, last and best per exercise).
  const patientHistory = useMemo(() => buildHistory(pastSessions ?? []), [pastSessions]);
  const patientHistoryRef = useRef(patientHistory);
  patientHistoryRef.current = patientHistory;
  // v0.145.0 (docs/SESSION_SPEC.md, demonstration: new exercises only): an exercise the patient knows skips the guide's
  // first showing. Its clock starts as if that showing were done (`demoLead`): the guide waits at rest with them, and
  // still shows it after a long pause or when Leena demonstrates again. Decided once per exercise and logged.
  const demoSkipRef = useRef<{ ex: number; skip: boolean }>({ ex: -1, skip: false });
  const demoLead = (): number => {
    if (ghostRepCountRef.current !== 0) return 0;
    const ex = sessionQueue.getActiveQueueIndex();
    if (demoSkipRef.current.ex !== ex) {
      const id = sessionQueue.getActivePrescription()?.id ?? "";
      const c = coachRef.current;
      const d = c.demoNewOnlyOn && !capture ? demoDue(patientHistoryRef.current.exercises[id], new Date(), c.demoAwayDays) : { show: true, why: "shown to everyone (Coach Lab)" };
      demoSkipRef.current = { ex, skip: !d.show };
      writeDebugLog("info", "DEMO", `${id}: ${d.show ? "demonstrated first" : "no first demonstration"} (${d.why})`);
    }
    return demoSkipRef.current.skip ? DEMO_CYCLE_S : 0;
  };
  const pbSaidRef = useRef<Set<string>>(new Set()); // "that's your best yet" once per exercise
  const repPeakRef = useRef<number | null>(null); // highest angle in the rep under way (for misses)
  // v0.48.0: whether the rep under way went past the precaution's ceiling, and how high (reset when it is recorded).
  const ceilingRepRef = useRef<{ over: boolean; peak: number | null }>({ over: false, peak: null });
  const ceilingSaidRef = useRef(0);
  const takeCeiling = (slug: string, ceiling: number | null | undefined, rep: number, at: number, index: number) => {
    const cr = ceilingRepRef.current;
    const over = cr.over;
    if (over && ceiling != null) {
      brainRef.current.adaptations.push({ at: new Date(at).toISOString(), exercise: slug, index, situations: ["over_ceiling"], action: "flag_for_physio",
        detail: { note: `went past your precaution ceiling (${Math.round(ceiling)}°) on rep ${rep}, up to ${Math.round(cr.peak ?? ceiling)}°; told it was high enough` } });
    }
    ceilingRepRef.current = { over: false, peak: null };
    return over;
  };
  useEffect(() => {
    setCoachContext(() => ledgerRef.current.summary(Date.now()));
    return () => setCoachContext(null);
  }, []);
  // Post-session summary state — shown when all exercises complete
  const [sessionSummary, setSessionSummary] = useState<EndSummary | null>(null);

  useEffect(() => {
    globalSetDebugLog = setDebugLog;
    return () => { globalSetDebugLog = null; };
  }, []);

  useEffect(() => {
    const check = () => {
      setIsMobile(window.innerWidth < 768);
      setIsPortrait(window.innerHeight > window.innerWidth * 1.1);
    };
    check();
    window.addEventListener("resize", check);
    return () => window.removeEventListener("resize", check);
  }, []);

  const sessionQueue = useSessionQueue();
  const inferenceLoop = useInferenceLoop();
  // Keep ghost refs current on every render so the rAF loop reads fresh data
  ghostFrameRef.current       = inferenceLoop.frame;
  ghostSlugRef.current        = sessionQueue.getActivePrescription()?.id ?? "";
  ghostHoldMsRef.current      = sessionQueue.getActivePrescription()?.hold.durationMs ?? 5000;
  ghostTargetThreshRef.current  = sessionQueue.getActivePrescription()?.targetThreshold ?? null;
  ghostPrescriptionRef.current  = sessionQueue.getActivePrescription() ?? null;
  ghostActiveMetricRef.current  = inferenceLoop.activeMetricValue;
  // ghostCalibBaselineRef not needed — reading inferenceLoop.calibrationBaselineRef.current directly in tick
  ghostPhaseInfRef.current    = inferenceLoop.phase;
  ghostHoldRemRef.current     = inferenceLoop.holdRemainingMs;
  ghostRepCountRef.current    = inferenceLoop.repCount;
  const framingIntelligence = useFramingIntelligence(patientProfile, writeDebugLog as (level: string, category: string, message: string, detail?: string) => void, flowRef.current,
    conductorRef.current);
  const coachingBrain = useCoachingBrain();
  const patientContext = usePatientContext(patientProfile);

  // Keep patientContext profile in sync when user changes patient type
  useEffect(() => {
    patientContext.updatePatientProfile(patientProfile);
  }, [patientProfile]);

  // Session timer — runs while engine is running and not paused
  const sessionTimer = useSessionTimer(inferenceLoop.engineStatus === "running" && !isPaused && away.kind === "present");

  useEffect(() => {
    if (selectedSessionIds.length === 0 && sessions[0]) {
      setSelectedSessionIds([sessions[0].id]);
    }
  }, [sessions, selectedSessionIds.length]);

  // ============================================================
  // API TEST
  // ============================================================

  async function checkAiEngine(silent = false) {
    if (!silent) writeDebugLog("info", "API", "Testing AI engine…");
    setAiEngineStatus("checking");
    try {
      const response = await fetch("/api/coach", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: 'Reply with this exact JSON: {"status":"ok"}',
          system: "You are a test endpoint. Always respond with valid JSON only.",
          // v0.75.1: the route answers only a real session or a signed-in user; this runs before aiSessionId is set.
          ...(prescriptionId ? { sessionId: prescriptionId } : {}),
        })
      });
      if (!response.ok) {
        const errData = await response.json().catch(() => ({}));
        if (!silent) writeDebugLog("error", "API", "AI engine error: HTTP " + response.status, errData.error ?? "");
        setAiEngineStatus("error");
        return false;
      }
      const data = await response.json();
      if (data.text) {
        if (!silent) writeDebugLog("success", "API", "AI engine connected ✓");
        setAiEngineStatus("ok");
        return true;
      } else {
        if (!silent) writeDebugLog("error", "API", "Unexpected response", JSON.stringify(data).slice(0, 100));
        setAiEngineStatus("error");
        return false;
      }
    } catch (error) {
      if (!silent) writeDebugLog("error", "API", "AI engine unreachable", error instanceof Error ? error.message : String(error));
      setAiEngineStatus("error");
      return false;
    }
  }

  // ============================================================
  // QUEUE PREVIEW
  // ============================================================

  const selectedSessions = useMemo(
    () => sessions.filter((s) => selectedSessionIds.includes(s.id)),
    [sessions, selectedSessionIds]
  );

 const fullQueue = useMemo(() => {
  if (prescriptionQueue && prescriptionQueue.length > 0) {
    return prescriptionQueue.map((p) => ({
      id: p.id,
      displayName: p.name,
      // The Coach Lab's "other arm may move by" replaces the built-in limit.
      prescription: p.qualityLimits?.maxOppositeArmElevationDeg !== undefined
        ? { ...p, qualityLimits: { ...p.qualityLimits, maxOppositeArmElevationDeg: effectiveTolerances(p.tolerances, resolveCoachSettings(savedCoach)).otherArmAllowanceDeg } }
        : p,
      seconds: exerciseSeconds({ reps: p.repTarget, holdMs: p.hold?.durationMs ?? 2000 }),
      sessionName: sessionTitle ?? "Session",
    }));
  }
  return buildQueueFromSessions(selectedSessions, exercises);
}, [selectedSessions, exercises, prescriptionQueue, sessionTitle, savedCoach]);

  // ── Resuming (lib/session/resume.ts) ───────────────────────────────────
  // Within RESUME_DAYS (v0.63.0), a session left or finished early with exercises to go can be continued
  // from the first unfinished one. `runIndexes` maps the run's exercises
  // to their place in the full protocol; `doneIdx` is what is finished.
  const resume = useMemo(
    () => prescriptionId && prescriptionQueue
      ? resumePlan({ status: savedStatus, pauseReason: savedPauseReason, progress: savedProgress, total: fullQueue.length, now: new Date() })
      : { resumable: false, done: [] as number[], remaining: fullQueue.map((_, i) => i) },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [prescriptionId, savedStatus, savedPauseReason, savedProgress, fullQueue.length]);
  const [runIndexes, setRunIndexes] = useState<number[] | null>(null);
  const runIndexesRef = useRef<number[] | null>(null);
  runIndexesRef.current = runIndexes;
  const combinedQueue = useMemo(
    () => (runIndexes ? runIndexes.map((i) => fullQueue[i]).filter(Boolean) : fullQueue),
    [fullQueue, runIndexes]
  );
  // v0.77.0 (the architecture review): each exercise carries its form settings (lib/interpreter/formSettings.ts): its
  // tolerances (the patient's, else the clinic's), the clinic's resting-place settle time, and each arm's references
  // learned by this session's quick checks. They were module settings that one part could change under another.
  const formRefsRef = useRef<{ forwardRef: ArmRefs; sideRef: ArmRefs; straightRef: ArmRefs }>({
    forwardRef: { right: null, left: null }, sideRef: { right: null, left: null }, straightRef: { right: null, left: null } });
  const applyForms = () => {
    const c = coachRef.current, r = formRefsRef.current;
    for (const q of combinedQueueRef.current) {
      const t = effectiveTolerances(q.prescription.tolerances, c);
      q.prescription.form = makeForm({ maxPlaneDeg: t.sidewaysAllowanceDeg, holdSlipMs: t.holdSlipSeconds * 1000,
        restSettleMs: c.restSettleSeconds * 1000, easeFloorPct: c.easeFloorPct, struggleOn: c.struggleOn, bendArmUp: c.bendArmUp,
        // v0.124.0: the physio's "arm up and over the head" tick for this exercise (lib/brief/watchFor.ts).
        bendArmOver: !!q.prescription.brief?.watch?.includes("arm_over"), bendOverLine: c.armOverLine, bendOverFloor: c.armOverFloor,
        // v0.133.0: the struggle numbers (Coach Lab, "When a patient struggles").
        struggleStallMs: c.struggleStallSeconds * 1000, struggleMaxEases: c.struggleMaxEases, breatherMs: c.struggleBreatherSeconds * 1000,
        struggleFewerAfter: c.struggleFewerAfter, struggleMaxFewer: c.struggleMaxFewer, struggleMoveOnAfter: c.struggleMoveOnAfter,
        // v0.135.0: arm raises need the body upright (Coach Lab; off: not judged).
        ...(c.uprightOn ? { uprightTiltDeg: c.uprightTiltDeg, uprightLeanDeg: c.uprightLeanDeg } : {}),
        // v0.166.0: graded reps and the live target (Coach Lab, "Meeting the patient where they are").
        gradeOn: c.gradeOn, grade: gradeFromCoach(c),
        forwardRef: { ...r.forwardRef }, sideRef: { ...r.sideRef }, straightRef: { ...r.straightRef } });
    }
  };
  const clearFormRefs = () => {
    formRefsRef.current = { forwardRef: { right: null, left: null }, sideRef: { right: null, left: null }, straightRef: { right: null, left: null } };
    applyForms();
  };
  const combinedQueueRef = useRef(combinedQueue);
  combinedQueueRef.current = combinedQueue;
  // v0.85.0 (docs/COACH_PLAN.md C2): today's plan for each exercise with an approved coaching spec, asked for once
  // while the patient reads the welcome screen (app/api/coach/plan). It lands on the exercise's Brief (`brief.plan`,
  // shared by every copy of the prescription), so the intro says its aim and every prompt gets it; an exercise
  // started before it arrives runs as before. Kept for the results (`coach_plans`) and logged as PLAN-AI.
  const plansRef = useRef<SavedPlan[]>([]);
  // v0.86.0 (C3/C4): when and from what the plans were built, and how each goes live (lib/coach/planTrack.ts).
  const planBuiltRef = useRef<PlanBuilt | null>(null);
  const planTrackRef = useRef(new PlanTracker());
  const planLogRef = useRef<string[]>([]);
  const plansAskedRef = useRef(false);
  useEffect(() => {
    if (plansAskedRef.current || capture || !prescriptionId) return;
    const items = fullQueue.map((q) => q.prescription.brief ?? null);
    if (!items.some((b) => b?.spec)) return;
    plansAskedRef.current = true;
    const names = fullQueue.map((q) => q.displayName ?? q.prescription.name);
    const slugs = fullQueue.map((q) => q.prescription.id ?? "");
    const log = (line: string) => {
      if (sessionStartedAtMsRef.current) writeDebugLog("info", "PLAN-AI", line);
      else planLogRef.current.push(line);
    };
    fetch("/api/coach/plan", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId: prescriptionId, exercises: items, names, history: [...historyFacts(patientHistory, slugs), ...(brief?.lastReview ?? []), ...(repeatRound ? [repeatFact(repeatRound)!] : [])],
        goal: brief?.patient?.goal ?? null, profile: patientProfile.clinicalNotes ?? null }),
    }).then((r) => r.json()).then((res: { plans?: { index: number; plan: any }[]; basis?: any; model?: string; ms?: number; error?: string }) => {
      const got = Array.isArray(res?.plans) ? res.plans : [];
      planBuiltRef.current = { at: new Date().toISOString(), model: res?.model ?? null, ms: res?.ms ?? null, error: got.length ? null : res?.error ?? "no plan passed the checks", basis: res?.basis ?? null };
      for (const { index, plan } of got) {
        const b = fullQueue[index]?.prescription.brief;
        if (!b || !plan) continue;
        b.plan = plan;
        plansRef.current.push({ ...plan, slug: b.slug, name: names[index] ?? b.name, specVersion: b.specVersion ?? null, index });
        log(planLine(names[index] ?? b.name, plan));
      }
      log(got.length ? `${got.length} plan(s) from ${res.model ?? "?"} in ${res.ms ?? "?"} ms` : `No plans (${res?.error ?? "none passed the checks"}): exercises run as before`);
    }).catch((e) => {
      planBuiltRef.current = { at: new Date().toISOString(), model: null, ms: null, error: String(e?.message ?? e).slice(0, 200), basis: null };
      log(`No plans (${String(e?.message ?? e)}): exercises run as before`);
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fullQueue, capture, prescriptionId]);
  // v0.55.0: the arm checks, one arm at a time (both arms only for a session of both-arms raises).
  const reachChecks = useMemo(() => reachChecksFor(combinedQueue.map((q) => ({ slug: q.prescription.id ?? "", side: q.prescription.side }))), [combinedQueue]);
  reachChecksRef.current = reachChecks;
  /** v0.34.0: calibration (the quick check, or a group's scan) comes before this exercise. */
  const calibrationNext = (item: { prescription: { id?: string | null } }) => {
    const p = item.prescription as { id?: string | null; station?: string };
    const arm = reachOf(p.id) !== null;
    return (arm && scanPlanRef.current.needsReach(reachChecksRef.current.length)) || scanPlanRef.current.needsScan(scanKeyOf(p.id ?? "", p.station));
  };
  // v0.25.1 (the owner's walkthrough: a long silence after Begin felt broken): an opener said the moment Begin is
  // pressed, made ahead when the page loads, and a fixed closing line that says the camera is starting.
  // v0.27.0: said by Leena, who introduces herself on the patient's first session (lib/coach/leena.ts).
  const openerLine = useMemo(
    () => openerFor(patientName ? patientName.split(" ")[0] : "", new Date().getHours(), !patientHistory.sessions),
    [patientName, patientHistory.sessions]
  );
  // v0.103.0 (docs/LEENA.md Part 8 M2): one set-up plan before Begin, from the stations and their positioning specs,
  // the profile, and the memory of earlier sessions (lib/setup/setupPlan.ts). Shown on the welcome screen, its first
  // position said as the camera comes on, logged at Begin. Advice only: placement still decides from the camera.
  const setupPlan = useMemo(() => {
    const m = initialPatientProfile?.mobility ?? {};
    return makeSetupPlan({ stations: stationsOf(combinedQueue.map((q) => q.prescription)), mobility: m,
      memory: capture ? null : lastSetup, standOffer: capture ? null : standAsk(m) });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [combinedQueue, lastSetup]);
  const cameraLine = useMemo(() => {
    const full = combinedQueue.some((q) => positionSetupFor(q.prescription).coverage === "full_body");
    // v0.32.0 (the owner's run A-5EB18B58): no outline instructions before the camera is on and she has seen the
    // patient; she only says she is turning it on to see them (the outline comes once she knows how they sit or stand).
    // v0.48.0: a volume tip first for a patient who is hard of hearing (the Brief's communication needs).
    const tip = brief?.patient.communication ? hearingTip(brief.patient.communication) : null;
    // v0.128.0 (lib/coach/opening.ts cameraWords, run A-E8A38423: the opening ran over a minute): only what they need
    // now. The look at the set-up and "set up the way you did last time" are no longer said here.
    return cameraWords({ full, hearing: tip, setup: setupPlan.say && !capture ? setupPlan.say : null,
      video: !!sessionVideo && !capture, stop: coach.stopSignalOn && !capture ? STOP_TELL_LINE : null });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [combinedQueue, coach.visionOn, sessionVideo, coach.stopSignalOn, setupPlan]);
  useEffect(() => {
    if (prescriptionId && coach.naturalVoice) preloadLines([openerLine, cameraLine]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prescriptionId, openerLine, cameraLine]);
  const queueLenRef = useRef(0);
  queueLenRef.current = combinedQueue.length;
  const restBoundaries = useMemo(
    () => runIndexes
      ? fullBoundaries.map((b) => ({ ...b, afterIndex: runIndexes.indexOf(b.afterIndex) })).filter((b) => b.afterIndex >= 0 && b.afterIndex < runIndexes.length - 1)
      : fullBoundaries,
    [fullBoundaries, runIndexes]
  );
  const [doneIdx, setDoneIdx] = useState<number[]>([]);
  const doneIdxRef = useRef<number[]>([]);
  const [pendingBegin, setPendingBegin] = useState(false);
  /** The run's exercise i, as its place in the full protocol. */
  // v0.136.0 (lib/session/seeWatch.ts): exercises skipped because Leena couldn't see the patient. `skipping` marks the
  // completion under way as a skip (not done); `retries` maps a retry's queue index to its place in the full protocol;
  // `skipped` the full indexes skipped and not since done.
  // v0.155.0: `why` says which watch skipped a retry's exercise ("count": tries that kept not counting), for its words.
  const seeSkipRef = useRef<{ skipping: boolean; retries: Map<number, number>; skipped: Set<number>; why: Map<number, "see" | "count">; pendingWhy: "see" | "count" }>({ skipping: false, retries: new Map(), skipped: new Set(), why: new Map(), pendingWhy: "see" });
  const fullIndexOf = (i: number) => seeSkipRef.current.retries.get(i) ?? (runIndexesRef.current ? runIndexesRef.current[i] ?? i : i);

  // Save where the patient is (app/api/session/progress: patients are not
  // signed in, so this goes through the server).
  // Each finished exercise's recording goes up for replay tests (lib/testing/recording.ts).
  const sendRecordings = useCallback(() => {
    if (!prescriptionId) return;
    for (const rec of inferenceLoop.takeRecordings()) {
      // v0.72.0: Leena's figure and voice during it, on the recording's clock (lib/replay/sessionTrack.ts).
      const last = rec.frames.length ? rec.frames[rec.frames.length - 1][0] : 0;
      const g = guideTrackRef.current;
      rec.tracks = tracksFor(voiceTrackRef.current.all(), g.allSamples(), g.allGestures(), rec.startedAt, rec.startedAt + last);
      void uploadRecording(prescriptionId, rec, (ok, msg) => writeDebugLog(ok ? "info" : "warning", "RECORDING", msg));
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prescriptionId]);
  const postProgress = useCallback((status: "in_progress" | "paused" | "completed", done: number[], reason?: string) => {
    if (!prescriptionId || !prescriptionQueue) return;
    // v0.95.0: an extra round leaves the assignment as it is (completed); its run is saved with the results.
    if (repeatRound) { writeDebugLog("info", "PROGRESS", `Not saved: extra round ${repeatRound} (the assignment stays ${status === "completed" ? "completed" : "as it was"})`); return; }
    void fetch("/api/session/progress", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      keepalive: true,
      body: JSON.stringify({ sessionId: prescriptionId, status, progress: { done, total: fullQueue.length }, reason }),
    }).then(async (r) => {
      if (r.ok) writeDebugLog("info", "PROGRESS", `Saved: ${status}${reason ? ` (${reason})` : ""}, done ${done.length}/${fullQueue.length}`);
      else writeDebugLog("error", "PROGRESS", `Save failed: HTTP ${r.status}`, await r.text().catch(() => ""));
    }).catch((e) => writeDebugLog("error", "PROGRESS", "Save failed", String(e)));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prescriptionId, prescriptionQueue, fullQueue.length, repeatRound]);

  const combinedGoal = useMemo(
    () => inferSessionGoal(combinedQueue.map((i) => i.id)),
    [combinedQueue]
  );

  const combinedTotalReps = useMemo(
    () => combinedQueue.reduce((s, i) => s + i.prescription.repTarget, 0),
    [combinedQueue]
  );

  const combinedDurationSeconds = useMemo(
    () => combinedQueue.reduce((s, i) => s + i.seconds, 0),
    [combinedQueue]
  );

  // ============================================================
  // CALLBACKS
  // ============================================================

  // Per-exercise accumulators for session results writing
  // Key = sequence index in queue, value = array of per-rep values
  const exercisePeakMetricsRef = useRef<Record<number, number[]>>({});
  const exerciseHoldDurationsRef = useRef<Record<number, number[]>>({});
  // Per-exercise landmark confidence — snapshotted continuously in feedFrame, locked at exercise complete
  const exerciseLandmarkConfidenceRef = useRef<Record<number, number | null>>({});
  // Rolling snapshot of current confidence — updated every feedFrame tick so we never
  // read a stale/reset value at exercise completion time
  const liveConfidenceSnapshotRef = useRef<number | null>(null);
  // Throttle the FRAMING_SNAP debug log to once every 2s
  const lastFramingSnapMsRef = useRef<number>(0);
  // v0.156.0: in a knee exercise, the try's 3D knee peak beside the 2D one, for the log (lib/biomechanics/world3d.ts knee3D).
  const knee3dWords = (slug: string | null | undefined, peak2d: number | null): string => {
    if (movementOf(slug) !== "knee_extension") return "";
    const pk = inferenceLoop.getKnee3DPeak();
    const f = (v: number | null) => (v === null ? "?" : `${Math.round(v)}°`);
    return ` · 3D knee peak right ${f(pk.right)}, left ${f(pk.left)}${peak2d !== null ? ` (2D peak ${Math.round(peak2d)}°)` : ""}`;
  };
  // Per-rep timeline — one entry per rep (success or failure) for movement_timeline jsonb
  type RepTimelineEntry = {
    rep: number; outcome: "success" | "failed"; failureReason: string | null;
    peakRomDeg: number | null; holdMs: number | null; timestampMs: number;
      lines?: RepLines; // v0.77.0: what it was judged against (lib/interpreter/formSettings.ts repLines)
  };
  const exerciseRepTimelineRef = useRef<Record<number, RepTimelineEntry[]>>({});
  const readinessEvaluator = useCallback((frame: any, features: any, prescription: any) => {
    const r = evaluateReadiness({ frame, features, prescription, averageBrightness: null });
    return { ready: r.ready, message: r.message };
  }, []);

  const coachingCallbacks = useMemo(() => ({
    onRepCompleted: (nowMs: number, peakMetric: number | null, holdDurationMs: number | null) => {
      const prescription = sessionQueue.getActivePrescription();
      const exerciseCtx = patientContext.getCurrentExerciseContext();
      const metricVal = inferenceLoop.activeMetricValue;
      const tgtThresh = prescription?.targetThreshold ?? null;
      const romMin = (prescription as any)?.romAcceptableMin ?? null;
      const romNorm = (prescription as any)?.romNormDegrees ?? null;
      const romTarget = (prescription as any)?.romTargetDegrees ?? null;
      const encourage = (prescription as any)?.encourageThreshold ?? null;
      writeDebugLog("info", "COACHING", "Rep completed event fired", "prescription=" + (prescription?.id ?? "null") + " ctx=" + (exerciseCtx ? "ok" : "null") + " repCount=" + ((exerciseCtx?.repCount ?? 0) + 1));
      writeDebugLog("success", "REP_CYCLE",
        "✓ REP COMPLETE #" + ((exerciseCtx?.repCount ?? 0) + 1),
        "metric=" + (metricVal?.toFixed(1) ?? "?") + "° | peak=" + (peakMetric?.toFixed(1) ?? "?") + "° | targetThresh=" + (tgtThresh?.toFixed(1) ?? "?") + "° | physioTarget=" + (romTarget ?? "population") + "° | romMin=" + (romMin ?? "?") + "°"
      );
      const rcEntryRep: RepCycleEntry = {
        id: `${nowMs}-${Math.random().toString(36).slice(2,5)}`,
        time: new Date().toLocaleTimeString("en-CA", { hour: "2-digit", minute: "2-digit", second: "2-digit", fractionalSecondDigits: 2 }),
        event: "REP COMPLETE",
        metricValue: metricVal, targetThreshold: tgtThresh,
        startThreshold: prescription?.startThreshold ?? null,
        romAcceptableMin: romMin, romNormDegrees: romNorm,
        romTargetDegrees: romTarget, encourageThreshold: encourage,
        repCount: (exerciseCtx?.repCount ?? 0) + 1,
        detail: "metric=" + (metricVal?.toFixed(1) ?? "?") + "° | peak=" + (peakMetric?.toFixed(1) ?? "?") + "° | targetThresh=" + (tgtThresh?.toFixed(1) ?? "?") + "° | physioTarget=" + (romTarget !== null ? romTarget + "°" : "population") + " | encourage=" + (encourage !== null ? encourage + "°" : "none") + " | romMin=" + (romMin ?? "?") + "° | romNorm=" + (romNorm ?? "?") + "°",
      };
      repCycleLogRef.current = [rcEntryRep, ...repCycleLogRef.current].slice(0, 100);
      setRepCycleLog([...repCycleLogRef.current]);
      if (!prescription || !exerciseCtx) { writeDebugLog("error", "COACHING", "onRepCompleted BLOCKED — null ctx or prescription"); return; }
      recordRepCompleted(exerciseCtx.repCount, nowMs);

      // Accumulate peak metric and hold duration for this exercise
      const queueIdx = sessionQueue.getActiveQueueIndex?.() ?? 0;
      if (peakMetric !== null) {
        if (!exercisePeakMetricsRef.current[queueIdx]) exercisePeakMetricsRef.current[queueIdx] = [];
        exercisePeakMetricsRef.current[queueIdx].push(peakMetric);
      }
      if (holdDurationMs !== null) {
        if (!exerciseHoldDurationsRef.current[queueIdx]) exerciseHoldDurationsRef.current[queueIdx] = [];
        exerciseHoldDurationsRef.current[queueIdx].push(holdDurationMs);
      }
      // Accumulate per-rep timeline entry
      if (!exerciseRepTimelineRef.current[queueIdx]) exerciseRepTimelineRef.current[queueIdx] = [];
      exerciseRepTimelineRef.current[queueIdx].push({
        rep: (exerciseCtx?.repCount ?? 0) + 1,
        outcome: "success",
        failureReason: null,
        peakRomDeg: peakMetric !== null ? Math.round(peakMetric * 10) / 10 : null,
        holdMs: holdDurationMs,
        timestampMs: nowMs,
        lines: repLines(prescription),
      });
      logTransition();
      writeDebugLog("info", "REP", `Rep ${(exerciseCtx?.repCount ?? 0) + 1} counted, judged against ${linesWords(repLines(prescription))}${knee3dWords(prescription?.id, peakMetric)}`);

      // coachingBrain.onRepCompleted expects 0-indexed repCount (pre-increment).
      // Pass exerciseCtx captured BEFORE recordRepOutcome increments it.
      // recordRepOutcome is called after so patientContext sentiment/fatigue
      // state stays accurate, but the brain gets the value it was designed for.
      writeDebugLog("info", "COACHING", "Calling coachingBrain.onRepCompleted");
      setVoiceRef.current.attemptEnded(Date.now(), true);
      // v0.144.0 (docs/SESSION_SPEC.md, rep count): the number, with praise every 2 or 3 reps or after a rep clearly
      // higher than any before it in the set (lib/coaching/repCount.ts).
      const goodRep = isGoodRep(peakMetric ?? repPeakRef.current, (ledgerRef.current.current?.reps ?? []).filter((r) => r.ok).map((r) => r.peak),
        prescription.targetThreshold >= prescription.startThreshold);
      coachingBrain.onRepCompleted({ prescription, patientProfile, exerciseContext: exerciseCtx, nowMs,
        // v0.147.0: always the short line; the number only with repCountOn (off by default: it sounded like a countdown).
        count: { good: goodRep, numbers: coachRef.current.repCountOn, held: !!prescription.hold?.required && (prescription.hold?.durationMs ?? 0) > 0 } });
      // v0.88.0: a rep counted at the patient's limit gets its own praise (lib/coaching/struggle.ts).
      const sw = inferenceLoop.struggle();
      if (sw?.easedPending) {
        sw.easedPending = false;
        const text = EASED_LINES[easedSaidRef.current++ % EASED_LINES.length];
        sayInSet({ kind: "praise", text, tag: "eased", join: true, maxWaitMs: 5000 }, { source: "rep", text, maxWaitMs: 5000 });
      }
      // v0.167.0: a partial rep's "That one counts", or "That's the full movement" (lib/coaching/gradeWords.ts).
      for (const g of gradeAfterRepRef.current.splice(0))
        sayInSet({ kind: "praise", text: g.text, tag: g.tag, join: true, maxWaitMs: 5000 }, { source: "rep", text: g.text, maxWaitMs: 5000 });
      patientContext.recordRepOutcome("success", null, holdDurationMs);
      planTrackRef.current.rep({ ok: true, reason: null, at: nowMs });
      ledgerRef.current.addRep({ ok: true, reason: null, peak: peakMetric ?? repPeakRef.current, heldMs: holdDurationMs, at: nowMs,
        overCeiling: takeCeiling(prescription.id, prescription.brief?.ceiling, (ledgerRef.current.current?.reps.length ?? 0) + 1, nowMs, ledgerRef.current.current?.index ?? 0) });
      captureBumpRef.current();
      if (visionOn()) visionRef.current.rep(Date.now(), prescription.id ?? "", true, []);
      {
        // v0.23.0: a counted rep higher than any in earlier sessions is celebrated, once per exercise.
        const slugPb = prescription.id;
        const peakPb = peakMetric ?? repPeakRef.current;
        if (!pbSaidRef.current.has(slugPb) && isPersonalBest(patientHistory, slugPb, peakPb)) {
          pbSaidRef.current.add(slugPb);
          writeDebugLog("success", "HISTORY", `Personal best: ${slugPb} ${peakPb?.toFixed(1)} (was ${patientHistory.exercises[slugPb]?.best?.toFixed(1)})`);
          sayInSet({ kind: "praise", text: "That's your best yet! Brilliant.", source: "celebrate", key: "pb", tag: "pb", join: true },
            { source: "celebrate", text: "That's your best yet! Brilliant.", key: "pb" });
        }
      }
      {
        // Between reps, the AI has a word only when the record shows something.
        // v0.44.0: with Leena's brain on, it decides at calm moments instead (the tick, lib/brain).
        const why = coachRef.current.brainOn ? null : ledgerRef.current.noteDue();
        if (why) {
          writeDebugLog("info", "COACHING", `AI note asked: ${why}`);
          coachingBrain.onCoachNote({ prescription, patientProfile, exerciseContext: exerciseCtx, note: NOTE_ASK[why], nowMs });
        }
      }
    },
    onRepFailed: (failureReason: string, nowMs: number) => {
      const prescription = sessionQueue.getActivePrescription();
      const exerciseCtx = patientContext.getCurrentExerciseContext();
      writeDebugLog("warning", "COACHING", "Rep failed: " + failureReason, "ctx=" + (exerciseCtx ? "ok" : "null"));
      if (!prescription || !exerciseCtx) return;
      recordRepFailed(failureReason, exerciseCtx.repCount, nowMs);
      patientContext.recordRepOutcome("failed", failureReason, null);
      planTrackRef.current.rep({ ok: false, reason: failureReason, at: nowMs });
      ledgerRef.current.addRep({ ok: false, reason: failureReason, peak: repPeakRef.current ?? inferenceLoop.activeMetricValue, heldMs: null, at: nowMs,
        overCeiling: takeCeiling(prescription.id, prescription.brief?.ceiling, (ledgerRef.current.current?.reps.length ?? 0) + 1, nowMs, ledgerRef.current.current?.index ?? 0) });
      captureBumpRef.current();
      if (visionOn()) {
        const trig = visionRef.current.rep(Date.now(), prescription.id ?? "", false, (ledgerRef.current.current?.reps ?? []).filter((r) => !r.ok).map((r) => r.reason ?? "?"));
        if (trig) void lookForRef.current(trig, ghostFrameRef.current?.landmarks);
      }
      setVoiceRef.current.attemptEnded(Date.now(), false);
      coachingBrain.onRepFailed({ prescription, patientProfile, exerciseContext: exerciseCtx, failureReason, nowMs });
      // Accumulate per-rep timeline entry for failed rep
      const failedQueueIdx = sessionQueue.getActiveQueueIndex?.() ?? 0;
      if (!exerciseRepTimelineRef.current[failedQueueIdx]) exerciseRepTimelineRef.current[failedQueueIdx] = [];
      exerciseRepTimelineRef.current[failedQueueIdx].push({
        rep: exerciseCtx.repCount + 1,
        outcome: "failed",
        failureReason,
        peakRomDeg: inferenceLoop.activeMetricValue !== null ? Math.round(inferenceLoop.activeMetricValue * 10) / 10 : null,
        holdMs: null,
        timestampMs: nowMs,
        lines: repLines(prescription),
      });
      logTransition();
      writeDebugLog("info", "REP", `Rep ${exerciseCtx.repCount + 1} missed (${failureReason}), judged against ${linesWords(repLines(prescription))}${knee3dWords(prescription?.id, null)}`);
    },
    onHoldStarted: (holdRequiredMs: number, nowMs: number) => {
      const prescription = sessionQueue.getActivePrescription();
      const exerciseCtx = patientContext.getCurrentExerciseContext();
      const metricVal = inferenceLoop.activeMetricValue;
      const tgtThresh = prescription?.targetThreshold ?? null;
      const strtThresh = prescription?.startThreshold ?? null;
      const romMin = (prescription as any)?.romAcceptableMin ?? null;
      const romNorm = (prescription as any)?.romNormDegrees ?? null;
      const romTarget = (prescription as any)?.romTargetDegrees ?? null;
      const encourage = (prescription as any)?.encourageThreshold ?? null;
      writeDebugLog("info", "COACHING", "Hold started (" + holdRequiredMs + "ms)");
      writeDebugLog("success", "REP_CYCLE",
        "⏱ HOLD START | metric=" + (metricVal?.toFixed(1) ?? "?") + "° targetThresh=" + (tgtThresh?.toFixed(1) ?? "?") + "°",
        "physioTarget=" + (romTarget !== null ? romTarget + "°" : "population") + " | encourage=" + (encourage !== null ? encourage + "°" : "none") + " | romMin=" + (romMin ?? "?") + "° | romNorm=" + (romNorm ?? "?") + "° | startThresh=" + (strtThresh ?? "?") + "° | rep=" + (exerciseCtx?.repCount ?? "?") + " | ex=" + (prescription?.id ?? "?")
      );
      // Add to rep cycle log
      const rcEntry: RepCycleEntry = {
        id: `${nowMs}-${Math.random().toString(36).slice(2,5)}`,
        time: new Date().toLocaleTimeString("en-CA", { hour: "2-digit", minute: "2-digit", second: "2-digit", fractionalSecondDigits: 2 }),
        event: "HOLD START",
        metricValue: metricVal, targetThreshold: tgtThresh,
        startThreshold: strtThresh, romAcceptableMin: romMin, romNormDegrees: romNorm,
        romTargetDegrees: romTarget, encourageThreshold: encourage,
        repCount: exerciseCtx?.repCount ?? 0,
        detail: "metric=" + (metricVal?.toFixed(1) ?? "?") + "° | targetThresh=" + (tgtThresh?.toFixed(1) ?? "?") + "° | physioTarget=" + (romTarget !== null ? romTarget + "°" : "population") + " | encourage=" + (encourage !== null ? encourage + "°" : "none") + " | romMin=" + (romMin ?? "?") + "° | romNorm=" + (romNorm ?? "?") + "°",
      };
      repCycleLogRef.current = [rcEntry, ...repCycleLogRef.current].slice(0, 100);
      setRepCycleLog([...repCycleLogRef.current]);
      if (!prescription || !exerciseCtx) return;
      recordHoldStarted(holdRequiredMs, nowMs);
      coachingBrain.onHoldStarted({ prescription, patientProfile, exerciseContext: exerciseCtx, holdRequiredMs, nowMs,
        numbers: coachRef.current.holdNumbersOn, words: !coachRef.current.repCountOn });
    },
    onExerciseStarted: (nowMs: number) => {
      // v0.104.3 (run A-84145236): resuming restarts the rep loop, which fired the intro again on every resume.
      if (resumingRef.current) { resumingRef.current = false; writeDebugLog("info", "COACHING", "Resumed: the exercise isn't introduced again"); return; }
      const prescription = sessionQueue.getActivePrescription();
      const exerciseCtx = patientContext.getCurrentExerciseContext();
      writeDebugLog("info", "COACHING", "Exercise started: " + (prescription?.name ?? "unknown"), "ctx=" + (exerciseCtx ? "ok" : "null") + " prescription=" + (prescription?.id ?? "null"));
      if (!prescription) { writeDebugLog("error", "COACHING", "onExerciseStarted — prescription is null"); return; }
      if (!exerciseCtx) {
        writeDebugLog("warning", "COACHING", "onExerciseStarted — ctx null, retrying in 300ms");
        // Retry once after a short delay to allow React state to settle
        window.setTimeout(() => {
          const retryCtx = patientContext.getCurrentExerciseContext();
          const retryPrescription = sessionQueue.getActivePrescription();
          writeDebugLog("info", "COACHING", "onExerciseStarted retry: ctx=" + (retryCtx ? "ok" : "still null"));
          if (retryCtx && retryPrescription) {
            coachingBrain.onExerciseStarted({ prescription: retryPrescription, patientProfile, exerciseContext: retryCtx, nowMs: Date.now() });
          }
        }, 300);
        return;
      }
      ledgerRef.current.startExercise({
        index: sessionQueue.getActiveQueueIndex?.() ?? 0, total: queueLenRef.current, name: prescription.name,
        slug: prescription.id ?? "", side: prescription.side ?? null, target: prescription.targetThreshold ?? null,
        holdMs: prescription.hold?.durationMs ?? 0, repTarget: prescription.repTarget, at: nowMs,
        brief: prescription.brief ?? null,
      });
      if (prescription.brief?.plan) {
        planTrackRef.current.start(sessionQueue.getActiveQueueIndex?.() ?? 0, prescription.id ?? "", prescription.name, prescription.brief.plan, prescription.brief.spec ?? null, nowMs);
        writeDebugLog("info", "PLAN-AI", `Working to the plan: "${prescription.brief.plan.aim}"`);
      }
      // v0.140.0 (the owner: "a well defined rule"): the intro is the fixed announcement (lib/coaching/announce.ts):
      // which exercise of how many, its simple and proper names, how to do it, the hold and the reps.
      const qiA = sessionQueue.getActiveQueueIndex?.() ?? 0;
      const announce = coachRef.current.announceOn ? announceLine({
        slug: prescription.id ?? "", name: sessionQueue.getActiveQueue()[qiA]?.displayName ?? prescription.name,
        side: prescription.side ?? null, index: qiA, total: queueLenRef.current, retry: seeSkipRef.current.retries.has(qiA),
        repTarget: prescription.repTarget, holdMs: prescription.hold?.durationMs ?? 0,
        // v0.142.0: the proper name only the first time (no earlier session with this exercise).
        firstTime: (patientHistoryRef.current.exercises[prescription.id ?? ""]?.times ?? 0) === 0,
      }) : null;
      if (announce) writeDebugLog("info", "COACHING", `Exercise announcement: "${announce}"`);
      coachingBrain.onExerciseStarted({ prescription, patientProfile, exerciseContext: exerciseCtx, nowMs, announce });
    },
          feedFrame: (params: { phase: string; repCount: number; holdElapsedMs: number | null; holdRequiredMs: number | null; primaryIssue: string; armElevation?: number | null; nowMs: number; }) => {
      const prescription = sessionQueue.getActivePrescription();
      const exerciseCtx = patientContext.getCurrentExerciseContext();
      if (!prescription || !exerciseCtx) return;
      // Snapshot running confidence average — sampled in ghost rAF tick every frame
      const confNow = framingIntelligence.getLandmarkConfidencePct();
      if (confNow !== null) liveConfidenceSnapshotRef.current = confNow;
      recordSnapshot({
        nowMs: params.nowMs,
        phase: params.phase,
        repCount: params.repCount,
        repTarget: prescription.repTarget,
        activeMetricValue: params.armElevation ?? null,
        holdElapsedMs: params.holdElapsedMs,
        holdRequiredMs: params.holdRequiredMs,
        primaryIssue: params.primaryIssue
      });
      coachingBrain.feedFrame({ ...params, prescription, patientProfile, exerciseContext: exerciseCtx });
    }
  }), [sessionQueue, patientProfile, patientContext, coachingBrain]);

  // Keep a stable ref to coachingCallbacks so the inference loop
  // always calls the latest version — avoids stale closure bug
  const coachingCallbacksRef = useRef(coachingCallbacks);
  // v0.58.0: side bends. A switch is said once the patient is back in the middle; an eased target is encouraged
  // ("lean a little bit more…") and kept for the physio as an adaptation.
  // v0.71.0 (run A-8A613FCB): the arm settled at a new resting place after a rep (lib/engine/restSettle.ts).
  const restSettledRef = useRef<(ev: Settled) => void>(() => {});
  restSettledRef.current = (ev) => {
    const p = sessionQueue.getActivePrescription();
    writeDebugLog("info", "REST", `Arm settled at ${ev.rest.toFixed(0)}° after a rep: finish ${ev.was.finish.toFixed(0)}° -> ${ev.finish.toFixed(0)}°, start ${ev.was.start.toFixed(0)}° -> ${ev.start.toFixed(0)}°`);
    if (p) learn("rest", restLine(p.name, ev.rest, "the arm rested higher between reps"));
  };
  const sideBendRef = useRef<(ev: SideBendEvent, nowMs: number) => void>(() => {});
  sideBendRef.current = (ev, nowMs) => {
    const p = sessionQueue.getActivePrescription();
    const slug = p?.id ?? "";
    if (ev.kind === "switch") {
      writeDebugLog("info", "BEND", `Switched to the ${ev.to} (target ${ev.target}°)${ev.afterMisses ? ` after ${ev.afterMisses} misses on the other side` : ""}`);
      const line = ev.afterMisses ? moveOnLine(ev.to, slug) : switchLine(ev.to, slug);
      // v0.165.1 (run A-38ECBED2): the new side must be heard: ranked with praise (it may cut a lower line), at any
      // moment but the hold, kept against newer lines and the next lean (SetLine.keep), and in place of a miss's line.
      sayInSet({ kind: "praise", text: line, tag: "switch", keep: true, maxWaitMs: 8000, phases: ["ready", "lifting", "top", "lowering", "complete"] },
        { source: "coach", text: line, maxWaitMs: 8000 });
      return;
    }
    if (ev.kind === "retry") {
      // v0.162.1: a miss on an alternating exercise is tried again on the same side (her correction says how).
      writeDebugLog("info", "BEND", `Missed: the ${ev.side} side again (miss ${ev.misses} in a row there)`);
      return;
    }
    if (ev.kind === "armEase") {
      // v0.128.0 (lib/exercises/sideBendFlow.ts easedOver): the hand over the head eased to where this patient reaches.
      writeDebugLog("info", "BEND", `Eased the arm over the head ${ev.from} -> ${ev.to} (the hand usually at ${ev.usual} at the top, ease ${ev.n})`);
      const cur = ledgerRef.current.current;
      brainRef.current.adaptations.push({ at: new Date(Date.now()).toISOString(), exercise: slug, index: cur?.index ?? 0, situations: ["stopped_short"], action: "ease",
        detail: { note: `the reaching hand kept dipping under the over-the-head line (usually ${ev.usual} torso lengths over the nose, line ${ev.from}), so the line was eased to ${ev.to} (never under ${ARM_FLOOR})` },
        say: armEaseLine(ev.n), why: "the arm over the head on a side bend, missed" });
      sayInSet({ kind: "praise", text: armEaseLine(ev.n), tag: "armEase", maxWaitMs: 4000 }, { source: "rep", text: armEaseLine(ev.n), maxWaitMs: 4000 });
      return;
    }
    writeDebugLog("info", "BEND", `Eased the ${ev.side} target ${ev.from}° -> ${ev.to}° ${ev.live ? "during the lean (held short)" : "after a miss"} (reached ${ev.peak}°, physio's ${ev.base}°, ease ${ev.n})`);
    // v0.169.0: eased during the lean: the hold starts now, so she says so (the after-miss words ask for more).
    const easeSay = ev.live ? liveEaseLine(ev.n) : easeLine(ev.side, ev.n);
    const cur = ledgerRef.current.current;
    if (cur && cur.slug === slug) cur.target = ev.to;
    brainRef.current.adaptations.push({ at: new Date(Date.now()).toISOString(), exercise: slug, index: cur?.index ?? 0, situations: ["stopped_short"], action: "ease",
      detail: { target: ev.to, side: ev.side, note: `the ${ev.side} lean stopped short (${ev.peak}° of ${ev.from}°), so its target was eased to ${ev.to}° (the physio's ${ev.base}°, never below ${Math.round(ev.base * 75) / 100}°)` },
      say: easeSay, why: ev.live ? "a side bend held short of the target" : "near miss on a side bend" });
    sayInSet({ kind: "praise", text: easeSay, tag: "ease", maxWaitMs: 4000 }, { source: "rep", text: easeSay, maxWaitMs: 4000 });
    void nowMs;
  };
  // v0.88.0 (lib/coaching/struggle.ts, the owner after run A-25DE63B1: "what will a real physio do … it's ok, you are
  // doing great, bring it down, take a breather and let's try again"): a lift that stalls short of the target.
  const breatherUntilRef = useRef<number | null>(null);
  const breathersRef = useRef(0);
  const easedSaidRef = useRef(0);
  // v0.127.0 (lib/session/stuckExplain.ts): Leena can't get the exercise going: she says why, and it is recorded
  // (NOT COUNTING, shown in the setup report). She waits for her own line to finish rather than cut it off.
  const explainRef = useRef<(ex: Explain) => void>(() => {});
  explainRef.current = (ex) => {
    writeDebugLog("warning", "NOT COUNTING", stuckRecord(ex));
    if (ex.say) sayInSet({ kind: "correction", text: ex.say, tag: `stuck_${ex.why}`, whileHeld: true, maxWaitMs: 8000 },
      { source: "correction", text: ex.say, maxWaitMs: 8000 });
  };
  // ── v0.136.0: Leena can't see the patient well enough (lib/session/seeWatch.ts) ──
  // A tip for the cause she measured, "That's better" once it clears, and after too long an apology and a skip (tried
  // once more at the end where the coach allows). Never another exercise in its place: only the physio prescribes.
  const seeEvRef = useRef<(e: SeeEvent) => void>(() => {});
  seeEvRef.current = (e) => {
    const p = sessionQueue.getActivePrescription();
    const qi = sessionQueue.getActiveQueueIndex();
    const name = sessionQueue.getActiveQueue()[qi]?.displayName ?? p?.name ?? "this exercise";
    const push = (action: string, detail: Record<string, unknown>, say: string | null, why: string) =>
      brainRef.current.adaptations.push({ at: new Date().toISOString(), exercise: p?.id ?? "", index: ledgerRef.current.current?.index ?? qi,
        situations: ["cant_see"], action, detail, say, why } as any);
    if (e.kind === "tip") {
      writeDebugLog("warning", "SEE", `Can't see the patient well (${e.cause.replace("_", " ")}): tip ${e.n}`);
      voice.say({ source: "system", key: "see", text: e.line, interrupt: true });
      const what: Record<string, string> = { side_right: "step away from what's on their right", side_left: "step away from what's on their left",
        dark: "turn on a light", closer: "step closer to the camera", light: "add light in front and a plain background" };
      push("tip", { cause: e.cause, note: `the camera kept losing them in ${name}: asked them to ${what[e.cause] ?? e.cause}` }, e.line, "couldn't see them: a tip");
    } else if (e.kind === "better") {
      writeDebugLog("info", "SEE", "Seeing the patient clearly again");
      voice.say({ source: "system", key: "see", text: e.line });
    } else {
      const retry = coachRef.current.seeRetryAtEnd && !seeSkipRef.current.retries.has(qi);
      const line = skipLine(name, retry);
      const secs = Math.round(e.lostMs / 1000);
      writeDebugLog("warning", "SEE", `Couldn't see the patient for ${secs} s in ${name} (${e.tips} tips): skipped${retry ? ", to try again at the end" : ""}`);
      push("skip", { name, retry, lostSeconds: secs, tips: e.tips,
        note: `couldn't see them well enough in ${name} for ${secs} s${e.tips ? ` after ${e.tips} tip${e.tips > 1 ? "s" : ""}` : ""}, so Leena skipped it${retry ? " to try again at the end" : seeSkipRef.current.retries.has(qi) ? " (its second try)" : ""}` },
        line, "couldn't see them: skipped");
      planTrackRef.current.finish(Date.now(), "moved_on");
      sayInSet({ kind: "wrapup", text: line, tag: "see_skip", whileHeld: true }, { source: "wrapup", text: line });
      seeSkipRef.current.skipping = true;
      seeSkipRef.current.pendingWhy = "see";
      handleExerciseCompleteRef.current();
    }
  };
  // ── v0.155.0: tries that keep not counting (lib/session/noCountWatch.ts) ──
  // One tip, then: it's fine, leave it and (where the clinic allows) come back to it at the end, through the see skip's
  // path (not marked done, appended once to the queue). The physio's alert says how close the tries came.
  const noCountEvRef = useRef<(e: NoCountEvent) => void>(() => {});
  noCountEvRef.current = (e) => {
    const p = sessionQueue.getActivePrescription();
    const qi = sessionQueue.getActiveQueueIndex();
    const name = sessionQueue.getActiveQueue()[qi]?.displayName ?? p?.name ?? "this exercise";
    const push = (action: string, detail: Record<string, unknown>, say: string | null, why: string) =>
      brainRef.current.adaptations.push({ at: new Date().toISOString(), exercise: p?.id ?? "", index: ledgerRef.current.current?.index ?? qi,
        situations: ["no_count"], action, detail, say, why } as any);
    if (e.kind === "tip") {
      writeDebugLog("warning", "NO COUNT", `${e.misses} tries in a row didn't count in ${name}: a tip`);
      sayInSet({ kind: "correction", text: e.line, tag: "no_count_tip", whileHeld: true, maxWaitMs: 8000 }, { source: "correction", text: e.line, maxWaitMs: 8000 });
      push("tip", { name, misses: e.misses, note: `${e.misses} tries in a row didn't count in ${name}: Leena asked them to slow down and hold` }, e.line, "tries not counting: a tip");
      return;
    }
    const retry = coachRef.current.seeRetryAtEnd && !seeSkipRef.current.retries.has(qi);
    const line = noCountSkipLine(name, retry);
    const secs = Math.round(e.openMs / 1000);
    const close = e.best !== null && e.target !== null ? `, the best reading ${e.best}° against a target of ${Math.round(e.target)}°` : "";
    writeDebugLog("warning", "NO COUNT", `${e.misses} tries in a row didn't count in ${name} (${secs} s trying${close}): moved on${retry ? ", to try again at the end" : ""}`);
    push("skip", { name, retry, misses: e.misses, seconds: secs, best: e.best, target: e.target,
      note: `${e.misses} tries in a row didn't count in ${name} over ${secs} s${close}, so Leena moved on${retry ? " to try again at the end" : seeSkipRef.current.retries.has(qi) ? " (its second try)" : ""}` },
      line, "tries not counting: moved on");
    planTrackRef.current.finish(Date.now(), "moved_on");
    sayInSet({ kind: "wrapup", text: line, tag: "no_count_skip", whileHeld: true }, { source: "wrapup", text: line });
    seeSkipRef.current.skipping = true;
    seeSkipRef.current.pendingWhy = "count";
    handleExerciseCompleteRef.current();
  };
  const seeLightAtRef = useRef(0);
  const struggleEvRef = useRef<(ev: StruggleEvent, nowMs: number) => void>(() => {});
  struggleEvRef.current = (ev, nowMs) => {
    const p = sessionQueue.getActivePrescription();
    const slug = p?.id ?? "";
    const cur = ledgerRef.current.current;
    const at = new Date().toISOString();
    const index = cur?.index ?? sessionQueue.getActiveQueueIndex?.() ?? 0;
    const push = (action: string, detail: Record<string, number | string>, say: string | null, why: string) =>
      brainRef.current.adaptations.push({ at, exercise: slug, index, situations: ["struggling"], action, detail, say, why } as any);
    const tune = tuneOf(p);
    switch (ev.kind) {
      case "ease": {
        writeDebugLog("info", "STRUGGLE", `Stalled at ${ev.peak}° short of ${ev.from}°: target ${ev.from}° -> ${ev.to}° so this rep counts at their limit (physio's ${ev.base}°, floor ${ev.floor}°, ${ev.n} of ${tune.maxEases})`);
        if (cur && cur.slug === slug) cur.target = ev.to;
        planTrackRef.current.adapt({ type: "ease", target: ev.to }, nowMs);
        push("ease", { target: ev.to, note: `a lift stalled at ${ev.peak}° (target ${ev.from}°), so the target was lowered to ${ev.to}° and the rep counted at their limit (the physio's ${ev.base}°, never below ${ev.floor}°)` },
          null, "struggled: counted at their limit");
        break;
      }
      case "breather": {
        breathersRef.current += 1;
        const both = p?.side === "both";
        const line = breatherLine(moveOf(slug), both, breathersRef.current);
        writeDebugLog("info", "STRUGGLE", `Stalled at ${ev.peak}° (${ev.why.replace(/_/g, " ")}, floor ${ev.floor}° of the physio's ${ev.base}°): a breather of ${tune.breatherMs / 1000} s, this attempt not counted as a miss`);
        breatherUntilRef.current = Date.now() + tune.breatherMs;
        sayInSet({ kind: "correction", text: line, tag: "breather", whileHeld: true }, { source: "correction", text: line, interrupt: true });
        push("flag_for_physio", { note: `a lift stalled at ${ev.peak}° (target ${ev.base}°${ev.why === "below_floor" ? `, under the lowest Leena may count, ${ev.floor}°` : ev.why === "eased_enough" ? (tune.maxEases ? `, eased ${tune.maxEases} times already` : ", counting at their limit is off") : ", the clinic doesn't let Leena lower targets"}): reassured, a ${tune.breatherMs / 1000} s breather, then tried again` },
          line, "struggled: a breather");
        break;
      }
      case "fewer": {
        writeDebugLog("info", "STRUGGLE", `Struggled again: reps ${ev.from} -> ${ev.to} (${ev.left} left)`);
        if (cur && cur.slug === slug) cur.repTarget = ev.to;
        planTrackRef.current.adapt({ type: "ease", reps: ev.to }, nowMs);
        const line = fewerLine(ev.left);
        sayInSet({ kind: "again", text: line, tag: "fewer", maxWaitMs: 8000 }, { source: "coach", text: line, maxWaitMs: 8000 });
        push("ease", { reps: ev.to, note: `struggled ${tune.fewerAfter} times, so ${ev.to} reps instead of ${ev.from}` }, line, "struggled: fewer reps");
        break;
      }
      case "move_on": {
        writeDebugLog("info", "STRUGGLE", `Struggled again after ${ev.tried} of ${ev.of} tried: moving on`);
        push("move_on", { note: `struggled ${tune.moveOnAfter} times (${ev.tried} of ${ev.of} reps tried), so Leena moved on` }, MOVE_ON_LINE, "struggled: moved on");
        planTrackRef.current.finish(nowMs, "moved_on");
        sayInSet({ kind: "wrapup", text: MOVE_ON_LINE, tag: "move_on", whileHeld: true }, { source: "wrapup", text: MOVE_ON_LINE });
        handleExerciseCompleteRef.current();
        break;
      }
    }
  };
  // v0.166.0 (docs/GRADED_REPS.md step 2): graded reps and the live target (lib/coaching/grade.ts). Logged, and each move
  // of the live target kept for the physio with its reason. Leena's words for them come in step 3.
  const gradeEvRef = useRef<(ev: GradeEvent, nowMs: number) => void>(() => {});
  // v0.167.0 (step 3): Leena's words for them (lib/coaching/gradeWords.ts), one picker per exercise.
  const gradeWordsRef = useRef<{ slug: string; index: number; w: GradeWords } | null>(null);
  const gradeAfterRepRef = useRef<Array<{ text: string; tag: string }>>([]);
  gradeEvRef.current = (ev, nowMs) => {
    const p = sessionQueue.getActivePrescription();
    const slug = p?.id ?? "";
    {
      const qi = sessionQueue.getActiveQueueIndex?.() ?? 0;
      if (!gradeWordsRef.current || gradeWordsRef.current.slug !== slug || gradeWordsRef.current.index !== qi)
        gradeWordsRef.current = { slug, index: qi, w: new GradeWords(gradeMoveOf(slug)) };
      const c = coachRef.current;
      const said = gradeWordsRef.current.w.say(ev, { tellPartial: c.gradeTellPartial, tellEvery: c.gradeTellEvery, sayMoves: c.gradeSayMoves, notYetReassure: c.gradeNotYetReassure });
      if (said) {
        writeDebugLog("info", "GRADE", `Says (${said.tag}): "${said.text}"`);
        if (said.midLift) sayInSet({ kind: "praise", text: said.text, tag: said.tag, phases: ["lifting", "top", "holding"], maxWaitMs: 1500 }, { source: "rep", text: said.text, maxWaitMs: 1500 });
        // Rides on the rep's own praise, which comes later in this frame (onRepCompleted): added after it there.
        else if (said.kind === "praise") gradeAfterRepRef.current.push({ text: said.text, tag: said.tag });
        else sayInSet({ kind: "again", text: said.text, tag: said.tag, keep: true, maxWaitMs: 8000 }, { source: "coach", text: said.text, maxWaitMs: 8000 });
      }
    }
    const cur = ledgerRef.current.current;
    const index = cur?.index ?? sessionQueue.getActiveQueueIndex?.() ?? 0;
    const push = (action: string, detail: Record<string, number | string>, why: string) =>
      brainRef.current.adaptations.push({ at: new Date().toISOString(), exercise: slug, index, situations: ["struggling"], action, detail, say: null, why } as any);
    const s = (ms: number) => `${Math.round(ms / 100) / 10} s`;
    switch (ev.kind) {
      case "graded":
        writeDebugLog("info", "GRADE", `Try ${ev.n}: ${ev.grade.replace("_", " ")}${ev.converted ? " (counted)" : ""}, reached ${ev.peak}° = ${ev.pct}% of the way to the goal ${ev.goal}° (live target ${ev.target}°${ev.goalHoldMs ? `, held ${s(ev.heldMs ?? 0)} of ${s(ev.holdMs)}, goal ${s(ev.goalHoldMs)}` : ""})${ev.reason ? `, the miss: ${ev.reason}` : ""}`);
        break;
      case "lower":
      case "raise": {
        const what = ev.what === "hold" ? `hold ${s(ev.from)} -> ${s(ev.to)} (goal ${s(ev.goal)})` : `target ${ev.from}° -> ${ev.to}° (goal ${ev.goal}°)`;
        const why = ev.kind === "lower" ? "short tries in a row" : ev.why === "beat" ? "went past it" : "steady at it";
        writeDebugLog("info", "GRADE", `Live ${what}: ${why}`);
        if (ev.what === "height" && cur && cur.slug === slug) cur.target = ev.to;
        if (ev.what === "height") planTrackRef.current.adapt({ type: "ease", target: ev.to }, nowMs);
        push(ev.kind === "lower" ? "ease" : "encourage_more", { [ev.what === "hold" ? "holdMs" : "target"]: ev.to,
          note: `live ${what}, because of ${why}` }, ev.kind === "lower" ? "graded: target lowered" : "graded: target raised");
        break;
      }
      case "beyond":
        writeDebugLog("info", "GRADE", `Past the live target ${ev.target}° at ${ev.value}°`);
        break;
    }
  };
  useEffect(() => {
    coachingCallbacksRef.current = coachingCallbacks;
  }, [coachingCallbacks]);

  const stableCoachingCallbacks = useRef({
    onRepCompleted: (nowMs: number, peakMetric: number | null, holdDurationMs: number | null) => coachingCallbacksRef.current.onRepCompleted(nowMs, peakMetric, holdDurationMs),
    onRepFailed: (reason: string, nowMs: number) => coachingCallbacksRef.current.onRepFailed(reason, nowMs),
    // v0.58.0 (lib/exercises/sideBendFlow.ts): the alternating side bend switched side, or a side's target eased.
    onSideBend: (ev: SideBendEvent, nowMs: number) => sideBendRef.current(ev, nowMs),
    // v0.88.0 (lib/coaching/struggle.ts): a lift that stalled short of the target.
    onStruggle: (ev: StruggleEvent, nowMs: number) => struggleEvRef.current(ev, nowMs),
    onGrade: (ev: GradeEvent, nowMs: number) => gradeEvRef.current(ev, nowMs),
    // v0.125.0: the stall watchdog (lib/session/stallWatch.ts): a hold let go, or a needed one holding a patient who tries.
    onStall: (ev: StallEvent) => writeDebugLog("warning", "STALL", stallLine(ev)),
    onStuck: (ex: Explain) => explainRef.current(ex),
    onRestSettled: (ev: Settled) => restSettledRef.current(ev),
    onHoldStarted: (ms: number, nowMs: number) => coachingCallbacksRef.current.onHoldStarted(ms, nowMs),
    onExerciseStarted: (nowMs: number) => {
      // Suppress coaching intro during framing phase — greeting already covered
      // the protocol. The framing confirmation auto-advance fires this again
      // once prerequisites are met.
      if (sessionPhaseRef.current === "framing" || sessionPhaseRef.current === "greeting") {
        writeDebugLog("info", "COACHING", "onExerciseStarted suppressed — in framing/greeting phase");
        return;
      }
      // docs/OPENING.md step 3: the exercise's start belongs to the opening goal; it asks for the intro when its turn comes.
      // (v0.131.0: always; the Coach Lab's switch back to the old start is gone.)
      // v0.172.0 (Test 005: "Perfect, I can see you clearly" before every exercise, 3.2 s each, with the patient kept in
      // place): the framing check is reset as the exercise starts, so "placed now" read false. The flow's verdict counts.
      const placedNow = framingIntelligence.prerequisiteResultRef.current.allMet || placeKeptRef.current;
      placeKeptRef.current = false;
      const confirm = !perfectSaidRef.current || !placedNow;
      // Back from a pause (v0.104.3's resume): placed again, "That's better", and the exercise isn't introduced again.
      const reentry = resumingRef.current;
      resumingRef.current = false;
      openingRef.current = new OpeningGoal({ external: true, confirm, reentry, openWithIntro: true, announce: coachRef.current.announceOn });
      introAskedRef.current = false;
      startedSinceRef.current = null;
      pendingIntroRef.current = false;
      inferenceLoop.setRepHold(true);
      writeDebugLog("info", "OPENING", `Exercise ${sessionQueue.getActiveQueueIndex() + 1}: the opening starts (${reentry ? "after a pause" : confirm ? "will confirm placement" : "already placed"})`);
    },
    feedFrame: (params: any) => coachingCallbacksRef.current.feedFrame(params),
  }).current;

  // A later exercise that needed positioning: once placed, restart the
  // guide's demonstration clock and give the intro.
  useEffect(() => {
    if (!pendingIntroRef.current || !framingIntelligence.prerequisiteResult.allMet) return;
    if (sessionPhaseRef.current !== "running") return;
    pendingIntroRef.current = false;
    ghostReadyStartRef.current = performance.now();
    narratorRef.current.reset();
    writeDebugLog("info", "COACHING", "Placed: starting the exercise intro");
    stableCoachingCallbacks.onExerciseStarted(Date.now());
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [framingIntelligence.prerequisiteResult]);

  /** v0.150.0: the limbs the calibration's movement has already checked this session. */
  const calibMovedRef = useRef<Set<"arms" | "legs">>(new Set());
  // The body scan, once per body group (v0.31.0): when the patient is placed for the group's first exercise (arm
  // exercises: during the one quick check instead), and again after a long time away or a poor scan.
  useEffect(() => {
    if (!framingIntelligence.prerequisiteResult.allMet || (!coach.bodyScanOn && !coach.setupCheckOn)) return;
    if (sessionPhase !== "running" && sessionPhase !== "framing" && sessionPhase !== "confirmed") return;
    const p = sessionQueue.getActivePrescription();
    if (!p) return;
    const g = scanGroupOf(p.id ?? "");
    const key = scanKeyOf(p.id ?? "", p.station);
    if (!g || !key || !scanPlanRef.current.needsScan(key) || reachRef.current || scanQRef.current || conductorRef.current.has(SCAN)) return;
    if (reachKey(p.id ?? "", p.side) && reachDue()) return; // scanned during the quick check
    scanPlanRef.current.markScanned(key);
    // v0.138.0: the set-up check, once per position: can the camera measure them here (lib/conductor/goals/setupCheck.ts).
    if (coach.setupCheckOn) {
      scanGoalRef.current = new SetupCheckGoal({
        group: g, why: `placed, ${key} (exercise ${sessionQueue.queueIndex + 1})`, aspect: videoAspect(),
        feet: g === "lower" || /stand/i.test(key),
        standing: framingIntelligence.chosenPosture() === "standing" || /stand/i.test(key),
        // v0.139.0: the room first: the AI look at the placed patient is sent on the next frame (lookBusy, remark).
        lookExpected: visionOn(),
        // v0.143.0 (docs/SESSION_SPEC.md R13): the same position as last time, where its check passed: checked quietly.
        known: coach.setupQuietOn && !capture ? knownScene(lastSetup, p.station) : null,
        tune: { sweep: coach.setupSweepOn, legs: coach.setupLegsOn, tracking: coach.setupTrackingOn, feet: coach.setupFeetOn, light: coach.setupLightOn, clothing: coach.setupClothingOn,
          clothingScore: coach.setupClothingScore, retries: coach.fullBodyOn ? coach.calibTries : coach.setupRetries, budgetMs: coach.setupBudgetSeconds * 1000,
          // v0.150.0: the simple calibration (whole body placed, then one movement, tried until clean). The movement is
          // asked once per session for each limb: a later position only checks the body is in the picture (placement).
          ...(coach.fullBodyOn ? {
            simple: true,
            ...(g === "upper" ? { sweep: coach.setupSweepOn && !calibMovedRef.current.has("arms") } : { legs: coach.setupLegsOn && !calibMovedRef.current.has("legs") }),
          } : {}) },
      });
      if (coach.fullBodyOn) calibMovedRef.current.add(g === "upper" ? "arms" : "legs");
      writeDebugLog("info", "SETUP CHECK", `started: ${key} (${g}), exercise ${sessionQueue.queueIndex + 1}`);
      conductorRef.current.open(scanGoalRef.current);
      return;
    }
    // v0.80.0: the conductor runs it (asks, scans once asked, "keep still", a poor scan's advice and one more try).
    scanGoalRef.current = new ScanGoal({
      group: g, why: `placed, ${key} (exercise ${sessionQueue.queueIndex + 1})`, ms: SCAN_MS, aspect: videoAspect(),
      retryPoor: () => scanPlanRef.current.retryPoor(key),
      // v0.56.0: a look says what's actually wrong when it can; the goal's advice is the fallback.
      lookFor: (sum) => {
        const trig = visionOn() && sum.advice ? visionRef.current.poorScan(Date.now(), key, sum.advice) : null;
        if (trig) void lookForRef.current(trig, scanLandmarksRef.current, sum.advice ?? undefined);
        return !!trig;
      },
    });
    conductorRef.current.open(scanGoalRef.current);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [framingIntelligence.prerequisiteResult, sessionQueue.queueIndex, sessionPhase, rescanTick]);

  const framingCallbacks = useMemo(() => ({
    evaluateFraming: framingIntelligence.evaluateFraming,
    cancelPendingEval: framingIntelligence.cancelPendingEval,
    getPrerequisiteResult: () => framingIntelligence.prerequisiteResultRef.current,
    setupCheckedFor: framingIntelligence.setupCheckedFor,
  }), [framingIntelligence.evaluateFraming, framingIntelligence.cancelPendingEval, framingIntelligence.prerequisiteResultRef, framingIntelligence.setupCheckedFor]);

  // ── FRAMING CONFIRMATION AUTO-ADVANCE ────────────────────────────────────
  // Watches prerequisiteResult during the framing phase.
  // When prerequisites transition from failing → passing, speaks confirmation
  // then advances to the running phase after a 1.5s pause.
  const framingPhaseStartMsRef = useRef<number>(0);
  useEffect(() => {
    const prereq = framingIntelligence.prerequisiteResult;
    if (sessionPhaseRef.current !== "framing") return;
    if (framingConfirmedRef.current) return;

    if (!prereq.allMet) {
      prereqWasFailingRef.current = true;
      return;
    }

    // Prerequisites are met — but only auto-advance if:
    // (a) they were previously failing (genuine correction happened), OR
    // (b) at least 2s have passed in framing phase (enough time for patient to hear instruction)
    const elapsed = Date.now() - framingPhaseStartMsRef.current;
    const genuineCorrection = prereqWasFailingRef.current;
    if (!genuineCorrection && elapsed < 2000) return;

    // Prerequisites satisfied — confirm and advance
    framingConfirmedRef.current = true;
    sessionPhaseRef.current = "confirmed"; flowRef.current.setPhase("placing");
    setSessionPhase("confirmed");
    writeDebugLog("info", "SESSION", "Framing confirmed — prerequisites met, starting session");

    // docs/OPENING.md step 3: "Perfect" is the opening goal's line, said once no instruction is still playing.

    // Advance to running after 1.5s
    window.setTimeout(() => {
      sessionPhaseRef.current = "running"; flowRef.current.setPhase("running");
      setSessionPhase("running");
      ghostReadyStartRef.current = performance.now(); // the ghost's demo starts now, not at Begin
      writeDebugLog("info", "SESSION", "Session running — firing exercise_started");
      saySafety(sessionQueue.getActivePrescription());
      stableCoachingCallbacks.onExerciseStarted(Date.now());
    }, 1500);
  }, [framingIntelligence.prerequisiteResult, stableCoachingCallbacks]);

  // v0.21.0: before the first exercise done standing, a patient who needs support is told to have
  // something sturdy to hold (their mobility profile). Once a session.
  const safetySaidRef = useRef(false);
  const spaceSaidRef = useRef(false);
  const saySafety = useCallback((p: import("@/lib/types/exercise").ExercisePrescription | null | undefined) => {
    // v0.136.0 (run A-A80A615E: leaning toward a dark table, the tracker put the arm and hip on its edge): before the
    // first side bend, room to lean, clear of furniture.
    if (p && !spaceSaidRef.current && isSideBend(p.id)) {
      spaceSaidRef.current = true;
      writeDebugLog("info", "SESSION", `Space: ${SPACE_LINE}`);
      voice.say({ source: "system", text: SPACE_LINE });
    }
    if (!p || safetySaidRef.current) return;
    // Arm exercises with a stand invite say the support line in the invite itself (v0.22.0).
    const invited = !!standAsk(initialPatientProfile?.mobility ?? {});
    const standing = p.template === "rise_hold_lower" || (p.posture === "standing" && !invited);
    const line = standing ? supportLine(initialPatientProfile?.mobility ?? {}) : null;
    if (!line) return;
    safetySaidRef.current = true;
    writeDebugLog("info", "SESSION", `Safety: ${line}`);
    voice.say({ source: "system", text: line });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ============================================================
  // EXERCISE COMPLETE
  // ============================================================

  const handleExerciseComplete = useCallback(() => {
    const prescription = sessionQueue.getActivePrescription();
    const exerciseCtx = patientContext.getCurrentExerciseContext();
    // v0.126.0 (step 4): what held the reps in this exercise, for the setup report.
    { const h = inferenceLoop.healthLine(); if (h) writeDebugLog("info", "HEALTH", h); }
    writeDebugLog("success", "SESSION", `Exercise complete: ${prescription?.name ?? "?"}`);
    sendRecordings();
    therapyFinishRef.current("exercise complete");
    // Lock in the last-known confidence value from feedFrame snapshots.
    // getLandmarkConfidencePct() may already be stale/reset by the time this fires,
    // so we read from liveConfidenceSnapshotRef which was updated every frame.
    // The queue's live index: this callback is handed to the rep loop once, so
    // sessionQueue.queueIndex here is the value from when the loop started (v0.18.0:
    // every exercise was saved as "done 1/6" and rest breaks never matched).
    const completedIdx = sessionQueue.getActiveQueueIndex();
    const seeSkip = seeSkipRef.current.skipping;
    seeSkipRef.current.skipping = false;
    {
      const full = fullIndexOf(completedIdx);
      // v0.136.0: skipped because she couldn't see them: not done; tried once more at the end where the coach allows.
      if (seeSkip) {
        seeSkipRef.current.skipped.add(full);
        const item = sessionQueue.getActiveQueue()[completedIdx];
        if (item && coachRef.current.seeRetryAtEnd && !seeSkipRef.current.retries.has(completedIdx)) {
          const at = sessionQueue.appendItem({ ...item });
          seeSkipRef.current.retries.set(at, full);
          seeSkipRef.current.why.set(at, seeSkipRef.current.pendingWhy);
          writeDebugLog("info", "SEE", `${item.displayName}: skipped, to be tried again at the end (queue ${at + 1})`);
        } else writeDebugLog("info", "SEE", `${item?.displayName ?? "?"}: skipped`);
      } else seeSkipRef.current.skipped.delete(full);
      const done = seeSkip ? doneIdxRef.current : Array.from(new Set([...doneIdxRef.current, full])).sort((a, b) => a - b);
      doneIdxRef.current = done;
      setDoneIdx(done);
      // The last one is saved as completed with the results.
      if (done.length < fullQueue.length) postProgress("in_progress", done);
    }
    exerciseLandmarkConfidenceRef.current[completedIdx] = liveConfidenceSnapshotRef.current;
    liveConfidenceSnapshotRef.current = null; // reset for next exercise
    writeDebugLog("info", "RESULTS", `landmark_confidence[${completedIdx}]=${exerciseLandmarkConfidenceRef.current[completedIdx] ?? "null"}`);
    ledgerRef.current.finishExercise(Date.now());
    {
      const tr = planTrackRef.current.current;
      planTrackRef.current.finish(Date.now(), "done");
      if (tr) writeDebugLog("info", "PLAN-AI", `${tr.name}: ${VERDICT_WORDS[tr.verdict]} (${tr.why})`, tr.focus.map((f) => `${f.label}: seen ${f.seen}, cued ${f.cued}, fixed ${f.fixed}`).join(" | "));
    }
    // v0.172.0 (Test 005: "Down. Well done." then "Well done — exercise complete." before every announcement, 3.5 s):
    // with another exercise to come the wrap-up is left out; "Next, exercise 2 of 9" says the change. The last keeps it.
    const moreToCome = completedIdx + 1 < sessionQueue.getActiveQueue().length;
    if (prescription && exerciseCtx && moreToCome) writeDebugLog("info", "SET", "Wrap-up not said: the next exercise's announcement follows");
    if (prescription && exerciseCtx && !moreToCome) {
      coachingBrain.onExerciseCompleting({ prescription, patientProfile, exerciseContext: exerciseCtx, nowMs: Date.now() });
    }
    patientContext.completeExercise();

    // Check if there's a rest boundary after the current exercise index
    const currentIndex = sessionQueue.getActiveQueueIndex();
    const boundary = restBoundaries.find(b => b.afterIndex === currentIndex);

    sessionQueue.advanceQueue(
      (nextItem: QueueItem, nextIndex: number) => {
        writeDebugLog("info", "SESSION", "Advancing to: " + nextItem.displayName);
        transitionRef.current = { at: Date.now(), name: nextItem.displayName };
        saySafety(nextItem.prescription);
        inferenceLoop.resetTrackingState();

        const startNextExercise = () => {
          // v0.136.0: a skipped exercise tried again at the end: said, and the camera watch starts afresh.
          // v0.173.0 (Test 006: the retry's line came first and the change of position's "please turn to face the camera"
          // was dropped, waited too long): with a change of position the two are said as one line, the retry first.
          let retryText: string | null = null;
          if (seeSkipRef.current.retries.has(nextIndex)) {
            inferenceLoop.resetSee();
            retryText = seeSkipRef.current.why.get(nextIndex) === "count" ? noCountRetryLine(nextItem.displayName) : retryLine(nextItem.displayName);
          }
          // v0.55.0 (station set-up): a change of position is said once, as the next exercise begins; the body seen in
          // the last position is forgotten (the new one is remembered once it is calibrated).
          const prevStation = prescription?.station, nextStation = nextItem.prescription.station;
          if (changesPosition(prevStation, nextStation)) {
            writeDebugLog("info", "PLAN", `Change of position: ${prevStation} -> ${nextStation}`);
            voice.say({ source: "system", text: retryText ? `${retryText} ${stationChangeLine(nextStation!)}` : stationChangeLine(nextStation!) });
            retryText = null;
            noteStation(prevStation);
            setupWatchRef.current.forget();
            // v0.123.2: the patient's build looks different from the new position; learned again once placed there.
            inferenceLoop.newPosition();
          }
          if (retryText) voice.say({ source: "system", text: retryText });
          // Same camera set-up as the last exercise: the patient stays placed.
          // The flow decides whether the placement carries over (the same set-up) or must be found again.
          placeKeptRef.current = flowRef.current.startExercise(nextItem.prescription.id, framingIntelligence.familyOf(nextItem.prescription)) === "kept";
          // v0.173.0 (Test 006: standing, then seated side on in the same position; the build learned standing read 0.15-0.18
          // different seated, "not built like the patient", and Left Leg Straighten held its reps 52 s asking "raise a hand",
          // then was skipped): a new set-up (sitting down, standing up) is a new position for the build too.
          inferenceLoop.setPostureMoves(["sit_to_stand", "mini_squat", "elbow_to_knee"].includes(movementOf(nextItem.prescription.id) ?? ""));
          if (!placeKeptRef.current && !changesPosition(prevStation, nextStation)) {
            inferenceLoop.newPosition();
            writeDebugLog("info", "PEOPLE", "new set-up in the same position: the patient's build is learned again");
          }
          framingIntelligence.reset("Position yourself for the next exercise.", true);
          // ── TRANSITION: capture current ghostT before reset ────────────────
          // The tick loop will lerp ghostT from this value down to 0 over
          // TRANSITION_MS (300ms) before the new exercise teaching anim starts.
          // This prevents the arm snapping from one exercise position to another.
          const currentGhostT = ghostPhaseInfRef.current === "holding" ? 1
            : ghostPhaseInfRef.current === "lifting" ? 1
            : ghostPhaseInfRef.current === "lowering" ? 0.5
            : 0;
          ghostTransitionRef.current = { active: true, startMs: performance.now(), fromGhostT: currentGhostT };
          // Reset ghost smoothing so new exercise anchors to fresh shoulder position
          ghostFrameInitRef.current = false;
          ghostRepCountRef.current = 0;
          ghostPrevPhaseRef.current = "";
          ghostPhaseSeenRef.current = "";
    repCoachRef.current.reset();
    narratorRef.current.reset();
    // The guide keeps the patient's posture into the next exercise (same
    // person, same chair): restarting from the template's posture made it
    // sit again for a patient who had stood up.
    handSamplesRef.current = [];
    reachRef.current = null;
    calibGoalRef.current = null;
    afterCalibRef.current = null; heldVisionLineRef.current = null;
    openingRef.current = null;
    reentryRef.current = null;
    scanGoalRef.current = null;
    conductorRef.current.clear("reset");
    if (fallGoalRef.current) conductorRef.current.open(fallGoalRef.current); // a fall check outlives the exercise
    if (stopGoalRef.current) conductorRef.current.open(stopGoalRef.current); // so does the stop check
    inferenceLoop.setRepHold(false);
          ghostReadyStartRef.current = performance.now();
          setGhostPhase("demo"); setGhostDemoProgress(0); setGhostHoldMs(0);
          patientContext.beginExercise(nextItem.prescription, nextIndex, sessionQueue.getActiveQueue().length);
          framingIntelligence.forcePreExerciseCheck(null, createEmptyFeatures(), nextItem.prescription, Date.now());
          // The intro (and the guide's demonstration) start once the patient
          // is placed: now if they still are, else when positioning locks.
          // (The opening goal places them and asks for the intro in its turn.)
          stableCoachingCallbacks.onExerciseStarted(Date.now());
        };

        // If there's a rest period before this next block, show rest screen first
        if (boundary) {
          writeDebugLog("info", "SESSION", `Rest screen: ${boundary.restMs}ms before next block`);
          voice.setStage("rest"); // stops whatever was being said
          setRestScreen({ restMs: boundary.restMs, onDone: startNextExercise });
        } else {
          startNextExercise();
        }
      },
      () => {
        writeDebugLog("success", "SESSION", "All exercises complete");
        closePlaybook("all exercises complete");
        flowRef.current.finish("all exercises complete"); // the rep coach and the guide stop talking (they used to call "that's your left arm" over the summary)
        voice.setStage("done"); // only the celebration from here
        if (capture) {
          // A capture ends with the operator's check of the script, not the patient's finale and feedback question.
          voice.say({ source: "celebrate", text: "That's the recording done. Thank you!" });
          finishCaptureVideo(null);
          postProgress("completed", fullQueue.map((_, i) => i));
          flushDebugLogToSupabase("session_end");
          setCaptureCheck(true);
          return;
        }
        {
          // The session ends with a celebration (run A-A8452F67 ended without a
          // word). The AI writes it from the whole session's record; if it is
          // not back in 4 s, a fixed line is said instead.
          const first = patientName ? patientName.split(" ")[0] : "";
          // v0.165.1 (lib/session/closing.ts, run A-38ECBED2): exercises still undone (skipped, the retry too) are said
          // plainly, with the physio following up; the last one's own apology was cut as the session closed.
          const undone = [...seeSkipRef.current.skipped].sort((x, y) => x - y).map((i) => fullQueue[i]?.displayName).filter((x): x is string => !!x);
          const fixed = closingLine({ first, skipped: undone });
          if (undone.length) writeDebugLog("warning", "SESSION", `Ended with ${undone.length} exercise(s) not done: ${undone.join(", ")}; the physio is told`);
          let said = false;
          const finale = (text: string, from: string) => {
            if (said) return;
            said = true;
            writeDebugLog("info", "COACHING", `Finale (${from})`);
            // v0.24.2: then "how was it?" (v0.92.0: the questions, QuestionnaireOverlay).
            // v0.35.0 (the owner: two choices, answered with a hand, no on-screen buttons).
            // v0.92.0: then a few questions, tapped on screen (QuestionnaireOverlay), each read aloud once this line ends.
            voice.say({ source: "celebrate", text: `${text} Before you go, I have a few quick questions. Just tap your answer on the screen.`,
              onDone: () => setFeedbackListen(true) });
            // In case the line never reports its end: listen once the voice has been quiet a moment. v0.35.1 (run
            // A-039231F2): a fixed 15 s fallback fired while an 18 s closing line was still playing, and "hard" was taken
            // from hands resting in the lap 2 s after it ended.
            let quiet = 0;
            const poll = window.setInterval(() => {
              quiet = voice.speaking() ? 0 : quiet + 1;
              if (quiet >= 3) { window.clearInterval(poll); setFeedbackListen(true); }
            }, 500);
            window.setTimeout(() => window.clearInterval(poll), 60000);
          };
          feedbackRef.current = null;
          questionnaireRef.current = null;
          feedbackSentRef.current = false;
          reviewAskedRef.current = false;
          resultIdRef.current = null;
          setFeedbackListen(false);
          setFeedbackAsk(true); // the questions end themselves (answered, or IDLE_MS with nothing tapped)
          const timer = window.setTimeout(() => finale(fixed, "fixed: the AI took too long"), undone.length ? 0 : 4000);
          if (!undone.length) fetch("/api/coach", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              system: `You are ${COACH_NAME}, a warm physiotherapy coach, speaking to a patient at the end of their session. Plain spoken words only: no JSON, no markdown, no lists. Talk like a real person, not a script.`,
              prompt: `The patient${first ? `, ${first},` : ""} has just finished today's session. What the camera measured:\n${ledgerRef.current.sessionSummary()}\n\n` +
                "Say the closing words: at most two short sentences, 30 words. Celebrate that it is done, name one specific thing that went well from the record, " +
                "and say their physio will see the results. Never mention degrees or numbers of degrees. Do not list the exercises.",
              maxTokens: 200,
            }),
          })
            .then((r) => (r.ok ? r.json() : null))
            .then((d) => {
              window.clearTimeout(timer);
              const t = typeof d?.text === "string" ? d.text.trim() : "";
              finale(t && t.length <= 320 ? t : fixed, t ? "AI" : "fixed: no AI reply");
            })
            .catch(() => { window.clearTimeout(timer); finale(fixed, "fixed: AI error"); });
        }
        writeSessionResults();
        flushDebugLogToSupabase("session_end");
      }
    );
  }, [sessionQueue, patientContext, coachingBrain, patientProfile, inferenceLoop, framingIntelligence, restBoundaries, postProgress, fullQueue.length]);
  handleExerciseCompleteRef.current = handleExerciseComplete;

  // ── Leena's brain (v0.44.0, lib/brain) ─────────────────────────────────
  // Ask for one move (app/api/coach/decide), check it against the guardrails, then do it: say it, show the movement
  // again, a short rest, ease this exercise, move on, or a note for the physio. Everything done (and refused) is
  // logged as BRAIN and kept for the physio (session_results.adaptations).
  const brainLimits = (): ExerciseLimits | null => {
    const p = sessionQueue.getActivePrescription();
    const ex = ledgerRef.current.current;
    if (!p || !ex) return null;
    // Streamlining step 2f: a posture (sit to stand) has no angle target (lib/exercises/movements, `measure.angle`).
    const noTarget = ruleFor(p.id)?.measure.angle === "posture";
    return {
      target: noTarget ? null : p.targetThreshold ?? null, start: noTarget ? null : p.startThreshold ?? null,
      repTarget: p.repTarget, holdMs: p.hold?.required ? p.hold.durationMs : 0,
      counted: ex.reps.filter((r) => r.ok).length, tried: ex.reps.length,
      ceiling: p.brief?.ceiling ?? null,
      floorPct: formOf(p).easeFloorPct,
    };
  };
  const askBrain = async (fresh: Situation[], index: number, slug: string) => {
    const t0 = Date.now();
    const limits = brainLimits();
    const ex = ledgerRef.current.current;
    if (!limits || !ex) { brainRef.current.decided(null, { target: null, start: null, repTarget: 0, holdMs: 0, counted: 0, tried: 0 }, t0); return; }
    const last = ex.reps[ex.reps.length - 1];
    const nextItem = sessionQueue.getActiveQueue()[index + 1];
    const v: BrainView = {
      moment: fresh.some((s) => s.kind === "back_after_away") ? "back" : fresh.some((s) => s.kind === "hesitating") ? "long_pause" : last && !last.ok ? "after_miss" : "between_reps",
      slug, record: ledgerRef.current.summary(t0), situations: fresh, limits, guard: brainRef.current.guard, plan: planTrackRef.current.brainLines(),
      next: nextItem?.displayName ?? nextItem?.prescription.name ?? null, profile: patientProfile.clinicalNotes ?? null,
    };
    const kinds = fresh.map((s) => s.kind);
    writeDebugLog("info", "BRAIN", `Asked: ${kinds.join(", ")} (in charge: ${playbookRef.current.inCharge ?? "nothing"})`, fresh.map((s) => `${s.kind}: ${s.detail}`).join("; "));
    let d: BrainDecision | null = null, ms = 0, err: string | null = null;
    try {
      const r = await fetch("/api/coach/decide", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId: prescriptionId ?? null, view: viewText(v), coach: COACH_NAME }),
        signal: AbortSignal.timeout(4000),
      });
      const j = await r.json().catch(() => ({}));
      d = j.decision ?? null; ms = j.ms ?? 0; err = j.error ?? (r.ok ? null : `HTTP ${r.status}`);
    } catch (e) { err = e instanceof Error ? e.message : String(e); }
    const now = Date.now();
    // The moment may have passed: another exercise, or a rep under way. Only a note for the physio is still kept.
    const cur = ledgerRef.current.current;
    const passed = !cur || cur.index !== index || cur.slug !== slug || !!cur.doneAt || ghostPhaseInfRef.current !== "ready" || restScreenRef.current || flowRef.current.over;
    const limitsNow = brainLimits() ?? limits;
    const { decision, refused } = brainRef.current.decided(passed && d?.action.type !== "flag_for_physio" ? null : d, limitsNow, now);
    writeDebugLog(err ? "warning" : "info", "BRAIN",
      err ? `No decision (${err}, ${now - t0} ms)` : `Decided ${d ? d.action.type : "nothing"}${d?.say ? `: "${d.say}"` : ""} (${ms} ms model, ${now - t0} ms total)`,
      [d?.why ? `why: ${d.why}` : "", passed && d ? "the moment passed: dropped" : "", refused.length ? `refused: ${refused.join("; ")}` : ""].filter(Boolean).join(" | "));
    if (!decision) {
      if (refused.length && d) brainRef.current.adaptations.push({ at: new Date(now).toISOString(), exercise: slug, index, situations: kinds, action: "refused", say: null, why: d.why ?? null, refused, ms: now - t0, detail: { proposed: d.action.type } });
      return;
    }
    const a = decision.action;
    const p = sessionQueue.getActivePrescription();
    const say = (source: "ai" | "wrapup") => {
      if (decision.say) sayInSet({ kind: source === "ai" ? "remark" : "wrapup", text: decision.say, source, key: "brain", tag: "brain" }, { source, text: decision.say, key: "brain" });
    };
    switch (a.type) {
      case "say":
      case "encourage_more":
        say("ai");
        break;
      case "demonstrate_again":
        planTrackRef.current.adapt(a, now);
        say("ai");
        // The guide shows the movement again from the start of its demonstration.
        // v0.151.0: in full, even for an exercise whose first showing was skipped (done before): the brain's
        // "Let me show you once more" was said with the figure still.
        demoSkipRef.current.skip = false;
        narratorRef.current.reset();
        ghostReadyStartRef.current = performance.now() - (ghostRepCountRef.current === 0 ? 0 : BETWEEN_REPS_REST_S * 1000);
        break;
      case "offer_rest": // v0.44.6: refused by the guardrails (no rests mid-set); never reaches here
        break;
      case "ease":
        planTrackRef.current.adapt(a, now);
        if (p) {
          if (a.target != null) {
            p.targetThreshold = a.target;
            if (p.target) p.target.targetValue = a.target;
            if (cur) cur.target = a.target;
          }
          if (a.reps != null) { p.repTarget = a.reps; if (cur) cur.repTarget = a.reps; }
          if (a.holdS != null && p.hold) { p.hold.durationMs = Math.round(a.holdS * 1000); if (cur) cur.holdMs = p.hold.durationMs; }
        }
        say("ai");
        break;
      case "move_on":
        planTrackRef.current.finish(now, "moved_on");
        say("wrapup");
        handleExerciseCompleteRef.current();
        break;
      case "flag_for_physio":
      case "stay_quiet":
        break;
    }
    brainRef.current.done(decision, { at: new Date(now).toISOString(), exercise: slug, index, situations: kinds, refused: refused.length ? refused : undefined, ms: now - t0 }, now);
  };
  /** v0.56.0: Leena's look. One still picture (face pixelated) and what this position needs go to the AI; its line,
   *  if something needs fixing, is said once per kind of issue (else `fallback`, e.g. the poor scan's advice). */
  const lookFor = async (trig: LookTrigger, landmarks: any, fallback?: string | null) => {
    const vw = visionRef.current;
    const p = sessionQueue.getActivePrescription();
    const image = p ? grabFrame(videoElementRef.current, landmarks ?? {}, inferenceLoop.otherPeople()) : null;
    // v0.93.1: the stand question waits on a posture look: every way out answers it (null: couldn't tell).
    const answerPosture = (posture: string | null | undefined) => {
      if (trig.why !== "posture") return;
      framingIntelligence.postureHint(posture === "seated" || posture === "standing" ? posture : null);
    };
    if (!p || !image) {
      vw.done();
      answerPosture(null);
      writeDebugLog("info", "VISION", `No look (${trig.why}): ${p ? "no face found to blur, nothing sent" : "no exercise"}`);
      if (fallback) voice.say({ source: "system", text: fallback });
      return;
    }
    const setup = positionSetupFor(p);
    const peers = sessionQueue.getActiveQueue().filter((q) => (q.prescription.station ?? null) === (p.station ?? null));
    const m = initialPatientProfile?.mobility ?? {};
    // v0.104.1 (run A-22AEC991): where the exercises can be done either way, "placed seated" is not a choice to hold
    // them to: they may stand up later (and did), and the look must never ask them to sit down or stand up.
    const freePosture = setup.posture === "either";
    const chosenNow = freePosture ? null : framingIntelligence.chosenPosture();
    const text = lookText({
      why: trig.why, view: setup.view === "side" ? "side" : setup.view === "front" ? "front" : "either",
      side: setup.side === "left" || setup.side === "right" ? setup.side : null,
      // v0.96.0 (run A-F7435B4F: told "they stay seated", the look asked a patient who had chosen to stand to sit down):
      // the posture settled with the patient.
      posture: chosenNow ?? setup.posture, chosen: chosenNow, exercises: peers.map((q) => q.displayName ?? q.prescription.name),
      standing: chosenNow === "standing" || peers.some((q) => STANDING_EXERCISES.has(q.prescription.id ?? "")) || setup.posture === "standing",
      aids: (m.aids ?? []).map((a: string) => a.replace("_", " ")), detail: trig.detail,
      stuckKind: trig.why === "stuck" ? kindOfKey(trig.key) : undefined,
    });
    const t0 = Date.now();
    writeDebugLog("info", "VISION", `Looking (${trig.why}, ${trig.key}): ${Math.round(image.length / 1365)} KB picture, face pixelated`);
    let v: any = null, err: string | null = null, model = "";
    try {
      const r = await fetch("/api/coach/look", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId: prescriptionId ?? null, image, text }),
        signal: AbortSignal.timeout(14000),
      });
      const j = await r.json().catch(() => ({}));
      v = j.verdict ?? null; model = j.model ?? ""; err = j.error ?? (r.ok ? null : `HTTP ${r.status}`);
    } catch (e) { err = e instanceof Error ? e.message : String(e); }
    vw.done();
    answerPosture(v?.pose?.posture ?? null);
    // v0.148.0: every look says whether they sit or stand; Leena's figure and the posture follow it.
    framingIntelligence.postureSeen(v?.pose?.posture === "seated" || v?.pose?.posture === "standing" ? v.pose.posture : null, trig.why);
    if (!v) {
      writeDebugLog("warning", "VISION", `No answer (${err ?? "no report"}, ${Date.now() - t0} ms)`);
      if (fallback && !flowRef.current.over) voice.say({ source: "system", text: fallback });
      return;
    }
    // v0.104.3 (run A-84145236): the calibration picture is a second opinion on the arm, never something said: it saw "a
    // chair with wheels" where the set-up look a minute earlier saw a solid chair, and she told a seated patient "Before
    // you stand for these, could you use a chair that doesn't roll?". A chair issue that an earlier look this session
    // contradicts (it saw a fixed chair) isn't said either.
    const sawFixed = looksRef.current.some((l: any) => l.space?.seating === "fixed_chair" || l.space?.seating === "chair_with_arms");
    const vSay = sawFixed && v.issues?.some((i: any) => i.kind === "unsafe_chair")
      ? { ...v, issues: v.issues.filter((i: any) => i.kind !== "unsafe_chair"), say: v.say && /wheel|roll|swivel/i.test(v.say) ? null : v.say }
      : v;
    const line = flowRef.current.over || trig.why === "calibration" ? null
      : sayFor({ ...vSay, ok: vSay.ok || !vSay.issues?.length }, visionSaidRef.current, freePosture ? "either" : framingIntelligence.chosenPosture());
    if (trig.why === "calibration" && v.say) writeDebugLog("info", "VISION", `Calibration picture: not said ("${v.say}")`);
    writeDebugLog(v.ok ? "success" : "warning", "VISION", `${v.ok ? "Fine" : `${v.issues.length} issue(s)`}: ${v.scene} (${model}, ${Date.now() - t0} ms)`,
      [v.issues.map((i: any) => `${i.kind}: ${i.detail}`).join("; "), line ? `says: "${line}"` : v.say ? `not said again: "${v.say}"` : ""].filter(Boolean).join(" | "));
    learn("look", noteLine(trig.why, v));
    memoryRef.current.look(roomFrom(v.space ?? null, v.issues.map((i: any) => i.kind), new Date().toISOString()));
    looksRef.current.push({
      at: new Date().toISOString(), why: trig.why, station: p.station ?? null, exercise: p.name ?? null,
      ok: v.ok, scene: v.scene, issues: v.issues, said: line, space: v.space ?? null, model: model || null, ms: Date.now() - t0,
      ...(v.pose ? { pose: v.pose } : {}),
    });
    // v0.71.0: the calibration picture: what the AI saw the arm do, kept with that check's record for the physio.
    if (trig.why === "calibration" && v.pose) {
      const meta = calibMetaRef.current.get(trig.key);
      const look: CheckLook = { at: new Date().toISOString(), pose: v.pose, agrees: meta ? poseAgrees(v.pose, meta.side, meta.kind) : null };
      calibLooksRef.current.set(trig.key, look);
      const done = calibByKeyRef.current.get(trig.key);
      if (done) done.look = look;
      writeDebugLog(look.agrees === false ? "warning" : "info", "CALIBRATION",
        `AI picture: ${poseLine(v.pose)}${look.agrees === false ? " (disagrees with what was asked: the physio should check this calibration)" : look.agrees ? " (agrees)" : ""}`);
    }
    if (v.space?.notes) writeDebugLog("info", "VISION", `Space: ${v.space.notes}`);
    // v0.94.0: a stuck set-up: the look's cause and one move, within lib/setup/stuck.ts's limits. The calibration's
    // moves go to the check (it says its own line); "say" is a new line in place of what she kept saying.
    if (trig.why === "stuck") {
      const kind = kindOfKey(trig.key);
      const a = kind ? stuckMove(kind, v.stuck ?? null) : null;
      // v0.96.0 (run A-F7435B4F: the check had already given up when the look came back, and its line was said anyway).
      // v0.113.0 (run A-AF4BADA2: the left arm's check had ended and the right arm's begun, so "a check still runs" held,
      // and "Could you lift your other arm…" was said during the right arm's check): the check the look was asked about,
      // kept when it was asked, must be the one running and not done.
      const asked = stuckChecksRef.current.get(trig.key) ?? null;
      stuckChecksRef.current.delete(trig.key);
      const calibKind = kind === "rest_still" || kind === "lift_refused";
      const passed = calibKind && !stuckCheckOpen(asked, reachRef.current);
      if (passed) writeDebugLog("info", "STUCK", "The look came back after the check ended: its move is not done");
      else if (!kind || !a) writeDebugLog("warning", "STUCK", "The look gave no cause or move: carrying on as before");
      else {
        const rc = calibKind ? asked : reachRef.current;
        const done = a.move === "say" || a.move === "none" ? true
          : !flowRef.current.over && !!rc && rc.act(a.move === "standard_settings" ? "standard" : a.move);
        const extraRaw = done && !flowRef.current.over && (a.move === "say" || a.move === "accept_rest") ? a.say : null;
        // v0.104.1: never a line asking them to sit down or stand up where either is fine.
        const extra = extraRaw && freePosture && contradicts(extraRaw, "either") ? null : extraRaw;
        const note = stuckLine(kind, a, done);
        writeDebugLog(done ? "info" : "warning", "STUCK", note, extra ? `says: "${extra}"` : undefined);
        const pS = sessionQueue.getActivePrescription();
        brainRef.current.adaptations.push({ at: new Date().toISOString(), exercise: pS?.id ?? "", index: sessionQueue.getActiveQueueIndex(),
          situations: [`stuck_${kind}`], action: "stuck_set_up", detail: { note, cause: a.cause, move: a.move, done }, say: extra, why: CAUSE_WORDS[a.cause] });
        if (extra) {
          // A safety issue still comes first; otherwise the new line replaces the look's usual one.
          const safety = line && v.issues.some((i: any) => ["unsafe_chair", "no_space", "trip_hazard", "aid_out_of_reach"].includes(i.kind));
          // v0.108.3 (run A-66952209): the picture is seconds old; a refused lift's line ("Could you lift your left arm…")
          // was said after the patient had already lifted the right one. It is said only while the check still waits
          // for a lift (no lift under way or taken since).
          const waitsForLift = kind === "lift_refused" ? () => stuckCheckOpen(asked, reachRef.current) && asked!.stage === "intro" : undefined;
          if (waitsForLift && !waitsForLift()) { writeDebugLog("info", "STUCK", `Not said (they have lifted since): "${extra}"`); return; }
          voice.say({ source: "system", text: safety ? `${line} ${extra}` : extra, key: "stuck", stillWanted: waitsForLift });
          return;
        }
      }
    }
    // v0.96.0 (run A-F7435B4F: a look's line cut the calibration's explanation): during calibration her remark waits,
    // and is said once the check has ended (afterCalibRef).
    // docs/OPENING.md step 3: while an exercise's start is under way, a remark goes to the opening goal: said in its turn
    // before the calibration, not at all once the calibration has started.
    // v0.139.0: the room before the body: while the set-up check waits for this look, its remark is the check's to say,
    // before it asks anything of the body.
    const sc = scanGoalRef.current;
    if (line && sc instanceof SetupCheckGoal && sc.remark(line)) {
      writeDebugLog("info", "VISION", `Given to the set-up check, said before the body is checked: "${line}"`);
      return;
    }
    const og = openingRef.current;
    if (line && og && !og.done()) {
      const kept = og.report(line, `look (${trig.why})`);
      writeDebugLog("info", "VISION", kept ? `Given to the opening, said before the calibration: "${line}"` : `Not said (the calibration has started): "${line}"`);
      for (const e of og.takeEvents()) if (e.kind === "setup_log") writeDebugLog("info", "OPENING", e.text);
      return;
    }
    if (line && (reachRef.current || afterCalibRef.current)) {
      heldVisionLineRef.current = line;
      writeDebugLog("info", "VISION", `Held until calibration ends: "${line}"`);
      return;
    }
    if (line) voice.say({ source: "system", text: line, key: "vision" });
    else if (fallback && !v.ok && !flowRef.current.over) voice.say({ source: "system", text: fallback });
  };
  const lookForRef = useRef(lookFor);
  lookForRef.current = lookFor;
  const visionOn = () => coachRef.current.visionOn && !capture && !!prescriptionId;
  const askBrainRef = useRef(askBrain);
  askBrainRef.current = askBrain;

  // ============================================================
  // SESSION RESULTS WRITER
  // ============================================================
  // Called when all exercises are complete.
  // Writes to session_results + exercise_results in Supabase,
  // then updates session_prescriptions.status → completed.
  // ============================================================

  // How a session that ends early is saved: "paused" (finish later today) or
  // "completed" (finish now). Set by the End dialog and the walk-away timer.
  const endModeRef = useRef<{ status: "paused" | "completed"; reason?: string }>({ status: "paused", reason: "ended" });

  async function writeSessionResults(partial = false) {
    // Status and progress first, through the server (patients aren't signed
    // in), so they are saved even if writing the results below fails.
    // Early endings are "paused" (resumable today) or "completed".
    // v0.62.2 (run A-C6F01AAD): finishing now with exercises left is saved as finished early (lib/session/outcome.ts).
    if (partial) postProgress(endModeRef.current.status, doneIdxRef.current,
      endModeRef.current.status === "completed" && doneIdxRef.current.length < fullQueue.length ? "finished_early" : endModeRef.current.reason);
    // v0.136.0: an exercise skipped because she couldn't see them stays not done.
    else postProgress("completed", seeSkipRef.current.skipped.size ? doneIdxRef.current : fullQueue.map((_, i) => i));
    const summary = patientContext.buildSessionSummaryInput();
    if (!summary) {
      writeDebugLog("warning", "RESULTS", "buildSessionSummaryInput returned null — skipping write");
      return;
    }

    const completedAt = new Date().toISOString();
    const startedAt = sessionStartedAtMsRef.current
      ? new Date(sessionStartedAtMsRef.current).toISOString()
      : completedAt;
    const durationMs = sessionStartedAtMsRef.current
      ? Date.now() - sessionStartedAtMsRef.current
      : summary.totalDurationMs;

    const allEx = summary.exercises;
    const repCompletionRate = allEx.length > 0
      ? allEx.reduce((sum, ex) => sum + (ex.repTarget > 0 ? ex.successfulReps / ex.repTarget : 0), 0) / allEx.length
      : 0;
    const mobilityScore = Math.round(Math.min(100, repCompletionRate * 100));

    writeDebugLog("info", "RESULTS", `Writing session results — ${allEx.length} exercises, score: ${mobilityScore}${partial ? " [PARTIAL]" : ""}`);

    // Build per-exercise clinical data block for the AI prompt
    const exerciseClinicalData = allEx.map((ex, i) => {
      const queueItem = sessionQueue.getActiveQueue()[i];
      const p = queueItem?.prescription as any;
      const romTarget = p?.romTargetDegrees ?? p?.romAcceptableMin ?? null;
      const encourageTarget = p?.encourageThreshold ?? null;
      const holdTargetMs = queueItem?.prescription?.hold?.durationMs ?? null;
      const repTimeline = exerciseRepTimelineRef.current[i] ?? [];
      const peaks = repTimeline.filter(r => r.outcome === "success" && r.peakRomDeg !== null).map(r => r.peakRomDeg as number);
      const firstHalfPeaks = peaks.slice(0, Math.ceil(peaks.length / 2));
      const secondHalfPeaks = peaks.slice(Math.ceil(peaks.length / 2));
      const avgFirst = firstHalfPeaks.length > 0 ? Math.round(firstHalfPeaks.reduce((a, b) => a + b, 0) / firstHalfPeaks.length) : null;
      const avgSecond = secondHalfPeaks.length > 0 ? Math.round(secondHalfPeaks.reduce((a, b) => a + b, 0) / secondHalfPeaks.length) : null;
      const romTrend = avgFirst !== null && avgSecond !== null ? (avgSecond - avgFirst) : null;
      const holds = repTimeline.filter(r => r.outcome === "success" && r.holdMs !== null).map(r => r.holdMs as number);
      const avgHoldS = holds.length > 0 ? (holds.reduce((a, b) => a + b, 0) / holds.length / 1000).toFixed(1) : null;
      const holdCompliance = holdTargetMs && holds.length > 0
        ? Math.round(holds.filter(h => h >= holdTargetMs * 0.9).length / holds.length * 100)
        : null;
      const conf = exerciseLandmarkConfidenceRef.current[i] ?? null;
      const perRepStr = repTimeline.map(r =>
        `    Rep ${r.rep}: ${r.outcome === "success" ? "✓" : "✗"} peak=${r.peakRomDeg !== null ? r.peakRomDeg.toFixed(1) + "°" : "n/a"} hold=${r.holdMs !== null ? (r.holdMs / 1000).toFixed(1) + "s" : "n/a"}${r.failureReason ? " FAIL:" + r.failureReason.replace(/_/g, " ") : ""}`
      ).join("\n");
      return `Exercise ${i + 1}: ${ex.exerciseName}
  Reps: ${ex.successfulReps}/${ex.repTarget} successful (${ex.failedReps} failed)
  ROM target: ${romTarget !== null ? romTarget + "°" : "population norm"} | Encourage-to: ${encourageTarget !== null ? encourageTarget + "°" : "not set"}
  Avg peak ROM: ${exercisePeakMetricsRef.current[i]?.length ? Math.round(exercisePeakMetricsRef.current[i].reduce((a, b) => a + b, 0) / exercisePeakMetricsRef.current[i].length) + "°" : "n/a"}
  ROM trend (early vs late reps): ${romTrend !== null ? (romTrend > 0 ? "+" : "") + romTrend + "° (early avg " + avgFirst + "° → late avg " + avgSecond + "°)" : "insufficient data"}
  Hold target: ${holdTargetMs !== null ? (holdTargetMs / 1000).toFixed(1) + "s" : "none"} | Avg hold: ${avgHoldS !== null ? avgHoldS + "s" : "n/a"} | Hold compliance (≥90%): ${holdCompliance !== null ? holdCompliance + "%" : "n/a"}
  Failures — height: ${ex.failureReasons.height} hold: ${ex.failureReasons.hold} balance: ${ex.failureReasons.balance} isolation: ${ex.failureReasons.isolation}
  Landmark confidence: ${conf !== null ? conf + "%" : "not captured"}
  Per-rep detail:
${perRepStr}`;
    }).join("\n\n");

    // v0.64.0: the patient's own summary, asked for alongside the clinical one (lib/session/patientSummary.ts).
    const reached = new Set(allEx.map((ex) => ex.exerciseName));
    const summaryIn: SummaryInput = {
      firstName: patientName ? patientName.split(" ")[0] : null,
      exercises: allEx.map((ex, i) => ({
        name: ex.exerciseName, slug: sessionQueue.getActiveQueue()[i]?.prescription.id ?? null,
        successful: ex.successfulReps, prescribed: ex.repTarget,
        fails: (exerciseRepTimelineRef.current[i] ?? []).filter((r) => r.outcome === "failed" && r.failureReason).map((r) => r.failureReason as string),
      })),
      notDone: partial ? fullQueue.map((q) => q.displayName).filter((n) => !reached.has(n)) : [],
      feedback: feedbackRef.current,
    };
    const patientAsk = fetch("/api/coach", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: patientPrompt(summaryIn), fast: true, maxTokens: 300,
        system: `You are ${COACH_NAME}, a warm physiotherapy coach. Answer with JSON only.` }),
    }).then((r) => (r.ok ? r.json() : null)).then((d) => (d?.text as string | undefined) ?? null).catch(() => null);

    // Generate clinical AI summary
    let aiSummary = "Session data recorded.";
    try {
      const summaryPrompt = `You are a clinical physiotherapy analyst writing a session report for a physiotherapist and physician. Be analytical, specific, and clinically precise. Do not use generic praise.

PATIENT: ${patientProfile.type.replace(/_/g, " ")} | Session duration: ${Math.round(durationMs / 60000)} min | Mobility score: ${mobilityScore}/100${partial ? " (session ended early)" : ""}

SESSION DATA:
${exerciseClinicalData}

Write a clinical summary covering:
1. Overall session performance and mobility score interpretation
2. Per-exercise ROM achievement vs target — did the patient meet, exceed, or fall short?
3. Hold compliance — were prescribed hold durations maintained?
4. Failure patterns — what types of failures occurred and what do they suggest clinically?
5. ROM trend within exercises — any sign of fatigue or warm-up effect across reps?
6. Any compensation or isolation failures that warrant attention
7. Recommended focus for the next session

Format: 3-5 short clinical paragraphs. No bullet points. No patient-facing language. Write as if handing this to the treating physiotherapist.
The app does not record pain or symptoms: never state that pain was or was not reported, felt or absent.`;

      const res = await fetch("/api/coach", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: summaryPrompt,
          system: "You are a clinical physiotherapy analyst. Write concise, data-driven clinical session reports for physiotherapists. No praise, no patient-facing language, no bullet points. Pure clinical analysis."
        }),
      });
      if (res.ok) {
        const d = await res.json();
        if (d.text) aiSummary = d.text;
      }
    } catch { /* use default */ }

    const forPatient = patientSummary(summaryIn, await patientAsk);
    writeDebugLog("info", "RESULTS", `Patient summary (${forPatient.ai ? "AI" : "fixed"}): ${forPatient.well} | ${forPatient.next}`);

    // Show post-session summary overlay immediately
    setSessionSummary({
      headline: headline(summaryIn),
      well: forPatient.well,
      next: forPatient.next,
      notDone: summaryIn.notDone,
      paused: partial && endModeRef.current.status === "paused",
      mobilityScore,
      durationMs,
      partial,
      exerciseResults: allEx.map(ex => ({
        name: ex.exerciseName,
        successful: ex.successfulReps,
        prescribed: ex.repTarget,
        failed: ex.failedReps,
      })),
      // v0.116.0 (the owner's request): what placing and calibrating looked like to the coach, at the bottom.
      setupReport: coach.showSetupReport ? safeSetupReport() : null,
    });

    // Saved through the server (v0.23.0, app/api/session/results): patients are not signed in, and
    // the anon client could only write while a physio was signed in on the same browser.
    if (!prescriptionId) { writeDebugLog("warning", "RESULTS", "No session id: results not saved"); return; }
    try {
      const queue = sessionQueue.getActiveQueue();
      const exerciseRows = allEx.map((ex, i) => {
        const queueItem = queue[i];
        const repTarget = ex.repTarget;
        const attempted = ex.successfulReps + ex.failedReps;
        const holdCompliance = repTarget > 0 ? ex.successfulReps / repTarget : null;

        // Aggregate per-rep peak metrics collected during the session
        const peakMetrics = exercisePeakMetricsRef.current[i] ?? [];
        const avgMetric = peakMetrics.length > 0
          ? peakMetrics.reduce((a, b) => a + b, 0) / peakMetrics.length
          : null;

        // Aggregate per-rep hold durations collected during the session
        const holdDurations = exerciseHoldDurationsRef.current[i] ?? [];
        const avgHold = holdDurations.length > 0
          ? holdDurations.reduce((a, b) => a + b, 0) / holdDurations.length
          : null;

        // target_metric_degrees = the calibrated physio target the patient was
        // working toward — targetThreshold is post-calibration physio target,
        // NOT target.targetValue which is romNorm (population norm, not the goal)
        const targetMetric = queueItem?.prescription.targetThreshold ?? null;

        return {
          slug: queueItem?.prescription.id ?? null,
          sequence_order: i,
          reps_prescribed: repTarget,
          reps_attempted: attempted,
          reps_successful: ex.successfulReps,
          reps_failed: ex.failedReps,
          hold_compliance_rate: holdCompliance,
          avg_hold_ms: avgHold,
          avg_metric_degrees: avgMetric,
          target_metric_degrees: targetMetric,
          failed_hold_count: ex.failureReasons.hold,
          failed_height_count: ex.failureReasons.height,
          failed_balance_count: ex.failureReasons.balance,
          failed_isolation_count: ex.failureReasons.isolation,
          movement_timeline: exerciseRepTimelineRef.current[i]?.length
            ? exerciseRepTimelineRef.current[i]
            : null,
          landmark_confidence_pct: exerciseLandmarkConfidenceRef.current[i] ?? null,
          comfortable_range_deg: reachRangeRef.current[i] ?? null,
          // v0.22.0: done standing, seated or mixed (arm exercises with a stand invite).
          posture: queueItem ? framingIntelligence.takePosture(queueItem.prescription.id) : null,
        };
      });

      if (feedbackRef.current || questionnaireRef.current) feedbackSentRef.current = true; // goes with the results
      const res = await fetch("/api/session/results", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionId: prescriptionId,
          session: { ...(repeatRound ? { repeat_round: repeatRound } : {}), started_at: startedAt, completed_at: completedAt, duration_ms: durationMs, mobility_score: mobilityScore, claude_summary: aiSummary, summary_clinical: aiSummary,
            summary_patient: encodePatientSummary(forPatient),
            ...(feedbackRef.current ? { patient_feedback: feedbackRef.current } : {}),
            ...(questionnaireRef.current ? { questionnaire: questionnaireRef.current } : {}),
            scan_quality: scanResultsRef.current, adaptations: brainRef.current.adaptations, calibration: learnedRef.current,
            looks: looksRef.current, calibration_checks: calibChecksRef.current, coach_plans: plansRef.current,
            plan_cycle: plansRef.current.length ? { built: planBuiltRef.current, track: planTrackRef.current.record() } : null,
            setup_memory: (noteStation(sessionQueue.getActivePrescription()?.station), memoryRef.current.take(new Date().toISOString())) },
          exercises: exerciseRows,
        }),
      });
      const out = await res.json().catch(() => ({}));
      if (res.ok) {
        writeDebugLog("success", "RESULTS", `Results saved — ${exerciseRows.length} exercises`, `id=${out.id}`);
        if (plansRef.current.length && out.id) {
          // v0.86.0 (C4): the review of the plans, written on the server (it carries on if the page closes).
          fetch("/api/coach/plan/review", { method: "POST", keepalive: true, headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ sessionId: prescriptionId, resultId: out.id }) })
            .then((r) => r.json()).then((j) => writeDebugLog(j?.review ? "info" : "warning", "PLAN-AI",
              j?.review ? `Reviewed (${j.review.by}): ${j.review.outcome}. ${j.review.summary}` : `No review: ${j?.error ?? "?"}`))
            .catch(() => {});
        }
        const achieved: string[] = Array.isArray(out.achieved) ? out.achieved.filter((t: unknown): t is string => typeof t === "string") : [];
        if (achieved.length) {
          writeDebugLog("success", "GOALS", `Goal${achieved.length === 1 ? "" : "s"} achieved: ${achieved.join("; ")}`);
          setSessionSummary((s) => (s ? { ...s, trophies: achieved } : s));
        }
        reviewAskedRef.current = false;
        if ((feedbackRef.current || questionnaireRef.current) && !feedbackSentRef.current) {
          // Sent with the results only if it was chosen before they went; otherwise now.
          resultIdRef.current = out.id ?? null;
          sendFeedback();
        } else { resultIdRef.current = out.id ?? null; reviewThumbsDown(); } // a thumbs down that went with the results
      }
      else writeDebugLog("error", "RESULTS", `Saving results failed (${res.status})`, out.error ?? "");


    } catch (err) {
      writeDebugLog("error", "RESULTS", "writeSessionResults threw", err instanceof Error ? err.message : String(err));
    }
  }

  // ============================================================
  // FLUSH DEBUG LOG TO SUPABASE
  // ============================================================
  // Writes the full in-memory debug log as a single JSON blob.
  // Called at session end, on pause, and on error.
  // Claude can query session_debug_logs directly via Supabase MCP
  // to diagnose framing and engine issues without any copy-paste.
  // ============================================================

  async function flushDebugLogToSupabase(reason: "session_end" | "pause" | "error" | "manual" | "page_hidden" | "periodic") {
    if (!prescriptionId) return; // no session ID — can't associate the log
    try {
      // globalDebugLog is newest-first — reverse to get chronological order for Supabase
      const allEntries = [
        { level: "info", category: "APP", message: `app ${versionLabel()} · assignment ${assignmentCode(prescriptionId)}`, app_version: APP_VERSION, app_commit: APP_COMMIT, app_branch: APP_BRANCH, assignment: assignmentCode(prescriptionId), timestamp: new Date().toISOString() },
        ...[...globalDebugLog].reverse(),
      ];
      const framingOnly = allEntries.filter(e => e.category === "FRAMING" || e.level === "FRAMING_VOICE" || e.level === "FRAMING_SNAP");
      const exerciseCount = sessionQueue.getActiveQueue().length;

      // Through the server (v0.23.0, app/api/session/log), so real patients' sessions leave a log too.
      const res = await fetch("/api/session/log", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        keepalive: reason === "page_hidden" && JSON.stringify(allEntries).length < 60000,
        body: JSON.stringify({ sessionId: prescriptionId, flushReason: reason, logEntries: allEntries, framingEntries: framingOnly, exerciseCount }),
      });
      const error = res.ok ? null : { message: `${res.status}` };

      if (error) {
        console.warn("[DEBUG FLUSH] Failed to write debug log:", error.message);
      } else {
        console.log(`[DEBUG FLUSH] Wrote ${allEntries.length} entries (${framingOnly.length} framing) — reason=${reason} session=${prescriptionId}`);
      }
    } catch (err) {
      console.warn("[DEBUG FLUSH] Threw:", err);
    }
  }

  // Save the log when the tab is hidden or closed mid-session too, so a test
  // run that is never ended with End still reaches session_debug_logs.
  const flushRef = useRef(flushDebugLogToSupabase);
  flushRef.current = flushDebugLogToSupabase;
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === "hidden" && sessionQueue.sessionStarted && globalDebugLog.length > 0) {
        void flushRef.current("page_hidden");
      }
    };
    document.addEventListener("visibilitychange", onHide);
    // And every 30 s while it runs, so every test run reaches Supabase even
    // if the tab is left open (each row holds the whole log so far; read the
    // newest row per session).
    const timer = sessionQueue.sessionStarted
      ? window.setInterval(() => { if (globalDebugLog.length > 0) void flushRef.current("periodic"); }, 30000)
      : null;
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      if (timer !== null) window.clearInterval(timer);
    };
  }, [sessionQueue.sessionStarted]);

  // Switching to another tab pauses the session (Resume carries on).
  const pauseRef = useRef<(why?: "tab" | "button") => void>(() => {});
  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState === "hidden" && sessionQueue.sessionStarted && sessionPhaseRef.current === "running") {
        writeDebugLog("info", "SESSION", "Tab hidden: pausing");
        pauseRef.current("tab");
      }
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [sessionQueue.sessionStarted]);

  // Walking away: nobody seen for 10 s pauses the coaching, a countdown shows from 60 s, and at 90 s the session is
  // saved (paused, resumable today) and ends. Seeing the patient again carries on at once. v0.50.0 (S3 step 2): this is
  // the Playbook's `walked_away` situation (lib/playbook/playbook.ts): its ladder (pause, countdown, end) and its end
  // step (back) are carried out by `awayStep`, called from the tick; `away` (the overlay) is derived there too.
  const endRef = useRef<(partial: boolean, mode: { status: "paused" | "completed"; reason?: string }) => void>(() => {});
  // What the tick reads of this render (its closure would be stale).
  const uiRef = useRef({ voiceOn: true, isPaused: false, summary: false, started: false });
  uiRef.current = { voiceOn, isPaused, summary: !!sessionSummary, started: sessionQueue.sessionStarted };
  const awayKindRef = useRef<AwayState["kind"]>("present");
  const awaySaidAtRef = useRef(0); // "I can't see you" at most every 30 s
  const awayStep = (step: string) => {
    if (flowRef.current.over) return;
    const say = (text: string) => { voice.say({ source: "system", text }); };
    if (step === "pause") {
      writeDebugLog("warning", "SESSION", "Patient not seen for 10 s: pausing");
      coachingBrain.setVoiceEnabled(false);
      if (Date.now() - awaySaidAtRef.current > 30000) {
        awaySaidAtRef.current = Date.now();
        say("I can't see you. Your session is paused. Step back in front of the camera to carry on.");
      }
    } else if (step === "countdown") {
      writeDebugLog("warning", "SESSION", "Patient away 60 s: countdown to save and end");
      say("Your session will be saved and closed in thirty seconds.");
    } else if (step === "back") {
      writeDebugLog("info", "SESSION", "Patient back: carrying on");
      coachingBrain.setVoiceEnabled(uiRef.current.voiceOn);
      if (flowRef.current.mayWelcomeBack() && !uiRef.current.summary && !fallGoalRef.current && !stopGoalRef.current) say("Welcome back. Let's carry on.");
    } else if (step === "end") {
      writeDebugLog("warning", "SESSION", "Patient away 90 s: saving and ending (paused)");
      endRef.current(true, { status: "paused", reason: "walked_away" });
    }
  };
  /** The overlay's state from the situation (the countdown's seconds). */
  const deriveAway = (active: boolean, unseenS: number) => {
    const c = coachRef.current;
    const next: AwayState = active ? awayState(unseenS, { pause: c.awayPauseSeconds, countdown: c.awayCountdownSeconds, end: c.awayEndSeconds }) : { kind: "present" };
    awayKindRef.current = next.kind;
    setAway((prev) => (prev.kind === next.kind && (next.kind !== "countdown" || (prev as any).secondsLeft === next.secondsLeft) ? prev : next));
  };
  function imBack() {
    lastSeenMsRef.current = Date.now();
    presenceRef.current.reset(Date.now());
    setAway({ kind: "present" });
  }

  // Welcome back: Continue runs only the unfinished exercises; Start over
  // runs them all. Begin waits a render so the run queue is in place.
  function continueSession() {
    setRunIndexes(resume.remaining);
    setPendingBegin(true);
  }
  function startOver() {
    setRunIndexes(null);
    setPendingBegin(true);
  }
  useEffect(() => {
    if (!pendingBegin) return;
    setPendingBegin(false);
    void beginCombinedSession();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingBegin, combinedQueue]);

  async function beginCombinedSession() {
    primeAudio(); // a click: lets Leena's mouth follow the real sound (lib/voice/lipSync.ts)
    if (combinedQueue.length === 0) return;
    sessionStartedAtMsRef.current = Date.now();
    // Clear the buffer from any previous session, but keep why the natural voice was refused before Begin (v0.109.1,
    // run A-635414C9: its three refusals were cleared here, and the log never said why the voice wasn't Marin).
    globalDebugLog = globalDebugLog.filter((e) => e.category === "VOICE" && /^natural voice/.test(e.message));
    writeDebugLog("info", "SESSION", `Beginning — ${combinedQueue.length} exercise(s), patient: ${patientProfile.type}`, `app ${versionLabel()}`);
    if (planLines?.length) writeDebugLog("info", "PLAN", planLines[0], planLines.slice(1).join(" | "));
    if (!capture) { const ml = memoryLines(lastSetup); writeDebugLog("info", "MEMORY", ml[0], ml.slice(1).join(" | ")); }
    { const sl = setupPlanLines(setupPlan); writeDebugLog("info", "SETUP", sl[0], sl.slice(1).join(" | ")); }
    // The coaching specs that coach this session (v0.84.0, docs/COACH_PLAN.md C1): approved by the clinic, given to the AI.
    for (const e of brief?.exercises ?? []) {
      writeDebugLog("info", "SPEC", e.spec ? `${e.name}: ${specLine(e.spec, e.specVersion ?? 1)}` : `${e.name}: no approved coaching spec`);
    }
    for (const l of planLogRef.current) writeDebugLog("info", "PLAN-AI", l);
    planLogRef.current = [];
    // Fetch the lines every session says, and each exercise's own coaching lines, ahead of time,
    // so the natural voice plays them without a wait (v0.20.0).
    {
      resetVariety();
      const lines = new Set<string>(COMMON_LINES);
      [SIT_BACK_LINE, CAMERA_STALLED_LINE, CAMERA_BACK_LINE].forEach((l) => lines.add(l)); // v0.53.2
      allVariantLines().forEach((t) => lines.add(t)); // v0.42.4: the positioning lines' other wordings
      REACH_TIMED_LINES.forEach((t) => lines.add(t)); // v0.28.6: the quick check's hold count and "slowly down"
      // v0.44.4: its explanation, "watch me" and the ask, for each movement and arm.
      for (const k of ["forward", "side"] as const) for (const sd of ["right", "left", "both"] as const) reachLines(k, sd).forEach((t) => lines.add(t));
      CHANGE_LINES.forEach((t) => lines.add(t)); // v0.55.0: a change of position, and a re-check's reason
      recheckLines().forEach((t) => lines.add(t));
      [SCAN_START_LINE, SCAN_AGAIN_LINE, SCAN_DONE_LINE, SCAN_STILL_LINE, SCAN_STILL_AGAIN_LINE, REST_FIRST_LINE, REST_FIRST_ARM_LINE].forEach((t) => lines.add(t)); // v0.31.0: the once-per-group scan
      // v0.30.0: every wording the coach rotates through, made ahead too.
      Object.values(VARIANTS).flat().forEach((t) => lines.add(t));
      [...wrongArmLines("right"), ...wrongArmLines("left"), wrongArmMirrorLine("right"), wrongArmMirrorLine("left"), wrongCurlLine("right"), wrongCurlLine("left"), wrongKneeLine("right"), wrongKneeLine("left"), pathAgainLine("forward", "right"), pathAgainLine("side", "right"), pathAgainLine("side", "both"), ...wrongLegLines("right"), ...wrongLegLines("left"), ...wrongWayLines("right"), ...wrongWayLines("left"), armUpLine("left"), armUpLine("right"), SIT_DOWN_LINE].forEach((t) => lines.add(t));
      if (combinedQueue.some((q) => movementOf(q.prescription.id) === "standing_side_bend")) SIDE_BEND_LINES.forEach((t) => lines.add(t));
      if (coachRef.current.struggleOn) STRUGGLE_LINES.forEach((t) => lines.add(t));
      if (coachRef.current.gradeOn) GRADE_LINES.forEach((t) => lines.add(t));
      if (combinedQueue.some((q) => q.prescription.brief?.ceiling != null)) HIGH_ENOUGH_LINES.forEach((t) => lines.add(t));
      {
        // v0.25.2: the stand question is made ahead too (made on the spot, it played garbled as the camera started).
        const m = initialPatientProfile?.mobility ?? {};
        const mode = standAsk(m);
        if (mode) {
          for (const seen of [true, false]) { const l = askLines(mode, supportLine(m), seen); lines.add(l.ask); lines.add(l.retry); }
          Object.values(STAND_LINES).forEach((t) => lines.add(t));
        }
      }
      for (const it of combinedQueue) {
        const c = (it.prescription as any)?.coaching ?? {};
        for (const v of Object.values(c)) {
          if (typeof v === "string" && v.length <= 160) lines.add(v);
          else if (Array.isArray(v)) v.forEach((x) => typeof x === "string" && x.length <= 160 && lines.add(x));
        }
      }
      preloadLines([...lines].slice(0, 240)); // v0.44.4: 170 (the quick check's own lines); v0.55.0: 220 (each arm, changes, re-checks); v0.55.1: 230 (side bends the wrong way); v0.92.0: 240 (the after-session questions)
    }
    exerciseLandmarkConfidenceRef.current = {};
    exercisePeakMetricsRef.current = {};
    exerciseHoldDurationsRef.current = {};
    exerciseRepTimelineRef.current = {};
    liveConfidenceSnapshotRef.current = null;
    checkAiEngine(true);

    flowRef.current.reset();
    setEndingUi(false);
    playbookRef.current.reset();
    inferenceLoop.resetPeople();
    ledgerRef.current = new SessionLedger();
    planTrackRef.current = new PlanTracker();
    ledgerRef.current.setHistory(patientHistory);
    ledgerRef.current.setBrief(brief ?? null);
    ledgerRef.current.setSessionNote(repeatFact(repeatRound));
    brainRef.current = new BrainGate();
    brainBackAtRef.current = null;
    pbSaidRef.current = new Set();
    clearFormRefs();
    memoryRef.current = new MemoryRecorder();
    deferredIntroRef.current = false;
    scanGoalRef.current = null;
    fallWatchRef.current.reset(); stopWatchRef.current.reset(); stopHeldRef.current = 0; fallGoalRef.current = null; fallClickRef.current = false; setFallRaise(null); stopGoalRef.current = null; stopClickRef.current = null; stopEndAtRef.current = null; setStopConfirm(null);
    seeSkipRef.current = { skipping: false, retries: new Map(), skipped: new Set(), why: new Map(), pendingWhy: "see" };
    const started = sessionQueue.beginSession(combinedQueue);
    if (!started) { writeDebugLog("error", "SESSION", "beginSession returned false"); return; }
    // Progress: continuing keeps what was finished earlier today.
    const startDone = runIndexesRef.current ? resume.done : [];
    doneIdxRef.current = startDone;
    setDoneIdx(startDone);
    lastSeenMsRef.current = Date.now();
    presenceRef.current.reset(Date.now());
    if (runIndexesRef.current) writeDebugLog("info", "SESSION", `Continuing: exercises ${runIndexesRef.current.map((i) => i + 1).join(", ")} of ${fullQueue.length}`);
    postProgress("in_progress", startDone);
    setSelectorCollapsed(true);
    patientContext.beginSession();
    patientContext.beginExercise(combinedQueue[0].prescription, 0, combinedQueue.length);

    // ── PHASE: greeting ──────────────────────────────────────────────────
    // Generate and speak a personalised greeting before camera starts.
    sessionPhaseRef.current = "greeting"; flowRef.current.setPhase("greeting");
    setSessionPhase("greeting");
    greetingSpokenRef.current = false;
    voice.setStage("greeting");
    voice.say({ source: "greeting", text: openerLine });
    setGreetingCaption(openerLine);

    // Build greeting text
    const firstName = patientName ? patientName.split(" ")[0] : "there";

    // v0.128.0 (lib/coach/opening.ts, run A-E8A38423, the owner: "sometimes it makes no sense how she starts"): ONE
    // thing from earlier sessions, today's exercises in everyday words, no question she can't hear the answer to; the
    // AI's words are checked, else a fixed line.
    const point = openingPoint(patientHistory.sessions ? patientHistory : null, repeatRound ?? null);
    const slugsToday = combinedQueue.map((q) => q.prescription.id ?? "");
    const fallback = fallbackGreeting(point, slugsToday);
    let greetingText: string;
    try {
      const pr = greetingPrompt({ coach: COACH_NAME, opener: openerLine, point, slugs: slugsToday, goal: brief?.patient.goal ?? null });
      const resp = await fetch("/api/coach", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ system: pr.system, messages: [{ role: "user", content: pr.user }] }),
      });
      const data = await resp.json();
      const ai = String(data.text || (data.content?.[0]?.text ?? "")).replace(/\s+/g, " ").trim();
      if (greetingOk(ai, [firstName === "there" ? "" : firstName, COACH_NAME])) greetingText = ai;
      else { greetingText = fallback; writeDebugLog("warning", "GREETING", `The AI's greeting wasn't said (a question, too long, a name or a list): "${ai.slice(0, 160)}"`); }
    } catch {
      greetingText = fallback;
    }
    writeDebugLog("info", "GREETING", `About earlier sessions: ${point.kind} (${point.fact})`);
    // Always end with what happens next, in fixed words (v0.25.1).
    greetingText = `${greetingText.trim()} ${cameraLine}`;

    writeDebugLog("info", "GREETING", "Speaking greeting", greetingText.slice(0, 100));
    setGreetingCaption(`${openerLine} ${greetingText}`.replace(/\s+/g, " ").trim());

    // Speak the greeting, then start camera for framing phase. Dropped
    // (muted) or said, the camera starts when it is over.
    voice.say({
      source: "greeting",
      text: greetingText,
      onDone: () => { greetingSpokenRef.current = true; startFramingPhase(); },
    });
    // The voice always reports the end (it has its own watchdog). This only
    // covers a voice that never started; it used to fire at 12 s and start the
    // camera while a long greeting was still being said (run A-A8452F67).
    window.setTimeout(() => {
      if (!greetingSpokenRef.current && !voice.speaking()) startFramingPhase();
    }, 30000);
  }

  async function startFramingPhase() {
    if (framingConfirmedRef.current) return; // already advanced
    if (sessionPhaseRef.current === "framing") return; // already started (it ran twice)
    greetingSpokenRef.current = true;
    sessionPhaseRef.current = "framing"; flowRef.current.setPhase("placing");
    setSessionPhase("framing");
    prereqWasFailingRef.current = false;
    framingPhaseStartMsRef.current = Date.now();
    writeDebugLog("info", "SESSION", "Framing phase started — camera on");

    framingIntelligence.reset("Checking your position…");
    try {
      await cameraRef.current?.startCamera();
    } catch (error) {
      writeDebugLog("error", "SESSION", "Camera failed", String(error));
      sessionQueue.endSession();
    }
  }

  function handleCameraReady(video: HTMLVideoElement) {
    videoElementRef.current = video;
    if (!startClockRef.current) startClockRef.current = { cam: Date.now(), placed: null, logged: false };
    const prescription = sessionQueue.getActivePrescription();
    writeDebugLog("info", "CAMERA", "Camera ready", `prescription=${prescription?.id ?? "null"} phase=${sessionPhaseRef.current}`);
    if (!prescription) { writeDebugLog("error", "CAMERA", "No active prescription"); return; }

    // In framing phase — start inference loop but suppress exercise_started coaching
    // (greeting already explained the protocol). forcePreExerciseCheck handles voice.
    framingIntelligence.forcePreExerciseCheck(null, createEmptyFeatures(), prescription, Date.now());
    inferenceLoop.setRecording(!!prescriptionId && coachRef.current.recordSessions,
      { sessionId: prescriptionId ?? null, index: () => sessionQueue.getActiveQueueIndex?.() ?? 0 });
    inferenceLoop.setMultiPerson(coachRef.current.multiPerson);
    inferenceLoop.setSeeTune({ tipAfterMs: coachRef.current.seeTipAfterSeconds * 1000, maxTips: coachRef.current.seeMaxTips, skipAfterMs: coachRef.current.seeSkipAfterSeconds * 1000 });
    inferenceLoop.setNoCountTune({ tipMisses: coachRef.current.noCountTipMisses, skipMisses: coachRef.current.noCountSkipMisses, skipOpenMs: coachRef.current.noCountSkipSeconds * 1000, hardMisses: coachRef.current.noCountHardMisses });
    inferenceLoop.startLoop(video, sessionQueue.getActivePrescription, handleExerciseComplete, stableCoachingCallbacks, framingCallbacks, readinessEvaluator);
    // Start ghost render loop
    // Reset frame smoothing so first exercise anchors cleanly to fresh pose
    ghostFrameInitRef.current = false;
    ghostRepCountRef.current = 0;
    ghostPrevPhaseRef.current = "";
    ghostPhaseSeenRef.current = "";
    repCoachRef.current.reset();
    narratorRef.current.reset();
    postureLatchRef.current = null;
    {
      // v0.22.0: ask once to stand for the arm exercises when the physio set standing (or when able).
      const m = initialPatientProfile?.mobility ?? {};
      // v0.104.1: not offered again once placed when the camera line already said they may sit or stand.
      framingIntelligence.configureStandInvite(standAsk(m), supportLine(m), buttonSide(m), setupPlan.offersStanding && !capture);
      framingIntelligence.setPlan(sessionQueue.getActiveQueue().map((it) => it.prescription).filter(Boolean));
    }
    handSamplesRef.current = [];
    reachRef.current = null;
    calibGoalRef.current = null;
    afterCalibRef.current = null; heldVisionLineRef.current = null;
    openingRef.current = null;
    reentryRef.current = null;
    setVoiceRef.current.clear("reset");
    conductorRef.current.clear("reset");
    inferenceLoop.setRepHold(false);
    scanPlanRef.current.reset(); // a fresh start scans and checks the range again
    setupWatchRef.current = new SetupWatch();
    learnedRef.current = [];
    visionRef.current = new VisionWatch(); stuckRef.current = new StuckWatch(); stuckChecksRef.current = new Map(); visionSaidRef.current = new Set(); visionPlacedRef.current = null; looksRef.current = []; calibChecksRef.current = []; calibLooksRef.current = new Map(); calibByKeyRef.current = new Map(); calibMetaRef.current = new Map(); calibKeyRef.current = null; therapyFinishRef.current("restarted"); therapyDoneRef.current = new Set(); voiceTrackRef.current.reset(); guideTrackRef.current.reset();
    currentReachRef.current = null;
    rebaseWhyRef.current = null;
    scanResultsRef.current = [];
    flowRef.current.cameraStarted(); // not reset(): that put a placing session back to idle and muted placement (v0.53.1)
    playbookRef.current.reset();
    inferenceLoop.resetPeople();
    ledgerRef.current = new SessionLedger();
    planTrackRef.current = new PlanTracker();
    ledgerRef.current.setHistory(patientHistory);
    ledgerRef.current.setBrief(brief ?? null);
    ledgerRef.current.setSessionNote(repeatFact(repeatRound));
    brainRef.current = new BrainGate();
    brainBackAtRef.current = null;
    pbSaidRef.current = new Set();
    clearFormRefs();
    memoryRef.current = new MemoryRecorder();
    deferredIntroRef.current = false;
    scanGoalRef.current = null;
    fallWatchRef.current.reset(); stopWatchRef.current.reset(); stopHeldRef.current = 0; fallGoalRef.current = null; fallClickRef.current = false; setFallRaise(null); stopGoalRef.current = null; stopClickRef.current = null; stopEndAtRef.current = null; setStopConfirm(null);
    ghostReadyStartRef.current = performance.now();
    ghostTransitionRef.current = { active: false, startMs: 0, fromGhostT: 0 };
    ghostLogRef.current = [];
    ghostSetLogRef.current?.([]);
    startGhostLoop();
  }

  function startAutoFrame() {
    cancelAnimationFrame(vpRafRef.current);
    function afTick() {
      const frame = ghostFrameRef.current;
      const container = cameraContainerRef.current;
      if (container && frame && frame.personDetected) {
        const lms = frame.landmarks as Record<string, {x:number;y:number;score?:number}|undefined>;
        const pts = Object.values(lms).filter(lm => lm && (lm.score ?? 1) > 0.15) as {x:number;y:number}[];
        if (pts.length >= 2) {
          const W = container.clientWidth; const H = container.clientHeight;
          let mnX=Infinity,mxX=-Infinity,mnY=Infinity,mxY=-Infinity;
          for (const p of pts) { mnX=Math.min(mnX,p.x); mxX=Math.max(mxX,p.x); mnY=Math.min(mnY,p.y); mxY=Math.max(mxY,p.y); }
          const padX=(mxX-mnX)*0.35+0.05; const padY=(mxY-mnY)*0.28+0.05;
          const bx=Math.max(0,mnX-padX); const by=Math.max(0,mnY-padY);
          const bw=Math.min(1,mxX+padX)-bx; const bh=Math.min(1,mxY+padY)-by;
          const tScale=Math.max(1,Math.min(3.5,Math.min(1/bw,1/bh)));
          const tOX=0.5-(bx+bw/2)*tScale; const tOY=0.5-(by+bh/2)*tScale;
          const L=0.06;
          vpScaleRef.current += (tScale - vpScaleRef.current)*L;
          vpOXRef.current    += (tOX   - vpOXRef.current)*L;
          vpOYRef.current    += (tOY   - vpOYRef.current)*L;
          const s=vpScaleRef.current; const ox=vpOXRef.current; const oy=vpOYRef.current;
          container.style.transformOrigin = "top left";
          container.style.transform = `scale(${s}) translate(${(ox/s)*W}px, ${(oy/s)*H}px)`;
        }
      }
      vpRafRef.current = requestAnimationFrame(afTick);
    }
    vpRafRef.current = requestAnimationFrame(afTick);
  }

  function startGhostLoop() {
    cancelAnimationFrame(ghostAnimRef.current);

    // ── TRANSITION_MS: time to fade ghost to rest between exercises ──────────
    const TRANSITION_MS = 300;

    let lastT = performance.now();

    // The voice stage, the Situation Playbook and the brain. v0.53.2 (run A-27B2B914): this ran only on frames with a
    // person in them, so with nobody seen at all (the camera went dark) walking away never started: no pause, no
    // countdown, no save, the timer running on. It now runs on every frame, a person or not.
    // v0.108.0: the conductor's say during the set, one frame (lib/conductor/setVoice.ts).
    function setVoiceStep(now: number) {
      bindSetVoice((line) => setVoiceRef.current.propose(line, Date.now()));
      const sv = setVoiceRef.current;
      const running = sessionPhaseRef.current === "running" && !flowRef.current.over && !restScreenRef.current;
      const moment = {
        now,
        inSet: running,
        phase: (ghostPhaseInfRef.current as RepPhase) ?? "ready",
        // The opening isn't a hold here: it speaks for itself, and the guide's first showing and a wrong arm are said as before.
        held: frozenNowRef.current !== null || reentryHolds() || reachRef.current !== null || inferenceLoop.standingInSeated(),
        voiceBusy: voice.busy(),
        exercise: sessionQueue.getActiveQueueIndex(),
        wrongLimb: repCoachRef.current.wrongArmNow || repCoachRef.current.wrongWayNow,
      };
      // v0.108.3: a line no longer true is cut while being said (a wrong-arm correction after the patient switched).
      const cut = sv.stale(moment);
      if (cut) voice.stopOwn([cut.source], cut.why);
      const out = sv.step(moment);
      for (const e of sv.takeEvents()) {
        writeDebugLog(e.what === "said" ? "info" : "warning", "SET", setEventLine(e));
        // v0.129.0: a wrong move's correction, as it is said: she shakes her head and wags a hand with it (v0.30.0).
        if (e.what === "said" && nudgeRef.current.n.shakeOnSaid(e.tag, { now: Date.now(), phase: moment.phase, countedAt: sv.countedAt() })) {
          noStartRef.current = performance.now();
          writeDebugLog("info", "GESTURE", `Shook her head with "${e.text}"`);
        }
      }
      if (out) {
        const l = out.line;
        if (out.stop) voice.stopOwn(out.stop, "the next attempt's hold");
        const cuts: SetKind[] = ["correction", "hold", "praise"];
        voice.say({ source: l.source ?? DEFAULT_SOURCE[l.kind], text: l.text, key: l.key, interrupt: cuts.includes(l.kind), stillWanted: out.stillWanted });
      }
    }
    function stageAndPlaybook(snapNow: number, placedForCoaching: boolean) {
      setVoiceStep(snapNow);
      // v0.96.1: while the opening runs, the picture's lighting every half second (bright light behind the patient).
      if (framingIntelligence.openingRunning() && snapNow - openLightAtRef.current >= 500) {
        openLightAtRef.current = snapNow;
        framingIntelligence.setLighting(sampleLighting(videoElementRef.current));
      }
      // What the session is doing decides who may speak (lib/voice/director.ts):
      // the director drops or stops any line that doesn't belong to it.
      {
        // The session flow works it out (lib/conductor/flow.ts voiceStage): done once ending, rest, greeting,
        // positioning before running or while not placed, away when not present, reach while a quick check is due.
        const stage: VoiceStage = flowRef.current.voiceStage({ rest: restScreenRef.current, reach: reachRef.current !== null || reachDue() });
        voice.setStage(stage);
        // ── The Situation Playbook (v0.49.0, lib/playbook): one snapshot, every situation, who is in charge ──
        if (flowRef.current.phase !== "idle" && !flowRef.current.over) {
          const pre = framingIntelligence.prerequisiteResultRef.current;
          const ui = uiRef.current, c = coachRef.current;
          const unseenMs = Date.now() - lastSeenMsRef.current;
          const evs = playbookRef.current.update({
            // Watched while running; once away, a phase change on the way (placing again) doesn't end it (as before).
            watchAway: ui.started && (flowRef.current.watchesAway() || playbookRef.current.isActive("walked_away")) && !ui.isPaused && !ui.summary && !restScreenRef.current
              && !fallGoalRef.current // v0.82.0: never saved and closed while she is asking about a fall
              && !stopGoalRef.current, // v0.83.0: nor while asking if they want to stop
            fall: !!fallGoalRef.current,
            stop: !!stopGoalRef.current,
            unseenMs, awayTimes: { pause: c.awayPauseSeconds, countdown: c.awayCountdownSeconds, end: c.awayEndSeconds },
            gateHolding: inferenceLoop.gateHolding(),
            // The coaching moments, read only where the brain could ask (between reps in an exercise).
            coaching: stage === "exercise" && ghostPhaseInfRef.current === "ready"
              ? situationsOf(ledgerRef.current.current, { now: snapNow, askedAt: ledgerRef.current.current?.startedAt ?? null,
                  activeAt: brainActiveAtRef.current, backAt: brainBackAtRef.current }).map((x) => x.kind)
              : [],
            now: snapNow, stage, phase: flowRef.current.phase,
            hidden: typeof document !== "undefined" && document.hidden,
            seen: presenceRef.current.present, away: awayKindRef.current,
            placed: pre.allMet, issue: pre.allMet ? null : pre.failures[0]?.id ?? null,
            handsCut: flowRef.current.placement.handsCut,
            repPhase: ghostPhaseInfRef.current ?? null,
            wrongLimb: repCoachRef.current.wrongArmNow,
            wrongMove: pathSidewaysNow() || abdFrontNow() || repCoachRef.current.wrongWayNow,
            overCeiling: ceilingRepRef.current.over,
            // v0.104.1 (run A-22AEC991): "I can see someone else close to you" was said with only the patient in view (the
            // tracking saw a second person for a moment). Said only while someone else is really in view; a lone
            // tracking jump still pauses the reps (the lock) and relocks by itself.
            peopleUnsure: inferenceLoop.people().state === "unsure" && inferenceLoop.people().others > 0,
            peopleAsk: inferenceLoop.people().asking,
          });
          for (const e of evs) writeDebugLog("info", "SITUATION", eventLine(e));
          for (const line of inferenceLoop.takePeopleLog()) writeDebugLog("info", "PEOPLE", line);
          // v0.79.0: a raised hand chose the patient: thank them.
          { const at = inferenceLoop.people().chosenAt; if (at && at !== chosenSaidRef.current) { chosenSaidRef.current = at; voice.say({ source: "system", key: "people", text: CHOSEN_LINE, interrupt: true }); } }
          // v0.136.0: trouble seeing them (lib/session/seeWatch.ts), with the picture's brightness once a second.
          if (sessionPhaseRef.current === "running") {
            if (snapNow - seeLightAtRef.current >= 1000) { seeLightAtRef.current = snapNow; inferenceLoop.setSeeLight(sampleLighting(videoElementRef.current)?.brightness ?? null); }
            for (const e of inferenceLoop.takeSeeEvents()) if (!fallGoalRef.current && !stopGoalRef.current) seeEvRef.current(e);
            // v0.155.0: not while a see skip is already leaving the exercise.
            for (const e of inferenceLoop.takeNoCountEvents()) if (!fallGoalRef.current && !stopGoalRef.current && !seeSkipRef.current.skipping) noCountEvRef.current(e);
          } else { inferenceLoop.takeSeeEvents(); inferenceLoop.takeNoCountEvents(); }
          deriveAway(playbookRef.current.isActive("walked_away"), unseenMs / 1000);
          for (const e of evs) {
            if (e.type !== "step") continue;
            // v0.82.0: while she asks about a possible fall, nothing else is said.
            if ((fallGoalRef.current || stopGoalRef.current) && e.id !== "walked_away") continue;
            if (e.id === "walked_away") awayStep(e.step);
            // v0.61.0: the person lock isn't sure who the patient is; the reps are frozen meanwhile (the loop).
            // v0.79.0: or asking them to raise a hand (peopleLine), greeting a caregiver the profile mentions.
            else if (e.id === "not_just_you") voice.say({ source: "system", key: "people", text: peopleLine({
              name: patientName ? patientName.split(" ")[0] : null, helper: !!brief?.patient.caregiver,
              asking: inferenceLoop.people().asking, retry: e.step !== "say" }) });
            // v0.51.0 (S3 step 3): the placement ladder (was the rep loop's gate voice): the problem's message, then its
            // short repeat every 8 s; the problem's id as the line's key, so the positioning voices don't repeat it.
            // v0.81.0: the first look's and the stand question's words are the conductor's set-up goal's (the
            // "question" situation is still watched and logged).
            // docs/OPENING.md step 4: once the reps are open, the re-entry goal says it (one instruction at a time).
            else if (e.id === "not_placed" && !reentryHolds()) {
              const f = pre.allMet ? null : pre.failures[0];
              const text = placementLine(e.step, f);
              if (text && f) voice.say({ source: "position", text, key: f.id });
            }
          }
        } else if (awayKindRef.current !== "present") deriveAway(false, 0);
        // ── Leena's brain (v0.44.0, lib/brain) ─────────────────────────────
        // At a calm moment in an exercise (placed, between reps, nothing being said), when something has just
        // started (tiring, struggling, the same fault, stopping short, not trying), ask her brain for one move.
        {
          const ph = ghostPhaseInfRef.current;
          const present = presenceRef.current.present && awayKindRef.current === "present";
          // v0.140.0 (run A-C6F01AAD: out of the picture 3.5 s, then "Welcome back! Lovely to see you again"): "back" is
          // only after a real absence (BACK_AFTER_MS); a step out and in again is nothing to remark on.
          // v0.141.0: the rule is lib/session/backWatch.ts (the whole-start replay runs the same one).
          if (backWatchRef.current.update(snapNow, present, ghostRepCountRef.current)) brainBackAtRef.current = snapNow;
          const quiet = !voice.speaking() && !voice.busy();
          if (ph !== "ready" || !quiet || stage !== "exercise") brainActiveAtRef.current = snapNow;
          // v0.52.0 (S3 step 4): and only when no situation above the coaching moments is in charge (the Playbook): a
          // placement problem, the wrong arm, past the ceiling, away… Its situations wait, still new, until then.
          if (coachRef.current.brainOn && stage === "exercise" && placedForCoaching && !capture && ph === "ready" && breatherUntilRef.current === null && mayCoach(playbookRef.current.inCharge)) {
            const ex = ledgerRef.current.current;
            const fresh = brainRef.current.look(ex, {
              now: snapNow, quiet, midRep: false, askedAt: ex?.startedAt ?? null,
              activeAt: brainActiveAtRef.current, backAt: brainBackAtRef.current,
            });
            if (fresh && ex) void askBrainRef.current(fresh, ex.index, ex.slug);
          }
        }
      }
    }

    function tick() {
      const canvas = ghostCanvasRef.current;
      if (!canvas) { ghostAnimRef.current = requestAnimationFrame(tick); return; }
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      // Fixed 640×480 buffer — CSS scales it to 100%
      const W = 640; const H = 480;
      if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }

      const now = performance.now();
      lastT = now;
      ctx.clearRect(0, 0, W, H);

      // ── 1. Get live frame ─────────────────────────────────────────────────
      const frame = ghostFrameRef.current;
      // Steady presence, not any detection (the owner's run: one stray frame
      // in an empty room said "welcome back").
      {
        const present = presenceRef.current.update(Date.now(), seenInFrame(frame as any));
        lastSeenMsRef.current = presenceRef.current.lastPresentMs;
        // v0.82.0 (S4): a possible fall: the head drops fast, then low and still, or out of view at the bottom
        // (lib/safety/fallWatch.ts). Watched while placing and running. Leena pauses and asks (the fall check).
        if (!flowRef.current.over && (sessionPhaseRef.current === "running" || flowRef.current.phase === "placing") && !uiRef.current.isPaused) {
          if (!fallGoalRef.current) {
            const ev = fallWatchRef.current.update(Date.now(), (frame as any)?.personDetected ? (frame as any) : null);
            if (ev) {
              writeDebugLog("warning", "SAFETY", fallLine(ev));
              const g = new FallGoal(ev);
              fallGoalRef.current = g;
              fallClickRef.current = false;
              conductorRef.current.open(g);
              coachingBrain.setVoiceEnabled(false);
              const ex = ledgerRef.current.current;
              brainRef.current.adaptations.push({ at: new Date().toISOString(), exercise: sessionQueue.getActivePrescription()?.id ?? "",
                index: ex?.index ?? 0, situations: ["possible_fall"], action: "flag_for_physio",
                detail: { note: `${fallLine(ev)}; Leena paused and asked if they were all right` } });
              setFallRaise(0);
            }
          }
          // v0.82.1: the stop signal's assessment: crossed arms held are logged (STOP), and any crossing of 0.5 s or
          // more when it ends, so testers' runs show what it would have done. Leena does nothing with it yet.
          {
            const now = Date.now();
            const sw = stopWatchRef.current;
            const sev = sw.update((frame as any) ?? null, now);
            // v0.83.0: with the Coach Lab's stop signal on (never in a capture: crossing on purpose is what those record),
            // it pauses at once and the stop check asks. Not over the fall check, nor a second time while one is open.
            const live = coachRef.current.stopSignalOn && !capture && !fallGoalRef.current && !stopGoalRef.current && stopEndAtRef.current === null;
            if (sev && live) {
              writeDebugLog("warning", "STOP", `Arms crossed, held ${((now - sev.since) / 1000).toFixed(1)} s: paused, asking if they want to stop`);
              const sg = new StopGoal();
              stopGoalRef.current = sg;
              stopClickRef.current = null;
              conductorRef.current.open(sg);
              coachingBrain.setVoiceEnabled(false);
              const ex = ledgerRef.current.current;
              brainRef.current.adaptations.push({ at: new Date().toISOString(), exercise: sessionQueue.getActivePrescription()?.id ?? "",
                index: ex?.index ?? 0, situations: ["stop_signal"], action: "flag_for_physio",
                detail: { note: "the patient crossed their arms (the stop signal); Leena paused and asked if they wanted to stop" } });
              setStopConfirm(0);
            } else if (sev) writeDebugLog("info", "STOP", `Arms crossed, held ${((now - sev.since) / 1000).toFixed(1)} s: the stop signal would fire (log only)`);
            const held = sw.heldMs(now);
            if (held === 0 && stopHeldRef.current >= 500) writeDebugLog("info", "STOP", `Arms crossed for ${(stopHeldRef.current / 1000).toFixed(1)} s`);
            stopHeldRef.current = held;
          }
          // v0.83.0: the stop check, while it is in charge (the fall check goes first).
          const sg = stopGoalRef.current;
          if (sg && conductorRef.current.current === STOP) {
            const move = conductorRef.current.tick({
              t: Date.now(), voice: { busy: voice.busy() }, held: false, arm: { metric: null, sample: EMPTY_SAMPLE },
              stop: { frame: (frame as any) ?? null, click: stopClickRef.current },
            });
            for (const e of move?.events ?? []) if (e.kind === "stop_log") writeDebugLog("info", "STOP", e.text);
            const said = move?.say;
            if (said) voice.say({ source: said.source, text: said.text, key: said.key, interrupt: said.urgent, cutOwn: said.urgent });
            setStopConfirm((r) => (r === null || Math.abs(r - sg.view.confirm) < 0.05 ? r : sg.view.confirm));
          }
          if (sg && !conductorRef.current.has(STOP)) {
            const a = sg.answer;
            const last = brainRef.current.adaptations.slice().reverse().find((x) => x.situations.includes("stop_signal"));
            if (last && a) last.detail = { ...last.detail, note: `${last.detail?.note ?? ""}; they chose to ${a.choice === "end" ? "stop (saved to finish later)" : "carry on"} (${a.by === "arms" ? a.choice === "end" ? "arms kept crossed" : "arms down" : "the button"}) after ${Math.round((a.at - sg.view.since) / 1000)} s` };
            stopGoalRef.current = null;
            stopClickRef.current = null;
            setStopConfirm(null);
            stopWatchRef.current.reset();
            if (a?.choice === "end") stopEndAtRef.current = Date.now();
            else coachingBrain.setVoiceEnabled(uiRef.current.voiceOn);
          }
          // Ending: once "we'll stop here" has been said (or 8 s), saved to finish later.
          if (stopEndAtRef.current !== null) {
            const since = Date.now() - stopEndAtRef.current;
            if ((since > 800 && !voice.busy()) || since > 8000) {
              stopEndAtRef.current = null;
              writeDebugLog("warning", "SESSION", "Stop signal: saving and ending (paused)");
              endRef.current(true, { status: "paused", reason: "stop_signal" });
            }
          }
          const g = fallGoalRef.current;
          if (g && conductorRef.current.current === FALL) {
            const move = conductorRef.current.tick({
              t: Date.now(), voice: { busy: voice.busy() }, held: false, arm: { metric: null, sample: EMPTY_SAMPLE },
              fall: { frame: (frame as any) ?? null, click: fallClickRef.current },
            });
            for (const e of move?.events ?? []) if (e.kind === "fall_log") writeDebugLog("info", "SAFETY", e.text);
            const said = move?.say;
            if (said) voice.say({ source: said.source, text: said.text, key: said.key, interrupt: said.urgent, cutOwn: said.urgent });
            setFallRaise((r) => (r === null || Math.abs(r - g.view.raise) < 0.05 ? r : g.view.raise));
          }
          if (g && !conductorRef.current.has(FALL)) {
            const a = g.answer;
            const last = brainRef.current.adaptations.slice().reverse().find((x) => x.situations.includes("possible_fall"));
            if (last && a) last.detail = { ...last.detail, note: `${last.detail?.note ?? ""}; they answered okay (${a.by === "hand" ? "a raised hand" : "the button"}) after ${Math.round((a.at - g.view.since) / 1000)} s` };
            fallGoalRef.current = null;
            fallWatchRef.current.reset();
            fallClickRef.current = false;
            setFallRaise(null);
            coachingBrain.setVoiceEnabled(uiRef.current.voiceOn);
          }
        }
        // v0.55.0 (the owner: "she needs to be situationally aware"): staying calibrated. SetupWatch compares the body
        // with the one remembered at the last calibration (away and back, closer or further, turned, sitting or
        // standing) and says whether to take the resting position again or re-check (lib/session/setupWatch.ts).
        // It replaces v0.31.0's "away 8 s: scan everything again".
        if (sessionPhaseRef.current === "running" && !flowRef.current.over) {
          const pW = sessionQueue.getActivePrescription();
          // v0.162.1 (run A-38ECBED2): a side bend leaning the other way reads under its start line, "ready", but the
          // head is over to one side, and that read as turned away from the camera. At rest means upright too.
          const lean = isSideBend(pW?.id) ? inferenceLoop.getFeatures()?.sideBendLeftDeg ?? null : null;
          const atRest = ghostPhaseInfRef.current === "ready" && !reachRef.current && !scanQRef.current && !scanHeld() && !restScreenRef.current
            && inferenceLoop.isCalibrated() && (lean === null || Math.abs(lean) <= UPRIGHT_DEG);
          // v0.102.0: calm (between reps, no check) also feeds the last steady body, for the set-up memory.
          const calm = ghostPhaseInfRef.current === "ready" && !reachRef.current && !restScreenRef.current;
          const change = setupWatchRef.current.update({
            t: Date.now(), present, placed: framingIntelligence.prerequisiteResultRef.current.allMet, atRest, calm,
            body: readBody(frame as any, inferenceLoop.getFeatures()?.posture ?? null, calm),
            front: !!pW && positionSetupFor(pW).view !== "side", // v0.114.0: "either" side on is guarded by `isAway`
          });
          if (change && pW) applyChange(change, pW);
        }
        // The resting position has just been taken (each exercise's, or again): learned, and the body remembered.
        {
          const cal = inferenceLoop.isCalibrated();
          if (cal && !wasCalibratedRef.current && sessionPhaseRef.current === "running") onCalibrated();
          wasCalibratedRef.current = cal;
        }
        // v0.80.0: the station's spoken scan is the conductor's (lib/conductor/goals/scan.ts): this frame's body points
        // and (every 300 ms) the lighting go in; its lines, the animation and the results come out.
        if (scanGoalRef.current && conductorRef.current.current === SCAN) {
          const t = performance.now();
          const pS = sessionQueue.getActivePrescription();
          scanLandmarksRef.current = (frame as any)?.landmarks ?? null;
          const light = t - scanLightAtRef.current > 300 ? (scanLightAtRef.current = t, sampleLighting(videoElementRef.current)) : null;
          const move = conductorRef.current.tick({
            t: Date.now(), voice: { busy: voice.busy() }, held: false,
            arm: { metric: pS ? getEffectiveActiveMetricValue(inferenceLoop.getFeatures() as any, pS) : null, sample: EMPTY_SAMPLE },
            placed: framingIntelligence.prerequisiteResultRef.current.allMet,
            scan: { frame: (frame as any) ?? null, lighting: light, lookBusy: visionRef.current.inFlight },
          });
          for (const ev of move?.events ?? []) {
            if (ev.kind === "scan_start") {
              writeDebugLog("info", "SESSION", `Body scan: ${ev.why}`);
              if (ev.why.startsWith("again, kept still")) writeDebugLog("info", "SCAN", "moved during the scan: scanning again");
              const k = pS ? scanKeyOf(pS.id ?? "", pS.station) : null;
              if (k) scanPlanRef.current.markScanned(k);
              if (coachRef.current.bodyScanOn) showScan(ev.ms);
            } else if (ev.kind === "scan_end") {
              const sum = ev.summary;
              scanResultsRef.current = [...scanResultsRef.current, { ...sum, at: new Date().toISOString() }].slice(-20);
              writeDebugLog(sum.rating === "good" ? "success" : sum.rating === "fair" ? "info" : "warning", "SCAN",
                `${scanLine(sum)}${ev.next === "retry" ? " (scanning again once fixed)" : ""}`);
            }
          }
          const said = move?.say;
          if (said) voice.say({ source: said.source, text: said.text, maxWaitMs: said.maxWaitMs, interrupt: said.urgent,
            cutOwn: said.urgent, stillWanted: conductorRef.current.stillValid(said) });
        }
        // The goal reached: the reps open, and the exercise's intro (held for it) is given now (v0.63.3).
        if (scanGoalRef.current && !conductorRef.current.has(SCAN)) {
          const sc = scanGoalRef.current;
          if (sc instanceof SetupCheckGoal) noteSetupCheck(sc);
          scanGoalRef.current = null;
          ghostReadyStartRef.current = performance.now();
          narratorRef.current.reset();
          if (deferredIntroRef.current && !reachRef.current && !reachDue()) {
            deferredIntroRef.current = false;
            writeDebugLog("info", "COACHING", "Scan done: exercise intro");
            coachingCallbacksRef.current.onExerciseStarted(Date.now());
          }
        }
        // The quick check's silent scans: quality frame by frame while it plays, and the lighting every 300 ms.
        const sq = scanQRef.current;
        if (sq) {
          const t = performance.now(), st = scanTimeRef.current;
          if (st && t <= st.at + st.ms) {
            sq.q.addFrame(frame as any);
            if (t - sq.lastLight > 300) { sq.lastLight = t; sq.q.addLighting(sampleLighting(videoElementRef.current)); }
          } else {
            scanQRef.current = null;
            const sum = sq.q.summary();
            scanResultsRef.current = [...scanResultsRef.current, { ...sum, at: new Date().toISOString() }].slice(-20);
            writeDebugLog(sum.rating === "good" ? "success" : sum.rating === "fair" ? "info" : "warning", "SCAN", scanLine(sum));
          }
        }
        // v0.93.1 (run A-635414C9): the stand question can't tell sitting from standing (the legs out of the picture):
        // one still picture to Leena's look settles it. No look possible: the question carries on as before.
        if (framingIntelligence.postureLookWanted() && !flowRef.current.over) {
          if (!visionOn()) framingIntelligence.postureHint(null);
          else {
            const pl = visionRef.current.posture(Date.now());
            if (pl.trig) void lookForRef.current(pl.trig, (frame as any)?.landmarks);
            else if (pl.state === "never") framingIntelligence.postureHint(null);
          }
        }
        // v0.56.0: Leena's look, when a station is first placed, or placing has been stuck a while with the patient in view.
        if (visionOn() && !flowRef.current.over && (flowRef.current.phase === "placing" || sessionPhaseRef.current === "running")) {
          const pV = sessionQueue.getActivePrescription();
          const key = pV ? scanKeyOf(pV.id ?? "", pV.station) ?? pV.station ?? pV.id ?? "" : "";
          const pre = framingIntelligence.prerequisiteResultRef.current;
          const vw = visionRef.current;
          let trig: LookTrigger | null = null;
          if (key && pre.allMet && visionPlacedRef.current !== key && !vw.inFlight) { // v0.93.1: not lost behind a look in flight
            visionPlacedRef.current = key; trig = vw.placed(Date.now(), key); }
          else if (key) {
            // Not while the stand question waits for an answer: that waits on the patient, not the set-up.
            // v0.94.0: her first look ("looking") and "step back" (stand_close) do count: run A-635414C9 sat 55 s in
            // "looking" with "you're a little close" said over and over.
            const id = pre.failures[0]?.id ?? "";
            // v0.96.0: deciding sitting or standing waits on the patient too.
            const asking = id === "stand_choice" || id === "stand_wait" || id === "setup_deciding";
            // v0.94.0: placing stuck (the same problem 20 s, or unplaced 35 s): a stuck look, a cause and a new line,
            // once per station (it replaces v0.56.0's "cant_place" look at 30 s).
            if (!vw.inFlight) {
              const st = stuckRef.current.placing(Date.now(), key, present && !asking, pre.allMet, id || null, pre.failures[0]?.patientMessage ?? null);
              if (st) { writeDebugLog("warning", "STUCK", `Noticed: ${st.detail}: Leena looks`); trig = vw.stuck(Date.now(), st.key, st.detail); }
            }
          }
          if (trig) void lookForRef.current(trig, (frame as any)?.landmarks);
        }
        // Reps stop while the patient is away or being repositioned (placement
        // lost: moved too close, out of the picture); the positioning coach
        // guides them back, then reps carry on.
        // v0.45.1 (run A-F5D18BAB): hands out of the top of the picture during a rep (or the quick check's lift)
        // drop the placement; she asks for room above the head and the reps wait until placed again.
        {
          const slugH = ghostSlugRef.current ?? "";
          const armEx = reachOf(slugH) !== null;
          const ph = ghostPhaseInfRef.current;
          const rs = reachRef.current?.stage;
          const lifting = ph === "lifting" || ph === "top" || ph === "holding" || rs === "up" || rs === "hold";
          const sideH = ghostPrescriptionRef.current?.side;
          const sidesH: Array<"left" | "right"> = sideH === "left" ? ["left"] : sideH === "right" && !reachRef.current ? ["right"] : ["left", "right"];
          const active = armEx && sessionPhaseRef.current === "running" && present && framingIntelligence.prerequisiteResultRef.current.allMet && lifting;
          if (handsCutRef.current.update(Date.now(), frame as any, sidesH, active)) {
            writeDebugLog("warning", "POSITION", `Hands out of the top of the picture (${ph}${rs ? `, check ${rs}` : ""}): placing again`);
            framingIntelligence.noteHandsCut(false);
          }
        }
        // Present or not, placed or not: the flow knows, and says why reps stand still (lib/conductor/flow.ts freeze).
        flowRef.current.seen(present);
        // v0.88.0: a breather after a struggle (lib/coaching/struggle.ts) rests the reps, then Leena invites another try.
        const bUntil = breatherUntilRef.current;
        if (bUntil !== null && (Date.now() >= bUntil || sessionPhaseRef.current !== "running")) {
          breatherUntilRef.current = null;
          if (sessionPhaseRef.current === "running") {
            const text = AGAIN_LINES[(breathersRef.current - 1) % AGAIN_LINES.length];
            sayInSet({ kind: "again", text, tag: "after_breather", maxWaitMs: 6000 }, { source: "coach", text, maxWaitMs: 6000 });
            writeDebugLog("info", "STRUGGLE", "Breather over: trying again");
          }
        }
        // v0.106.2 (run A-84145236 round 5: reps 5 and 6 were counted on the re-check's own lifts): a calibration running
        // or due freezes the reps at any rep count. The rep hold (setRepHold) only holds before the first rep.
        const calibrating = sessionPhaseRef.current === "running" && (reachRef.current !== null || reachDue()) && ghostRepCountRef.current > 0;
        const fz0 = fallGoalRef.current || stopGoalRef.current || stopEndAtRef.current !== null ? "safety" : flowRef.current.freeze() ?? (sessionPhaseRef.current === "running" && (scanHeld() || stationScanDue() || calibrating) ? "scan" : breatherUntilRef.current !== null ? "breather" : null);
        // v0.104.2 (run A-84145236): placed again after a reposition, her placement lines stop, she says it's fine to carry
        // on, and the reps open once that has been said (lib/session/resumeGate.ts).
        // docs/OPENING.md step 4: placement lost once the reps are open: the re-entry goal, one frame.
        framingIntelligence.setReentryOwner(true);
        {
          const runningNow = sessionPhaseRef.current === "running" && !flowRef.current.over && !restScreenRef.current;
          const safetyNow = fz0 === "safety";
          const preR = framingIntelligence.prerequisiteResultRef.current;
          if (runningNow && !safetyNow && !openingHolds() && !reentryRef.current && !preR.allMet && ghostPhaseInfRef.current !== "complete") {
            const hc = flowRef.current.placement.handsCut;
            const why = hc ? "hands_cut" : voice.has("system", "resumed") ? "resume" : "lost";
            reentryRef.current = new ReentryGoal(Date.now(), why, hc ? { id: "tilt_up", message: HANDS_CUT_LINE, retry: "Move back a little, or tilt the camera up." } : undefined);
          }
          const rg = reentryRef.current;
          if (rg && !runningNow) reentryRef.current = null;
          else if (rg && !rg.done() && !safetyNow) {
            const f0 = preR.allMet ? null : preR.failures[0];
            const pz = inferenceLoop.getFeatures()?.posture;
            const st: SessionState = {
              t: Date.now(), voice: { busy: voice.busy() }, arm: { metric: null, sample: { off: null, straight: true, elev3d: null } }, held: false,
              reentry: {
                placed: preR.allMet && present,
                issue: f0 && f0.patientMessage ? { id: f0.id, message: f0.patientMessage, retry: f0.retryMessage ?? null } : null,
                seen: present, posture: pz === "seated" || pz === "standing" ? pz : null,
              },
            };
            const reentryNow = st;
            const move = rg.step(st);
            for (const e of move.events ?? []) {
              if (e.kind === "setup_log") writeDebugLog("info", "REENTRY", e.text);
              else if (e.kind === "reentry_placed") voice.stopOwn(["position"], "placed again");
            }
            const said = move.say;
            // While the walk-away steps run (pause, countdown), they speak; the goal still holds the reps.
            if (said && !playbookRef.current.isActive("walked_away")) {
              voice.say({ source: said.source, text: said.text, key: said.key, interrupt: said.urgent,
                stillWanted: () => {
                  const p2 = framingIntelligence.prerequisiteResultRef.current;
                  return !said.validWhile || said.validWhile({ ...reentryNow, reentry: { ...reentryNow.reentry!, placed: p2.allMet } });
                } });
            }
            if (rg.done()) reentryRef.current = null;
          }
        }
        // v0.131.0: placed again is the re-entry goal's (the old resume gate, lib/session/resumeGate.ts, ran only with it off).
        const fz = fz0 ?? (reentryHolds() ? "reposition" : null);
        const why = fz === "safety" ? (fallGoalRef.current ? "possible fall: asking if they're all right" : "arms crossed: asking if they want to stop") : fz === "away" ? "patient out of view" : fz === "reposition" ? (fz0 ? "repositioning" : "placed again, telling them") : fz === "scan" ? "scanning" : fz === "breather" ? "a breather after a struggle" : null;
        inferenceLoop.setFrozen(fz);
        frozenNowRef.current = fz;
        if (why !== frozenLoggedRef.current) {
          writeDebugLog("info", "SESSION", why ? `Reps paused: ${why}` : "Reps carry on");
          frozenLoggedRef.current = why;
        }
      }
      // v0.53.2 (run A-27B2B914): a knee exercise done standing doesn't count; Leena asks them to sit back down, then
      // every 10 s while they stand (the reps wait meanwhile, lib/interpreter/seatedGuard.ts).
      {
        const standing = sessionPhaseRef.current === "running" && !flowRef.current.over && presenceRef.current.present &&
          inferenceLoop.standingInSeated();
        const st = standSeatedRef.current;
        if (standing && st.since === null) {
          st.since = Date.now();
          writeDebugLog("warning", "SESSION", "Standing in a seated exercise: reps wait until seated");
        } else if (!standing && st.since !== null) {
          writeDebugLog("info", "SESSION", `Seated again after ${Math.round((Date.now() - st.since) / 1000)} s`);
          st.since = null; st.saidAt = 0;
        }
        if (standing && Date.now() - st.saidAt >= 10000) {
          st.saidAt = Date.now();
          sayInSet({ kind: "correction", text: SIT_BACK_LINE, tag: "sit_back", whileHeld: true }, { source: "correction", text: SIT_BACK_LINE, interrupt: true });
        }
      }
      if (!frame || !frame.personDetected) {
        stageAndPlaybook(Date.now(), false); // walking away, the voice stage: also with nobody in view (v0.53.2)
        if (sessionPhaseRef.current === "running" && Date.now() - lastTraceMsRef.current >= 1000) {
          lastTraceMsRef.current = Date.now();
          writeDebugLog("info", "TRACE", `nobody in view | voice=${voice.stage} ${flowRef.current.trace()} sit=${playbookRef.current.inCharge ?? "-"} video=${videoElementRef.current?.readyState ?? "?"}`);
        }
        ghostAnimRef.current = requestAnimationFrame(tick);
        return;
      }

      // ── 2. Sample landmark confidence every frame ─────────────────────────
      const prescriptionForConf = ghostPrescriptionRef.current;
      if (prescriptionForConf) {
        framingIntelligence.sampleLandmarkConfidence(frame, prescriptionForConf);
        const confNow = framingIntelligence.getLandmarkConfidencePct();
        if (confNow !== null) liveConfidenceSnapshotRef.current = confNow;
      }

      // ── 3. Framing debug snapshot (every 2s) ──────────────────────────────
      const snapNow = Date.now();
      if (snapNow - lastFramingSnapMsRef.current >= 2000) {
        lastFramingSnapMsRef.current = snapNow;
        const fp     = framingIntelligence.framingPanelState;
        const prereq = framingIntelligence.prerequisiteResultRef.current;
        const conf   = liveConfidenceSnapshotRef.current;
        const phase  = ghostPhaseInfRef.current;
        const prescription = ghostPrescriptionRef.current;
        const liveObs = inferenceLoop.liveObservation;
        const lmLines: string[] = [];
        const lmData = (frame as any)?.landmarks ?? {};
        const allLm = ["nose","left_shoulder","right_shoulder","left_elbow","right_elbow",
                       "left_wrist","right_wrist","left_hip","right_hip",
                       "left_knee","right_knee","left_ankle","right_ankle"];
        for (const name of allLm) {
          const pt = lmData[name];
          if (!pt) { lmLines.push(`  ${name}: NOT DETECTED`); continue; }
          const score = typeof pt.score === "number" ? pt.score : 1;
          lmLines.push(`  ${score >= 0.15 ? "✓" : "✗"} ${name}: ${(score * 100).toFixed(0)}%`);
        }
        const prereqLines = prereq.allMet
          ? ["  ✓ All prerequisites met"]
          : prereq.failures.map((f: any) => `  ✗ [${f.id}] "${f.patientMessage}"\n     clinical: ${f.clinicalNote}`);
        const coverageEstimate = (() => {
          const lm = lmData;
          const v = (n: string) => { const p = lm[n]; return p && typeof p.score === "number" ? p.score > 0.2 : !!p; };
          const hasHead = v("nose"); const hasSh = v("left_shoulder") && v("right_shoulder");
          const hasHips = v("left_hip") && v("right_hip");
          const hasKnee = v("left_knee") || v("right_knee");
          const hasAnk  = v("left_ankle") || v("right_ankle");
          if (hasHead && hasSh && hasHips && hasKnee && hasAnk) return "full_body";
          if (hasHead && hasSh && hasHips && hasKnee) return "torso_and_hips (no ankles)";
          if (hasHead && hasSh && hasHips) return "torso_and_hips (no knees)";
          if (hasHead && hasSh) return "upper_body";
          return hasHead ? "head_only" : "none";
        })();
        const detail = [
          `── EXERCISE ─────────────────────────────`,
          `  id:       ${prescription?.id ?? "none"}`,
          `  phase:    ${phase}`,
          `  required_coverage: ${(prescription as any)?.framing?.requiredCoverage ?? "?"}`,
          `  required_posture:  ${prescription?.framing?.requiredStartPosture ?? "?"}`,
          `  bilateral: ${prescription?.framing?.bilateralSymmetryRequired ?? false}`,
          ``,
          `── CAMERA SEES ──────────────────────────`,
          `  coverage_estimate: ${coverageEstimate}`,
          `  confidence_pct:    ${conf !== null ? conf + "%" : "not sampled yet"}`,
          `  person_detected:   ${frame?.personDetected ?? false}`,
          `  posture:           ${liveObs.movementLines[0] ?? "unknown"}`,
          ``,
          `── LANDMARK CONFIDENCE ──────────────────`,
          ...lmLines,
          ``,
          `── PREREQUISITES ────────────────────────`,
          ...prereqLines,
          ``,
          `── FRAMING PANEL ────────────────────────`,
          `  severity:  ${fp.severity}`,
          `  tone:      ${fp.tone}`,
          `  message:   "${fp.message}"`,
          `  evaluating: ${fp.evaluating}`,
        ].join("\n");
        const headline = !frame?.personDetected
          ? "❌ No person detected"
          : !prereq.allMet
          ? `🔴 PREREQ BLOCKED [${prereq.failures[0]?.id ?? "?"}] — ${prereq.failures[0]?.patientMessage ?? ""}`
          : fp.severity === "ok"
          ? `✅ Framing OK — conf=${conf ?? "?"}% phase=${phase}`
          : `⚠ Framing ${fp.severity} — "${fp.message}" conf=${conf ?? "?"}%`;
        writeDebugLog("FRAMING_SNAP", "FRAMING", headline, detail);
      }

      // ── 3b. Measurement trace (every 1 s while running) ─────────────────
      // What the rep logic sees, so a saved test run shows why a rep did or
      // didn't count: phase, the measured angle, the thresholds in force,
      // which way the patient faces, the learned arm length, the lock.
      if (sessionPhaseRef.current === "running" && snapNow - lastTraceMsRef.current >= 1000) {
        lastTraceMsRef.current = snapNow;
        const p = ghostPrescriptionRef.current;
        const side = (p?.side === "left" ? "left" : "right") as "left" | "right";
        const m = ghostActiveMetricRef.current;
        const L = inferenceLoop.getArmLength(side);
        const w3 = inferenceLoop.getWorld3D()[side];
        const fmt = (v: number | null | undefined) => (v === null || v === undefined ? "?" : v.toFixed(1));
        writeDebugLog("info", "TRACE",
          `${ghostPhaseInfRef.current} | metric=${m === null ? "null" : m.toFixed(1)} | start=${p?.startThreshold?.toFixed(1) ?? "?"} ` +
          `target=${p?.targetThreshold?.toFixed(1) ?? "?"} finish=${p?.finishThreshold?.toFixed(1) ?? "?"} | ` +
          `view=${inferenceLoop.getFacingView() ?? "?"} arm=${L === null ? "?" : L.toFixed(3)} | ` +
          `placed=${framingIntelligence.prerequisiteResultRef.current.allMet} reps=${ghostRepCountRef.current} | ` +
          `baseline=${inferenceLoop.calibrationBaselineRef.current.toFixed(1)} | ` +
          // Form (2D, facing the camera) and the 3D experiment, for comparison.
          `plane2d=${fmt(inferenceLoop.getFeatures()?.[side === "left" ? "leftArmPlaneDeg" : "rightArmPlaneDeg"])} ` +
          `bent=${inferenceLoop.getFeatures()?.[side === "left" ? "leftElbowBent" : "rightElbowBent"] ?? "?"} | ` +
          `3d: elev=${fmt(w3?.elevDeg)} plane=${fmt(w3?.planeDeg)} elbow=${fmt(w3?.elbowDeg)} knee3d=${fmt(inferenceLoop.getKnee3D().right)}/${fmt(inferenceLoop.getKnee3D().left)} | ` +
          `opp=${fmt(inferenceLoop.getFeatures()?.[movementOf(ghostSlugRef.current) === "knee_extension" ? (side === "left" ? "kneeAngleRight" : "kneeAngleLeft") : side === "left" ? "rightArmElevationDeg" : "leftArmElevationDeg"])} ` +
          `wrongArm=${repCoachRef.current.wrongArmNow} reach=${reachRef.current?.stage ?? "-"} voice=${voice.stage}${voice.speaking() ? "*" : ""} path=${pathSidewaysNow() ? "side" : abdFrontNow() ? "front" : "ok"} ` +
          `${flowRef.current.trace()} sit=${playbookRef.current.inCharge ?? "-"} guide=${postureLatchRef.current?.get() ?? "?"} legs=${inferenceLoop.getFeatures()?.posture ?? "?"} shY=${inferenceLoop.getFeatures()?.shoulderCenterY?.toFixed(3) ?? "?"}`);
      }

      // ── 3b2. Capture video (v0.43.0): film the calibration and the attempts, end at the limits ──
      if (capture?.video && sessionPhaseRef.current === "running" && !captureVideoDoneRef.current && !captureEndingRef.current) {
        const cv = capture.video;
        if (!captureVideoRef.current && videoElementRef.current?.videoWidth) {
          if (!videoSupported()) { captureVideoDoneRef.current = true; writeDebugLog("warning", "VIDEO", "This browser can't record video; body points only"); }
          else {
            try {
              captureVideoRef.current = new CaptureVideo(videoElementRef.current, cv.quality);
              writeDebugLog("info", "VIDEO", `Ready: ${captureVideoRef.current.width}x${captureVideoRef.current.height} ${captureVideoRef.current.type || "default type"}, up to ${cv.maxSeconds} s`);
            } catch (e) { captureVideoDoneRef.current = true; writeDebugLog("warning", "VIDEO", `Video could not start: ${e instanceof Error ? e.message : String(e)}`); }
          }
        }
        const v = captureVideoRef.current;
        if (v) {
          const ph = ghostPhaseInfRef.current;
          const rs = reachRef.current?.stage;
          const active = ph === "lifting" || ph === "top" || ph === "holding" || ph === "lowering" || rs === "up" || rs === "hold" || rs === "down";
          v.tick(snapNow, active);
          const used = v.recordedMs(snapNow);
          if (snapNow - videoUiAtRef.current > 500) {
            videoUiAtRef.current = snapNow;
            setVideoUi({ filming: v.gate.recording, usedS: used / 1000, maxS: cv.maxSeconds });
          }
          const why = endReason({ recordedMs: used, maxSeconds: cv.maxSeconds, awayMs: snapNow - lastSeenMsRef.current,
            awaySeconds: cv.awaySeconds, started: sessionQueue.sessionStarted });
          if (why) {
            captureEndingRef.current = true;
            writeDebugLog("info", "CAPTURE", `Ended: ${why === "video_full" ? "the video time was used up" : "nobody seen"}`);
            voice.say({ source: "system", text: END_WORDS[why] });
            finishCaptureVideo(why);
            void endSession(true, { status: "completed" });
          }
        }
      }

      // ── 3b3. Therapy video (v0.69.0, step 4): one file per exercise, filmed while exercising ──
      if (sessionVideo && !capture && !therapyOffRef.current) {
        const idx = fullIndexOf(sessionQueue.getActiveQueueIndex());
        const cur = therapyVideoRef.current;
        if (cur && cur.index !== idx) therapyFinishRef.current("next exercise");
        const ph = ghostPhaseInfRef.current;
        // v0.72.0: the whole exercise, placing and calibration included (the first exercise's placing is phase "placing").
        const fp = flowRef.current.phase;
        const stopped = (fp !== "running" && fp !== "placing") || restScreenRef.current || ph === "complete" || flowRef.current.over;
        const want = therapyFilming({ now: snapNow, present: flowRef.current.present, lastSeenAt: lastSeenMsRef.current, stopped });
        if (!therapyVideoRef.current && want && !therapyDoneRef.current.has(idx) && videoElementRef.current?.videoWidth) {
          if (!videoSupported()) { therapyOffRef.current = true; writeDebugLog("warning", "VIDEO", "This browser can't record video; body points only"); }
          else {
            try {
              const p = sessionQueue.getActivePrescription();
              therapyVideoRef.current = { v: new CaptureVideo(videoElementRef.current, sessionVideo.quality), index: idx, slug: p?.id ?? null, title: p?.name ?? null };
              writeDebugLog("info", "VIDEO", `Filming ${p?.name ?? idx}: ${therapyVideoRef.current.v.width}x${therapyVideoRef.current.v.height} ${therapyVideoRef.current.v.type || "default type"}`);
            } catch (e) { therapyOffRef.current = true; writeDebugLog("warning", "VIDEO", `Video could not start: ${e instanceof Error ? e.message : String(e)}`); }
          }
        }
        const tv = therapyVideoRef.current;
        if (tv) {
          tv.v.tick(snapNow, want);
          if (tv.v.recordedMs(snapNow) >= MAX_THERAPY_SECONDS * 1000) therapyFinishRef.current("longest video reached");
          const on = !!therapyVideoRef.current && tv.v.gate.recording;
          if (on !== filmingNowRef.current) { filmingNowRef.current = on; setFilmingNow(on); }
        }
      }

      // ── 3c. Coaching through the rep (lib/coaching/repCoach.ts) ─────────
      // Only once the patient is placed: while they are being positioned the
      // positioning coach talks, nothing else (the owner's run).
      // (Before the first rep only, like the positioning screen: a brief
      // slip mid-exercise must not silence the coaching.)
      // The rep counter stays held from the start of the exercise until its
      // range check is done, so a patient can't start reps before it.
      inferenceLoop.setRepHold(reachRef.current !== null || reachDue() || restScreenRef.current || openingHolds());
      {
        // v0.25.3 (the owner: "0" and "0 / 6" showed during the scan and quick check): the score ring and rep count
        // appear once the exercise itself has started.
        const pre = reachRef.current !== null || reachDue();
        if (pre !== preExerciseRef.current) { preExerciseRef.current = pre; setPreExercise(pre); }
      }
      // Nobody to coach: the session is over, the exercise is done, or the
      // patient isn't in front of the camera (the owner's run: "that's your
      // left arm" over the session summary and while out of view).
      // Placement is needed throughout, not just before the first rep: while
      // the patient is being repositioned only the positioning coach talks.
      const coachable = !flowRef.current.over && ghostPhaseInfRef.current !== "complete" &&
        awayKindRef.current === "present" && presenceRef.current.present;
      // v0.63.3: a knee exercise starts from rest; if the leg is still up a few seconds after the reps opened, say so
      // (then every 12 s while it lasts).
      {
        const w = inferenceLoop.restWaitingMs();
        if (coachable && sessionPhaseRef.current === "running" && w !== null && w > REST_FIRST_SAY_MS
          && Date.now() - restSaidAtRef.current > 12000) {
          restSaidAtRef.current = Date.now();
          const restLine = restFirstLine(ghostPrescriptionRef.current?.target.metric ?? "");
          writeDebugLog("info", "COACHING", `Not seen at rest yet: asked to rest first ("${restLine}")`);
          sayInSet({ kind: "again", text: restLine, tag: "rest_first", phases: ["ready", "lifting", "top", "holding", "lowering"] }, { source: "coach", text: restLine });
        }
      }
      const placedForCoaching = coachable && !pendingIntroRef.current &&
        framingIntelligence.prerequisiteResultRef.current.allMet;
      stageAndPlaybook(snapNow, placedForCoaching);
      {
        // The highest angle of the rep under way, for the record of a missed rep.
        const ph = ghostPhaseInfRef.current, m = ghostActiveMetricRef.current;
        if (ph === "ready" || ph === "complete") repPeakRef.current = null;
        else if (m !== null) repPeakRef.current = Math.max(repPeakRef.current ?? m, m);
        // v0.48.0 (the Session Brief, S2; the owner's decision 2): a precaution's ceiling. Past it in a rep, Leena
        // says that's high enough (once a rep); the rep still counts, and it is flagged for the physio.
        const pc = ghostPrescriptionRef.current, ceil = pc?.brief?.ceiling ?? null;
        const cr = ceilingRepRef.current;
        if (ph === "ready" || ph === "complete" || ceil === null) { if (!cr.over) cr.peak = null; }
        else if (placedForCoaching && overCeiling(inferenceLoop.getFeatures(), pc!.id, ceil)) {
          const v = ceilingReading(inferenceLoop.getFeatures(), pc!.id);
          cr.peak = Math.max(cr.peak ?? 0, v ?? 0);
          if (!cr.over) {
            cr.over = true;
            const line = HIGH_ENOUGH_LINES[ceilingSaidRef.current++ % HIGH_ENOUGH_LINES.length];
            sayInSet({ kind: "correction", text: line, tag: "ceiling" }, { source: "correction", text: line, interrupt: true });
            writeDebugLog("warning", "PRECAUTION", `Past the ceiling ${ceil}° (${v?.toFixed(0)}°): "${line}"`);
          }
        }
      }
      if (!placedForCoaching) {
        narratorRef.current.update(null, false);
        ghostReadyStartRef.current = performance.now(); // the demonstration starts when placed
      }
      // ── 3b. The range check (lib/session/reachCheck.ts) ────────────────
      // Before each arm's first forward raise: lift it as high as is
      // comfortable and hold, once. The rep counter is held meanwhile, and
      // the guide's demonstration and the rep coach wait.
      {
        // v0.104.1 (run A-22AEC991: the patient came right up to the camera, the hand out of the picture, and the check
        // kept asking for a lift it couldn't see): the check waits while they are out of place, its clocks stopped
        // (`ReachCheck.pause`), and Leena says what to fix (the placement's own line: arm_lost, too close…).
        const rcP = reachRef.current;
        const here = sessionPhaseRef.current === "running" && placedForCoaching;
        if (!rcP || rcP.stage === "done") reachAwayRef.current = null;
        else if (!here) {
          if (reachAwayRef.current === null) {
            reachAwayRef.current = snapNow;
            const why = framingIntelligence.prerequisiteResultRef.current.failures?.[0];
            writeDebugLog("warning", "CALIBRATION", `Waiting: out of place (${why?.id ?? sessionPhaseRef.current})`, why?.clinicalNote);
            // v0.117.0 (run A-22AEC991): said at once, over the check's own line (it no longer applies): "Turn to face the
            // screen" waited behind "First, rest both arms…" and was dropped twice, the patient told nothing for 8 s.
            if (sessionPhaseRef.current === "running" && why?.patientMessage) voice.say({ source: "position", text: why.patientMessage, key: why.id, interrupt: true });
          }
        } else if (reachAwayRef.current !== null) {
          const ms = snapNow - reachAwayRef.current;
          reachAwayRef.current = null;
          rcP.pause(ms);
          writeDebugLog("info", "CALIBRATION", `Back in place after ${(ms / 1000).toFixed(1)} s: the check carries on`);
        }
      }
      if (sessionPhaseRef.current === "running" && placedForCoaching) {
        const pR = ghostPrescriptionRef.current;
        // v0.17.0: every shoulder raise (forward or out to the side, one arm
        // or both) gets its range check; the hand circle and the 3D bias are
        // still only for one-arm forward raises.
        const keyR = pR ? reachKey(ghostSlugRef.current ?? "", pR.side) : null;
        // v0.55.0 (station set-up): the arm checks one arm at a time (reachChecksFor); the second, and a re-check, briefly.
        const nChecks = reachChecksRef.current.length;
        const again = scanPlanRef.current.again;
        if (!reachRef.current && pR && keyR && nChecks &&
            coachRef.current.reachCheckOn && !coachRef.current.setupCheckOn && (!runIndexesRef.current || again) && scanPlanRef.current.needsReach(nChecks) &&
            (ghostRepCountRef.current === 0 || again) && ghostPhaseInfRef.current === "ready" && inferenceLoop.isCalibrated()) {
          const index = scanPlanRef.current.nextReach(nChecks)!;
          // v0.121.0: the movement of the exercise it runs in (a re-check in Left Arm Out is out to the side).
          const plan = planFor(reachChecksRef.current[index], ghostSlugRef.current ?? pR.id);
          reachScanRef.current = false;
          currentReachRef.current = { plan, index, again };
          // v0.102.0 (docs/LEENA.md M1): the first check is the brief one too when this arm was learned last session and
          // the body matches then (same distance, facing, posture and build). Never skipped: only the explanation is.
          const memBrief = index === 0 && !again && lastSetup && !capture
            ? briefFromMemory(lastSetup, plan.side, plan.kind, pR.station, setupWatchRef.current.latest()) : null;
          if (memBrief) writeDebugLog("info", "MEMORY", memBrief.ok ? `Brief first check: ${memBrief.why}` : `Full first check: ${memBrief.why}`);
          reachRef.current = new ReachCheck({ side: plan.side, kind: plan.kind, start: pR.startThreshold ?? 50, target: pR.targetThreshold ?? 110,
            nowMs: snapNow, brief: index > 0 || again || !!memBrief?.ok, pathLimit: pathLimit(formOf(pR).maxPlaneDeg) });
          calibKeyRef.current = `${index}:${again ? "again" : "first"}:${snapNow}`;
          calibLookedRef.current = false;
          restRestartsSeenRef.current = 0;
          calibGoalRef.current = new CalibrateGoal(reachRef.current);
          conductorRef.current.open(calibGoalRef.current);
          scanPlanRef.current.markReached(index);
          inferenceLoop.setRepHold(true);
          writeDebugLog("info", "REACH", `Range check ${index + 1} of ${nChecks}${again ? " (re-check)" : ""}: ${plan.side === "both" ? "both arms" : `${plan.side} arm`}, ${plan.kind === "side" ? "out to the side" : "forward"}`);
        }
        const planR = currentReachRef.current?.plan ?? null;
        const kindR: "forward" | "side" = planR?.kind ?? reachOf(ghostSlugRef.current) ?? "forward";
        const sideR: "right" | "left" | "both" = planR?.side ?? (pR?.side === "left" ? "left" : pR?.side === "right" ? "right" : "both");
        const sdR = sideR === "both" ? null : sideR;
        const rc = reachRef.current;
        // v0.82.0: the quick check waits while the fall check (higher) has the conductor.
        if (rc && pR && conductorRef.current.current !== FALL && conductorRef.current.current !== STOP) {
          const feats = inferenceLoop.getFeatures();
          // v0.104.0 (docs/LEENA.md M3): what the check reads, shared with the calibration replay (lib/session/reachSample.ts).
          const { metric: reachMetric, sample: reachSample } = reachSampleOf({
            feats: feats as any, frame, world3d: inferenceLoop.getWorld3D(), kind: kindR, side: sideR,
            exerciseSide: pR.side, target: pR.targetThreshold, exerciseMetric: ghostActiveMetricRef.current,
            baselineReady: inferenceLoop.isCalibrated(),
          });
          // v0.45.0: the conductor runs the check (lib/conductor/goals/calibrate.ts). Each line carries the moment it
          // was chosen for and is checked again as it starts playing (`stillValid`); the hold line and "slowly down"
          // are said at once, over the rest of the check's own explanation (`cutOwn`). The wrong arm holds it.
          const move = conductorRef.current.tick({
            t: snapNow, voice: { busy: voice.busy() }, held: false, arm: { metric: reachMetric, sample: reachSample },
          });
          const said = move?.say;
          if (said) {
            // v0.96.0: the check's closing line ("done" / "giveup") is always said: the patient must hear how it ended.
            const closing = said.kind === "done" || said.kind === "giveup";
            // v0.113.0 (run A-AF4BADA2): a refusal's line, once over (said, cut or dropped), lets the check refuse again.
            const refusalN = rc.refusal ? rc.refusalN : null;
            voice.say({ source: said.source, text: said.text, maxWaitMs: closing ? 20000 : said.maxWaitMs, interrupt: said.urgent,
              cutOwn: said.urgent, stillWanted: closing ? undefined : conductorRef.current.stillValid(said),
              onDone: refusalN !== null ? () => rc.refusalSaid(refusalN) : undefined });
            if (said.kind === "correction") {
              noStartRef.current = performance.now(); // "no, no": she wags the other arm and shakes her head
              const last = rc.result().attempts.slice(-1)[0];
              writeDebugLog("warning", "CALIBRATION", `Lift ${last?.n ?? "?"} refused (${last?.outcome ?? "?"}${last?.peak != null ? `, peak ${last.peak.toFixed(0)}°` : ""}): "${said.text}"`);
            } else if (said.kind === "giveup" || said.kind === "rest" || said.kind === "still") {
              writeDebugLog("info", "CALIBRATION", `${said.kind}: "${said.text}"`);
            }
          }
          // v0.71.0: the rest step: each time the arms move, the resting baseline is taken again from when they are still.
          if (rc.stage === "intro" && rc.introStep === "rest" && rc.restRestarts !== restRestartsSeenRef.current) {
            restRestartsSeenRef.current = rc.restRestarts;
            inferenceLoop.recalibrate(true, true); // v0.73.1: the arm lengths kept (learned when placed)
          }
          // v0.71.0 (the owner): a picture at the calibration hold goes to the AI, for a second opinion on the lift.
          if (rc.atTop && !calibLookedRef.current && calibKeyRef.current && visionOn() && !flowRef.current.over) {
            calibLookedRef.current = true;
            const key = calibKeyRef.current;
            calibMetaRef.current.set(key, { side: sideR, kind: kindR });
            const trig = visionRef.current.calibration(Date.now(), key,
              `asked to lift ${sideR === "both" ? "both arms" : `the ${sideR} arm`} ${kindR === "forward" ? "forward, in front of them" : "out to the side"} and hold it; the body points read ${reachMetric?.toFixed(0) ?? "?"}° up`);
            if (trig) void lookForRef.current(trig, (frame as any)?.landmarks);
          }
          // v0.94.0: a calibration that is stuck (the rest step never still, a lift refused): Leena looks and may
          // change tack (accept the rest, show it again, or use the usual settings), within lib/setup/stuck.ts's limits.
          if (calibKeyRef.current && visionOn() && !flowRef.current.over && !visionRef.current.inFlight) {
            const lastA = rc.result().attempts.slice(-1)[0];
            const st = stuckRef.current.calibration(calibKeyRef.current, {
              rest: rc.inRestStep, nags: rc.restNagCount, fails: rc.failCount, done: rc.stage === "done",
              lastRefused: lastA && lastA.outcome !== "ok" && lastA.outcome !== "small" ? lastA.outcome.replace(/_/g, " ") : null,
              arm: reachMetric, other: sdR ? oppositeOf(feats, kindR, sdR) : null,
            });
            if (st) {
              writeDebugLog("warning", "STUCK", `Noticed: ${st.detail}: Leena looks`);
              stuckChecksRef.current.set(st.key, rc); // v0.113.0: its answer is for this check only
              const trig = visionRef.current.stuck(Date.now(), st.key, st.detail);
              if (trig) void lookForRef.current(trig, (frame as any)?.landmarks);
            }
          }
          // The body scan runs while the arm is up and held (steady + hold), and completes when it comes down.
          if (coachRef.current.bodyScanOn) {
            if (rc.atTop && !reachScanRef.current) { reachScanRef.current = true; startScan(STEADY_MS + HOLD_MS, `quick check hold (${sideR} ${kindR})`, "upper"); scanPlanRef.current.markScanned(scanKeyOf(pR.id ?? "", pR.station) ?? "upper"); }
            else if (reachScanRef.current && (rc.stage === "down" || rc.stage === "done") && scanTimeRef.current
              && performance.now() - scanTimeRef.current.at < scanTimeRef.current.ms) {
              // Came down before the scan ended: complete it now.
              const st = scanTimeRef.current;
              st.ms = Math.max(300, performance.now() - st.at);
              setScanMs(st.ms);
              if (scanClearRef.current !== null) window.clearTimeout(scanClearRef.current);
              scanClearRef.current = window.setTimeout(() => setScanAt(null), 1400);
            }
          }
          if (rc.stage === "done") {
            const r = rc.result();
            if (sdR && kindR === "forward") {
              if (r.offsets.length) handSamplesRef.current = r.offsets;
              angleBiasRef.current.seed(r.bias);
            }
            // Each arm's "forward" (or "out to the side") and "straight" as the
            // camera reads them today: the form checks are judged against them
            // (v0.16.2; per arm and for abduction since v0.17.0).
            for (const a of ["right", "left"] as const) {
              const f = r.refs[a];
              if (!f) continue;
              if (kindR === "forward") formRefsRef.current.forwardRef[a] = f.plane; else formRefsRef.current.sideRef[a] = f.plane;
              formRefsRef.current.straightRef[a] = f.elbow;
            }
            // v0.102.0 (docs/LEENA.md M1): an arm today's check learned no references for (skipped, no lift, refused)
            // takes last session's, only when the body matches then: they swing with how the patient sits.
            if (lastSetup && !capture) {
              for (const a of (sideR === "both" ? ["right", "left"] : [sideR]) as Array<"right" | "left">) {
                if (r.refs[a]) continue;
                const fb = fallbackRefs(lastSetup, a, kindR, pR.station, setupWatchRef.current.latest());
                if (!fb) continue;
                if (kindR === "forward") formRefsRef.current.forwardRef[a] = fb.plane; else formRefsRef.current.sideRef[a] = fb.plane;
                formRefsRef.current.straightRef[a] = fb.elbow;
                writeDebugLog("info", "MEMORY", `${a} arm: no references today, using ${fb.why}`);
                learn("arm", `${a} arm ${kindR === "forward" ? "forward" : "out to the side"}: last session's form references used (${fb.why})`);
              }
            }
            applyForms(); // v0.77.0: every exercise, the one running included, judges against them from now on
            // v0.31.0: one check serves every exercise of that movement in the session.
            if (r.peak !== null && !r.skipped) {
              // v0.55.0: each arm's range goes to that arm's exercises (a both-arms exercise keeps the lower arm's).
              combinedQueue.forEach((q, i) => {
                const k = reachKey(q.prescription.id ?? "", q.prescription.side);
                if (!k || !k.startsWith(kindR)) return;
                const qs = q.prescription.side;
                if (sideR === "both" || qs === sideR) reachRangeRef.current[i] = Math.round(r.peak!);
                else if (qs !== "left" && qs !== "right") reachRangeRef.current[i] = Math.min(reachRangeRef.current[i] ?? Infinity, Math.round(r.peak!));
              });
              ledgerRef.current.setRange(sideR, r.peak);
            }
            const refText = (["right", "left"] as const).filter((a) => r.refs[a])
              .map((a) => `${a} ${kindR === "forward" ? "forward" : "side"}=${r.refs[a]!.plane?.toFixed(1) ?? "?"} straight=${r.refs[a]!.elbow?.toFixed(1) ?? "?"}`).join(", ");
            writeDebugLog("success", "REACH",
              `Range ${sideR} (${kindR}): ${r.skipped ? `skipped (${r.skipped === "in_front" ? "lifted in front twice" : r.skipped === "unsteady" ? "never held still" : "no lift"})` : `peak=${r.peak?.toFixed(1)}° (3d ${r.peak3d?.toFixed(1) ?? "?"}°) target=${pR?.targetThreshold}° reached=${r.reached}`}` +
              ` | hand samples=${r.offsets.length} bias=${r.bias?.toFixed(1) ?? "?"} | refs: ${refText || "none"}`);
            learn("arm", armLine(sideR, kindR, r, pR?.targetThreshold ?? null, currentReachRef.current?.again ?? false));
            // v0.71.0: the calibration record for the physio: every lift and what it was judged, what was learned.
            {
              const check = checkFrom(r, { at: new Date().toISOString(), station: pR.station ?? null, side: sideR, kind: kindR,
                again: currentReachRef.current?.again ?? false, target: pR.targetThreshold ?? null });
              const key = calibKeyRef.current;
              if (key) { check.look = calibLooksRef.current.get(key) ?? null; calibByKeyRef.current.set(key, check); }
              calibChecksRef.current.push(check);
              // v0.102.0: kept for the next session (only "learned" and "small" are used from it).
              for (const a of (sideR === "both" ? ["right", "left"] : [sideR]) as Array<"right" | "left">) {
                memoryRef.current.arm({ side: a, kind: kindR, station: stationKey(pR.station), outcome: check.outcome,
                  range: r.peak, rest: r.rest, plane: r.refs[a]?.plane ?? null, elbow: r.refs[a]?.elbow ?? null, at: check.at ?? new Date().toISOString() });
              }
              if (r.refsRejected) writeDebugLog("warning", "CALIBRATION", `Reference refused: ${r.refsRejected}`);
              checkLines(check).forEach((l, i) => writeDebugLog(i === 0 ? (check.outcome === "standard" ? "warning" : "success") : "info", "CALIBRATION", l));
              calibKeyRef.current = null;
            }
            // v0.35.1 (run A-039231F2: a skipped check left the upper body unscanned, so the next exercise
            // calibrated again): a skipped check still counts as the upper body's calibration, scanned at rest.
            const keyU = scanKeyOf(pR.id ?? "", pR.station) ?? "upper";
            if (scanPlanRef.current.needsScan(keyU)) {
              scanPlanRef.current.markScanned(keyU);
              if (coachRef.current.bodyScanOn) startScan(SCAN_MS, "quick check skipped: scanned at rest", "upper");
            }
            reachRef.current = null;
            calibGoalRef.current = null;
            currentReachRef.current = null;
          }
          // v0.55.0: the next arm's check follows (asked for briefly); the exercise carries on once every arm is checked.
          if (rc.stage === "done" && !scanPlanRef.current.needsReach(reachChecksRef.current.length)) {
            scanPlanRef.current.again = false;
            setupWatchRef.current.remember();
            // v0.96.0: the reps stay held until the closing line, a held-back remark and the intro have been said.
            if (openingRef.current) writeDebugLog("info", "CALIBRATION", "Calibration finished: the opening goes on (closing line, intro, reps)");
            else {
              afterCalibRef.current = { stage: "closing", at: snapNow, quietAt: null };
              writeDebugLog("info", "CALIBRATION", "Calibration finished: closing line, then the exercise intro, then the reps");
            }
          } else {
            narratorRef.current.update(null, false);
            ghostReadyStartRef.current = performance.now();
          }
        }
      }
      {
        // v0.99.0 (docs/LEENA.md Part 7 A2): intelligence advises, never blocks. Once placed, each hold on this
        // exercise's start (the arm calibration, the station's scan, the words after calibration) has a time limit;
        // when it runs out the hold is released here and logged. The footing (not placed) and safety pause the clock.
        const key = String(sessionQueue.getActiveQueueIndex());
        const holds: HoldKind[] = [];
        if (reachRef.current !== null || reachDue()) holds.push("calibration");
        if (scanHeld()) holds.push("scan");
        if (afterCalibRef.current !== null) holds.push("after_calibration");
        else if (openingHolds() && reachRef.current === null && !reachDue() && !scanHeld()) holds.push("after_calibration");
        const running = sessionPhaseRef.current === "running" && !restScreenRef.current && !flowRef.current.over;
        const cur = conductorRef.current.current;
        const b = startBudgetRef.current;
        const u = b.update(snapNow, { key, placed: running && flowRef.current.placement.locked, safety: cur === FALL || cur === STOP, holds: running ? holds : [] });
        for (const h of [...u.release, ...u.overdue]) {
          const fresh = u.release.includes(h);
          if (fresh) writeDebugLog("warning", "START", b.releaseLine(h));
          if (h === "calibration") {
            const rc = reachRef.current;
            if (rc && rc.stage !== "done") rc.timeUp();
            // The checks not started yet (one still due, or the other arm's) are left: the usual settings.
            const n = reachChecksRef.current.length;
            for (let i = scanPlanRef.current.nextReach(n); i !== null; i = scanPlanRef.current.nextReach(n)) scanPlanRef.current.markReached(i);
            // No check under way: the exercise intro held for it is given now.
            if (!rc && deferredIntroRef.current && !scanHeld()) {
              deferredIntroRef.current = false;
              ghostReadyStartRef.current = performance.now();
              narratorRef.current.reset();
              writeDebugLog("info", "COACHING", "Calibration released by the start's time limit: exercise intro");
              coachingCallbacksRef.current.onExerciseStarted(Date.now());
            }
          } else if (h === "scan") {
            if (scanGoalRef.current?.timeUp() && fresh) writeDebugLog("info", "SCAN", "ended by the start's time limit");
          } else if (h === "after_calibration" && afterCalibRef.current) {
            afterCalibRef.current.at = 0; // the closing line and the intro are not waited for: the reps open
          } else if (h === "after_calibration" && openingRef.current && !openingRef.current.done()) {
            openingRef.current.openNow(snapNow, "the start's time limit");
            for (const e of openingRef.current.takeEvents()) if (e.kind === "setup_log") writeDebugLog("info", "OPENING", e.text);
          }
        }
        const bs = budgetSummaryRef.current;
        if (!bs || bs.key !== key) budgetSummaryRef.current = { key, said: false };
        else if (!bs.said && running && flowRef.current.placement.locked && holds.length === 0 && b.totalMs > 0) {
          bs.said = true;
          writeDebugLog("info", "START", `Exercise ${Number(key) + 1}: ${b.summary()}`);
        }
      }
      {
        const ac = afterCalibRef.current;
        if (ac) {
          const quiet = !voice.speaking() && !voice.busy();
          ac.quietAt = quiet ? ac.quietAt ?? snapNow : null;
          const settled = ac.quietAt !== null && snapNow - ac.quietAt >= 600 && snapNow - ac.at >= 1200;
          if (ac.stage === "closing" && (settled || snapNow - ac.at >= 20000)) {
            const held = heldVisionLineRef.current;
            heldVisionLineRef.current = null;
            if (held) { voice.say({ source: "system", text: held, key: "vision" }); writeDebugLog("info", "VISION", `Said after calibration: "${held}"`); }
            ghostReadyStartRef.current = performance.now(); // the guide's demonstration starts now
            narratorRef.current.reset();
            if (deferredIntroRef.current) {
              deferredIntroRef.current = false;
              writeDebugLog("info", "COACHING", "Range check done: exercise intro");
              coachingCallbacksRef.current.onExerciseStarted(Date.now());
            }
            afterCalibRef.current = { stage: "intro", at: snapNow, quietAt: null };
          } else if (ac.stage === "intro" && ((settled && snapNow - ac.at >= 1500) || snapNow - ac.at >= 25000)) {
            afterCalibRef.current = null;
            inferenceLoop.setRepHold(false);
            writeDebugLog("info", "CALIBRATION", "Reps open");
            const late = heldVisionLineRef.current; // a look that came back during the intro
            heldVisionLineRef.current = null;
            if (late) voice.say({ source: "system", text: late, key: "vision" });
          }
        }
      }
      {
        // docs/OPENING.md step 3: the opening goal, one frame. It speaks only its own lines (Perfect / That's better,
        // the remarks given to it) and decides when the intro is asked for and when the reps open.
        const og = openingRef.current;
        if (og && !og.done() && sessionPhaseRef.current === "running" && !flowRef.current.over && !restScreenRef.current
          && conductorRef.current.current !== FALL && conductorRef.current.current !== STOP) {
          const st: SessionState = {
            t: snapNow, voice: { busy: voice.busy() }, arm: { metric: null, sample: { off: null, straight: true, elev3d: null } }, held: false,
            opening: {
              placed: coachable && framingIntelligence.prerequisiteResultRef.current.allMet,
              calibrating: reachRef.current !== null || reachDue() || scanHeld() || stationScanDue(),
              setupCheck: coachRef.current.setupCheckOn && (scanGoalRef.current instanceof SetupCheckGoal || stationScanDue()),
              introSaying: voice.saying("intro"),
              started: startedNow(snapNow),
            },
          };
          openingStateRef.current = st;
          const move = og.step(st);
          for (const e of move.events ?? []) {
            if (e.kind === "setup_log") writeDebugLog("info", "OPENING", e.text);
            else if (e.kind === "opening_intro") {
              introAskedRef.current = true;
              ghostReadyStartRef.current = performance.now(); // the guide's demonstration starts with the intro
              narratorRef.current.reset();
              coachingCallbacksRef.current.onExerciseStarted(Date.now());
            } else if (e.kind === "opening_started") {
              // v0.109.1: they started before (or while) the intro: stop the words still going, and an intro not yet
              // asked for is asked (the coaching starts afresh for this exercise) but never said.
              // v0.141.0: with the announcement on, it is never stopped: the opening has just asked for it if it had not.
              const ann = coachRef.current.announceOn;
              voice.stopOwn(ann ? ["wrapup", "celebrate", "guide"] : ["wrapup", "intro", "celebrate", "guide"], "they have started the movement");
              writeDebugLog("info", "OPENING", "The patient started the movement: reps open, the words still going stopped");
              if (!introAskedRef.current && !ann) {
                introSkipUntilRef.current = Date.now() + 15000;
                coachingCallbacksRef.current.onExerciseStarted(Date.now());
              }
            } else if (e.kind === "opening_open") {
              inferenceLoop.setRepHold(false);
              writeDebugLog("info", "CALIBRATION", "Reps open");
            }
          }
          const said = move.say;
          if (said) {
            if (said.text === PLACED_LINE) perfectSaidRef.current = true;
            voice.say({ source: said.source, text: said.text, key: said.key,
              stillWanted: () => !said.validWhile || !openingStateRef.current || said.validWhile(openingStateRef.current) });
          }
        }
      }
      {
        // v0.109.1 (run A-AF4BADA2, the owner: "they try to start but have to wait"): the reps open with the intro, and
        // the intro stops the moment the patient starts the movement (they know what to do; it would talk over the rep).
        if (introSkipUntilRef.current > Date.now() && voice.has("intro")) {
          voice.stopOwn(["intro"], "they had already started");
          introSkipUntilRef.current = 0;
          writeDebugLog("info", "OPENING", "Intro not said: the patient had already started");
        } else if (!coachRef.current.announceOn && voice.saying("intro") && !(openingRef.current && !openingRef.current.done())
          && guidePhase(ghostSlugRef.current, ghostPhaseInfRef.current, ghostActiveMetricRef.current, ghostPrescriptionRef.current?.startThreshold) !== "ready") {
          voice.stopOwn(["intro"], "they have started the movement");
          writeDebugLog("info", "OPENING", "Intro stopped: the patient started the movement");
        }
      }
      {
        // v0.98.0: START log line, once a session: from the camera to placed to the first exercise's reps opening.
        const sc = startClockRef.current;
        if (sc && !sc.logged) {
          const placedNow = flowRef.current.placement.locked;
          if (placedNow && sc.placed === null) sc.placed = snapNow;
          const held = !placedNow || reachRef.current !== null || reachDue() || restScreenRef.current || afterCalibRef.current !== null || scanHeld() || openingHolds();
          if (sc.placed !== null && !held && sessionPhaseRef.current === "running") {
            sc.logged = true;
            const s = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
            writeDebugLog("info", "START", `Camera on to placed ${s(sc.placed - sc.cam)}, placed to reps open ${s(snapNow - sc.placed)}, total ${s(snapNow - sc.cam)}`);
          }
        }
      }
      if (sessionPhaseRef.current === "running" && placedForCoaching && !reachRef.current) {
        const p = ghostPrescriptionRef.current;
        const sd = p?.side === "left" ? "left" : "right";
        const feats = inferenceLoop.getFeatures();
        const plane = feats?.[sd === "left" ? "leftArmPlaneDeg" : "rightArmPlaneDeg"] ?? null;
        // v0.123.0 (rulebook R4): the way the arm must go, from the exercise's rule.
        const mustR = ruleFor(ghostSlugRef.current)?.direction?.must ?? null;
        const flexion = mustR === "forward";
        const abduction = mustR === "out_to_side";
        // Engine step 1: which checks run comes from the exercise's movement file (lib/coaching/limbChecks.ts).
        const checks = coachChecks(ghostSlugRef.current, p?.side);
        const line = repCoachRef.current.update({
          nowMs: snapNow,
          phase: ghostPhaseInfRef.current,
          metric: ghostActiveMetricRef.current,
          target: p?.targetThreshold ?? 110,
          repCount: ghostRepCountRef.current,
          repTarget: p?.repTarget ?? 0,
          elbowBent: flexion || abduction ? (feats?.[sd === "left" ? "leftElbowBent" : "rightElbowBent"] ?? null) : null,
          // Abduction: judged on the way up (liftPath.ts), not frame by frame:
          // near overhead both movements look alike.
          wrongPlane: flexion && plane !== null ? sidewaysAtTop(formOf(sessionQueue.getActivePrescription()), sd, plane, feats?.[sd === "left" ? "leftArmElevationDeg" : "rightArmElevationDeg"])
            // v0.111.0: a side bend leaning without the reaching arm up and over.
            // v0.124.0: over the head when the exercise's Watch for list asks for it (bendArmOk).
            : movementOf(ghostSlugRef.current) === "standing_side_bend" && feats
              ? bendArmOk(feats, sd, formOf(sessionQueue.getActivePrescription())) === false : null,
          wrongPath: (flexion && pathSidewaysNow()) || (abduction && abdFrontNow()),
          // v0.135.0: the body leaning or the shoulders tilted in an arm raise (lib/interpreter/upright.ts).
          // v0.174.0: the mini squat leaning far forward (side on, the torso's lean past the exercise's limit).
          // v0.175.0: Elbow to Knee with a hand dropped from behind the head.
          notUpright: movementOf(ghostSlugRef.current) === "elbow_to_knee" ? (feats?.handsUp == null ? null : !feats.handsUp)
            : movementOf(ghostSlugRef.current) === "mini_squat" ? (feats?.torsoLeanDeg == null ? null : feats.torsoLeanDeg > (p?.qualityLimits?.maxTorsoLeanDeg ?? 45))
            : (flexion || abduction) && feats ? (() => { const u = uprightOk(feats, formOf(sessionQueue.getActivePrescription())); return u === null ? null : !u; })() : null,
          side: p?.side === "both" ? "both" : sd,
          // v0.122.0 (rulebook R2): the exercise's rule says the coach's movement.
          movement: ruleFor(ghostSlugRef.current)?.coach ?? "forward",
          oppositeMetric: checks.opposite === "arm_forward" || checks.opposite === "arm_side" ? oppositeOf(feats, checks.opposite === "arm_side" ? "side" : "forward", sd)
            // v0.45.1: one-leg extensions call the wrong knee too (the other knee's interior angle).
            // v0.168.0 (Test 004: the wrong leg lifted side on, nothing said): the far leg up alone (FarLegWatch), 1 or 0.
            : checks.opposite === "knee" ? farLegRef.current.push(snapNow, feats?.[sd === "left" ? "kneeAngleLeft" : "kneeAngleRight"] ?? null, feats?.[sd === "left" ? "kneeAngleRight" : "kneeAngleLeft"] ?? null)
            // v0.167.3 (Test 003: the left arm curled three times and nothing was said): a one-arm curl's other elbow.
            // v0.175.0: Elbow to Knee, the other knee to the other elbow (the other side's score).
            : checks.opposite === "cross_knee" ? crossScore(feats?.[sd === "left" ? "rightKneeToLeftElbow" : "leftKneeToRightElbow"])
            : checks.opposite === "knee_raise" ? kneeRaiseRef.current.push(snapNow, hipFlex(feats?.[sd === "left" ? "leftHipAngleDeg" : "rightHipAngleDeg"]), hipFlex(feats?.[sd === "left" ? "rightHipAngleDeg" : "leftHipAngleDeg"]))
            : checks.opposite === "far_curl" ? farCurlHeld(farArmRef.current, snapNow, ghostActiveMetricRef.current, p?.startThreshold ?? 40, farElbowFlexion(feats, sd))
            : null,
          oppositeLiftDeg: checks.opposite === "far_curl" ? FAR_CURL_DEG : checks.opposite === "knee" || checks.opposite === "knee_raise" ? 1 : undefined,
          // v0.155.0: a one-leg extension is filmed side on, the other leg behind it (repCoach `oppositeHidden`); a curl's
          // far arm too (v0.167.3): only the wrong arm alone is called, not "both up".
          oppositeHidden: checks.oppositeHidden,
          startThreshold: p?.startThreshold,
          oneArmOnly: checks.oneSideOnly === "arms" ? (() => {
            const r = feats?.[abduction ? "rightShoulderAbductionDeg" : "rightArmElevationDeg"] ?? null;
            const l = feats?.[abduction ? "leftShoulderAbductionDeg" : "leftArmElevationDeg"] ?? null;
            const st = p?.startThreshold ?? 40;
            return r !== null && l !== null && Math.max(r, l) >= st + 25 && Math.min(r, l) < st;
          })() : checks.oneSideOnly === "knees" && feats ? (() => {
            // v0.55.1 (run A-80B599BE): one knee straight, the other down (or not believed: legReach.ts).
            // v0.171.0: over a short window, the lower leg only has to stay well short (peakHold.ts OneLegWatch).
            const { right: r, left: l } = bothKnees(feats);
            return oneLegRef.current.push(snapNow, r, l, p?.startThreshold ?? 105);
          })() : false,
        });
        // A correction ("that's your left arm", "out to the side") is said
        // over anything lower; other cues wait their turn, briefly.
        // v0.88.0: once they have struggled in this exercise, no more "a little higher" (lib/coaching/struggle.ts).
        const strug = inferenceLoop.struggle();
        const pushing = repCoachRef.current.lastKind === "higher" && ((strug?.count ?? 0) > 0 || breatherUntilRef.current !== null);
        if (line && pushing) writeDebugLog("info", "STRUGGLE", `Not said (struggling): "${line}"`);
        if (line && !pushing) {
          const k = repCoachRef.current.lastKind;
          // v0.152.0 (the run on 2026-12-24: "Lift both arms together." dropped every time, "its moment passed"): one limb in
          // a both-sides exercise is a wrong movement too, named in any phase and over the hold.
          const src = k === "wrongArm" || k === "wrongWay" || k === "plane" || k === "otherUp" || k === "held" || k === "both" ? "correction" : "coach";
          // v0.149.0: a wrong movement held is named over the hold (not cut by "the hold started").
          const whileHeld = k === "plane" || k === "otherUp" || k === "held" || k === "both";
          // v0.108.3: a wrong-arm (or wrong-way) correction is over once the wrong limb is no longer moving.
          const over = k === "wrongArm" || k === "wrongWay" ? (m: { wrongLimb?: boolean }) => m.wrongLimb === false : undefined;
          // v0.129.0 (lib/coach/nudge.ts): the same fault again soon after she named it: a head shake alone, no words.
          const nd = nudgeRef.current;
          const exNow = sessionQueue.getActiveQueueIndex();
          if (nd.ex !== exNow) { nd.ex = exNow; nd.n.reset(); }
          const how = nd.n.decide(k ?? "", { now: Date.now(), phase: ghostPhaseInfRef.current ?? "ready", countedAt: setVoiceRef.current.countedAt() });
          // A lift that went the wrong way won't count however it ends: said even while the hold runs.
          const cue = repCueOf(k);
          if (how === "say") sayInSet({ ...cue, ...(repCoachRef.current.lastPath || k === "otherUp" || k === "both" ? { phases: ANY_PHASE } : {}), text: line, source: src, tag: k ?? undefined, over, whileHeld }, { source: src, text: line });
          // v0.149.0 (the run on 2026-12-22: held back as the hold ran, it was never said for that lift): may come again.
          else if (how === "none") repCoachRef.current.retract(k);
          else if (how === "shake") {
            noStartRef.current = performance.now();
            writeDebugLog("info", "GESTURE", `Shook her head, no words (${k}: said a moment ago): "${line}"`);
          }
        }

        // The guide narrates its demonstration (lib/coaching/demoNarrator.ts),
        // on the same clock as the figure: before the first rep, and when it
        // demonstrates again after a long pause (not the quick show between
        // reps, which "And again" covers).
        if (guidePhase(ghostSlugRef.current, ghostPhaseInfRef.current, ghostActiveMetricRef.current, ghostPrescriptionRef.current?.startThreshold) === "ready") {
          const reps = ghostRepCountRef.current;
          // v0.140.0 (run A-C6F01AAD): the guide waits for the set-up check (or a range check) to end: its "Watch me
          // first" was dropped under the check's lines and "And slowly down." came out on its own after it.
          if (scanHeld() || reachRef.current) { ghostReadyStartRef.current = performance.now(); demoGateRef.current.released = false; demoGateRef.current.quietSince = performance.now(); }
          // Don't re-demonstrate while the patient is moving (e.g. trying the
          // wrong arm): hold the demo clock at the start of its wait. It used
          // to re-demonstrate every ~14 s regardless, talking over corrections.
          {
            const lead = (reps === 0 ? 0 : BETWEEN_REPS_REST_S) + DEMO_CYCLE_S;
            const s0 = (performance.now() - ghostReadyStartRef.current) / 1000 + demoLead();
            const recentlyActive = snapNow - repCoachRef.current.lastActivityMs < 3000;
            const firstShowing = s0 < lead;
            // v0.151.0: only a real try holds it (lib/coaching/demoHold.ts), not the tracking's wobble at rest.
            if (demoHeldByMovement({ recentlyActive, firstShowing, metric: ghostActiveMetricRef.current,
              startThreshold: ghostPrescriptionRef.current?.startThreshold,
              target: ghostPrescriptionRef.current?.targetThreshold,
              fixedLines: ruleFor(ghostSlugRef.current)?.calibration.kind === "none",
              wrongArm: repCoachRef.current.wrongArmNow, wrongWay: repCoachRef.current.wrongWayNow })) {
              ghostReadyStartRef.current = performance.now() - lead * 1000;
            }
            // v0.44.4 (run A-6853436F): the first showing waits until Leena has finished speaking (the end of the
            // quick check, the exercise intro). Its clock ran under the intro, its first lines were skipped, and the
            // first thing heard was "And down." with the patient's arm at rest.
            // v0.44.6 (the owner, run A-6F600ED1: Leena shook and jerked before the calibration and each exercise): the
            // voice leaves a 350 ms gap between lines, and in each gap the hold let go, so she began turning and lifting
            // and was snapped back by the next line. Now the hold lets go only after DEMO_QUIET_MS of quiet, once, and
            // holds again only for the next first showing (the block wasn't running, or the reps went back to 0).
            const gate = demoGateRef.current, nowP = performance.now();
            if (nowP - gate.lastRun > 300 || (gate.lastReps > 0 && reps === 0)) { gate.released = false; gate.quietSince = nowP; }
            gate.lastRun = nowP; gate.lastReps = reps;
            if (voice.busy()) gate.quietSince = nowP;
            if (!gate.released && nowP - gate.quietSince >= DEMO_QUIET_MS) gate.released = true;
            if (reps === 0 && s0 < 0.5 && !gate.released) ghostReadyStartRef.current = nowP;
          }
          const sinceReady = (performance.now() - ghostReadyStartRef.current) / 1000 + demoLead();
          const clock = demoClock(reps === 0 ? sinceReady : sinceReady - BETWEEN_REPS_REST_S);
          const narrate = clock && (reps === 0 || clock.cycle >= 1) ? clock : null;
          narratorRef.current.setMovement(ruleFor(ghostSlugRef.current)?.coach ?? "forward", p?.side === "both", sd);
          const say = narratorRef.current.update(narrate, voice.busy());
          if (say && coachRef.current.demoNarrationOn) sayInSet({ kind: "guide", text: say, tag: "demo" }, { source: "guide", text: say });
        } else {
          narratorRef.current.update(null, false);
        }
      }

      // ── 4. Landmarks ──────────────────────────────────────────────────────
      const rawLms = poseFrameToLandmarkArray(frame);
      const lms    = mirrorLandmarks(rawLms);
      const slug   = ghostSlugRef.current;
      if (!slug) { ghostAnimRef.current = requestAnimationFrame(tick); return; }

      // ── 5. Config — loaded once per slug, no branching in tick ───────────
      const config = getGhostConfig(slug);

      // Facing the camera, a forward raise comes toward the lens: the side-view
      // ghost would sweep the arm sideways (the wrong movement), so step 12
      // draws the front-view ghost arm and a "Reach here" line instead.
      // Streamlining step 3 (docs/NEW_EXERCISE.md): the movement's `guide` part (lib/exercises/movements/guide.ts) says
      // the figure, how it is seen, what drives it and the caption (lib/session/guideFrame.ts); every movement with one
      // gets the guide card. The arm figures keep the arm-only extras here (the markers, the arm label, the range check).
      const guideDef = guideOf(slug);
      const frontFlexion = guideDef?.figure === "forward" && inferenceLoop.getFacingView() === "front";
      const abductionGuide = guideDef?.figure === "side";
      const armGuide = guideDef?.figure === "forward" || abductionGuide;
      const guideCard = guideDef !== null;
      // Side on, the guide faces the way the patient faces on the (mirrored) screen: nose ahead of the
      // shoulders. It faced a fixed way per side and was backwards in one-leg extensions and sit to stand.
      {
        const L = frame.landmarks;
        const ok = (q?: { score?: number }) => !!q && (q.score ?? 1) >= 0.35;
        const sh = ok(L.left_shoulder) && ok(L.right_shoulder) ? (L.left_shoulder!.x + L.right_shoulder!.x) / 2
          : ok(L.left_shoulder) ? L.left_shoulder!.x : ok(L.right_shoulder) ? L.right_shoulder!.x : null;
        const head = ok(L.nose) ? L.nose!.x : null;
        if (sh !== null && head !== null && Math.abs(head - sh) > 0.015) {
          // Raw image x; the preview is mirrored, so raw-right is screen-left.
          guideFacesLeftRef.current = head > sh;
        }
      }
      if (guideCard !== guideInPanelRef.current) {
        guideInPanelRef.current = guideCard;
        setGuideInPanel(guideCard);
      }

      // Phase timing for the ghost (when "ready" and "lowering" began).
      {
        // v0.55.1: the guide's phase (seated in sit to stand is "ready", lib/session/guidePhase.ts).
        const ph = guidePhase(slug, ghostPhaseInfRef.current, ghostActiveMetricRef.current, ghostPrescriptionRef.current?.startThreshold);
        if (ph !== ghostPhaseSeenRef.current) {
          if (ph === "ready") ghostReadyStartRef.current = now;
          if (ph === "lowering") ghostLowerStartRef.current = now;
          ghostPhaseSeenRef.current = ph;
        }
      }

      // ── 6. Smoothed body frame (anchor + sizing) ──────────────────────────
      const freshFrame = getBodyFrame(lms as any, W, H);
      const infPhase   = guidePhase(slug, ghostPhaseInfRef.current, ghostActiveMetricRef.current, ghostPrescriptionRef.current?.startThreshold);
      const canUpdate  = freshFrame !== null &&
        (infPhase === "ready" || infPhase === "idle" || infPhase === "unknown");

      if (freshFrame && canUpdate) {
        const L = 0.15;
        if (!ghostFrameInitRef.current) {
          ghostSmoothedOriginX.current = freshFrame.origin.x;
          ghostSmoothedOriginY.current = freshFrame.origin.y;
          ghostSmoothedADX.current = freshFrame.axisDown.x;
          ghostSmoothedADY.current = freshFrame.axisDown.y;
          ghostSmoothedARX.current = freshFrame.axisRight.x;
          ghostSmoothedARY.current = freshFrame.axisRight.y;
          ghostSmoothedTorso.current = freshFrame.torsoLen;
          ghostSmoothedSW.current    = freshFrame.shoulderWidth;
          ghostFrameInitRef.current  = true;
        } else {
          ghostSmoothedOriginX.current += (freshFrame.origin.x - ghostSmoothedOriginX.current) * L;
          ghostSmoothedOriginY.current += (freshFrame.origin.y - ghostSmoothedOriginY.current) * L;
          const adX = ghostSmoothedADX.current + (freshFrame.axisDown.x  - ghostSmoothedADX.current) * L;
          const adY = ghostSmoothedADY.current + (freshFrame.axisDown.y  - ghostSmoothedADY.current) * L;
          const adM = Math.sqrt(adX*adX + adY*adY) || 1;
          ghostSmoothedADX.current = adX / adM; ghostSmoothedADY.current = adY / adM;
          const arX = ghostSmoothedARX.current + (freshFrame.axisRight.x - ghostSmoothedARX.current) * L;
          const arY = ghostSmoothedARY.current + (freshFrame.axisRight.y - ghostSmoothedARY.current) * L;
          const arM = Math.sqrt(arX*arX + arY*arY) || 1;
          ghostSmoothedARX.current = arX / arM; ghostSmoothedARY.current = arY / arM;
          ghostSmoothedTorso.current += (freshFrame.torsoLen      - ghostSmoothedTorso.current) * L;
          ghostSmoothedSW.current    += (freshFrame.shoulderWidth  - ghostSmoothedSW.current)    * L;
        }
        ghostLastFrameRef.current = freshFrame;
      } else if (freshFrame && !ghostFrameInitRef.current) {
        // First frame even during active phase — snap
        ghostSmoothedOriginX.current = freshFrame.origin.x;
        ghostSmoothedOriginY.current = freshFrame.origin.y;
        ghostSmoothedADX.current = freshFrame.axisDown.x;
        ghostSmoothedADY.current = freshFrame.axisDown.y;
        ghostSmoothedARX.current = freshFrame.axisRight.x;
        ghostSmoothedARY.current = freshFrame.axisRight.y;
        ghostSmoothedTorso.current = freshFrame.torsoLen;
        ghostSmoothedSW.current    = freshFrame.shoulderWidth;
        ghostFrameInitRef.current  = true;
        ghostLastFrameRef.current  = freshFrame;
      }

      if (!ghostFrameInitRef.current) { ghostAnimRef.current = requestAnimationFrame(tick); return; }

      // ── 7. ROM score ──────────────────────────────────────────────────────
      const activePxMetric = ghostActiveMetricRef.current;
      const tgtThresh      = ghostPrescriptionRef.current?.targetThreshold ?? null;
      // Arm exercises calibrate a resting baseline. Knees are not calibrated
      // (baseline stays 0) but rest at ~90°, so their score starts from rest:
      // the start threshold minus its 15° margin.
      const calibBaseline  = inferenceLoop.calibrationBaselineRef.current ||
        Math.max(0, (ghostPrescriptionRef.current?.startThreshold ?? 15) - 15);
      let score = 0;
      if (activePxMetric !== null && tgtThresh !== null && tgtThresh > calibBaseline) {
        score = Math.max(0, Math.min(1, (activePxMetric - calibBaseline) / (tgtThresh - calibBaseline)));
      }
      setGhostScore(score);

      // ── 8. Animation state — pure function, no exercise knowledge ─────────
      const holdRem    = ghostHoldRemRef.current;
      const holdTotal  = ghostHoldMsRef.current > 0 ? ghostHoldMsRef.current : 5000;
      const repsDone   = ghostRepCountRef.current;
      const readyElapsedS = (now - ghostReadyStartRef.current) / 1000 + demoLead();

      let anim = computeGhostAnim({
        infPhase, holdRemainingMs: holdRem, holdTotalMs: holdTotal,
        repsDone, readyElapsedS, nowMs: now,
        loweringElapsedS: (now - ghostLowerStartRef.current) / 1000,
      });

      // ── 9. Exercise transition — fade ghostT to 0 over TRANSITION_MS ─────
      // Triggered by handleExerciseComplete setting ghostTransitionRef.active.
      // Prevents the ghost snapping from one exercise position to another.
      const trans = ghostTransitionRef.current;
      if (trans.active) {
        const elapsed = now - trans.startMs;
        if (elapsed < TRANSITION_MS) {
          // Override ghostT: lerp from previous ghostT down to 0
          const progress = elapsed / TRANSITION_MS;
          anim = { ...anim, ghostT: trans.fromGhostT * (1 - progress), opacity: anim.opacity * (1 - progress * 0.5) };
        } else {
          // Transition complete — clear flag
          ghostTransitionRef.current = { active: false, startMs: 0, fromGhostT: 0 };
        }
      }

      // ── 10. Phase transition logging ──────────────────────────────────────
      if (infPhase !== ghostPrevPhaseRef.current) {
        const entry: GhostLogEntry = {
          id: `${now}-${Math.random().toString(36).slice(2, 5)}`,
          time: new Date().toLocaleTimeString("en-CA", { hour: "2-digit", minute: "2-digit", second: "2-digit", fractionalSecondDigits: 2 }),
          phase: infPhase, score: Math.round(score * 100), rep: repsDone,
          detail: `${ghostPrevPhaseRef.current} → ${infPhase} | score=${Math.round(score * 100)}% rep=${repsDone} hold=${holdRem !== null ? Math.round(holdRem) + "ms" : "n/a"}`,
        };
        ghostPrevPhaseRef.current = infPhase;
        ghostLogRef.current = [entry, ...ghostLogRef.current].slice(0, 80);
        ghostSetLogRef.current?.([...ghostLogRef.current]);
      }

      // ── 11. UI badge sync ─────────────────────────────────────────────────
      setGhostPhase(anim.badgePhase);
      setGhostHoldMs(anim.holdElapsedMs);

      // ── 12. DRAW — dispatch to the correct draw function for this exercise ─
      // getGhostConfig() already ran above. dispatchGhostDraw() reads drawMode
      // and calls the right function. Zero exercise branching here.
      const { r, g, b } = anim.colorRGB;
      const physioTargetDeg = (ghostPrescriptionRef.current as any)?.romTargetDegrees
        ?? ghostPrescriptionRef.current?.targetThreshold
        ?? null;

      if (guideCard) {
        // Front view: the movement is shown on an "Example" card in the corner
        // (a side-view figure in step with the ghost's timing: demo, rise,
        // hold, lower, invite), and a short target marker beside the raised
        // arm. Painting a ghost arm over the patient looked odd.
        const target = ghostPrescriptionRef.current?.targetThreshold ?? 110;
        const metricNow = ghostActiveMetricRef.current;
        const reaching = reachRef.current;
        // v0.29.0: Leena leads the quick check; v0.44.4: the check keeps its own step clock (arms down while she explains).
        const reachLift = reaching && armGuide ? reaching.guideLift(Date.now()) : null;
        for (const side of config.sides) {
          if (reaching || !frontFlexion) break; // the range check isn't about the target; the markers are forward-raise geometry
          if (infPhase === "lifting" || infPhase === "top" || infPhase === "holding") {
            angleBiasRef.current.add(metricNow, inferenceLoop.getWorld3D()[side]?.elevDeg ?? null,
              inferenceLoop.getFeatures()?.[side === "left" ? "leftElbowBent" : "rightElbowBent"] !== true);
          }
          const reachedNow = metricNow !== null && metricNow >= target;
          const c = coachRef.current;
          if (c.showElbowMarker) {
            const y = reachLineY(frame, side, inferenceLoop.getArmLength(side), target);
            if (y !== null) drawReachGuide(ctx, frame, side, y, reachedNow, target, W, H, now, !c.showHandTarget);
          }
          // Where the hand should reach (testers' request): green once the arm's
          // angle makes the target, or the hand is in the circle with a straight arm.
          // One-arm raises only (v0.19.1: on both arms the two circles confused the owner's testers).
          if (c.showHandTarget && config.sides.length === 1) {
            // Learn: the moment the measured angle first makes the target with a
            // straight arm, note where the hand is. The circle then sits there
            // (the middle of the last few), so it matches how reps are counted
            // for this patient; until then, geometry places it.
            const bentNow = inferenceLoop.getFeatures()?.[side === "left" ? "leftElbowBent" : "rightElbowBent"] === true;
            const prev = prevMetricForHandRef.current;
            if (metricNow !== null && prev !== null && prev < target && metricNow >= target && !bentNow) {
              const off = handOffset(frame, side);
              if (off) handSamplesRef.current = [...handSamplesRef.current, off].slice(-7);
            }
            prevMetricForHandRef.current = metricNow;
            const learned = medianOffset(handSamplesRef.current);
            // Geometry alone sat too low (the measured angle reads lower than
            // the true one near the top), so it aims at the target plus the
            // learned gap to the 3D angle (AngleBias).
            const t = learned ? targetFromOffset(frame, side, learned)
              : handTargetPoint(frame, side, inferenceLoop.getArmLength(side), Math.min(175, target + angleBiasRef.current.get()));
            // Green only when the rep will count (the measured angle made it).
            if (t) drawHandTarget(ctx, side, t, reachedNow, W, H, now);
          }
        }
        // The card leads like a physio: it demonstrates while the patient is
        // at rest (once, then again only after a long pause), and during a
        // rep it mirrors the patient's own arm against the target line.
        const activeRep = infPhase === "lifting" || infPhase === "top" || infPhase === "holding" || infPhase === "lowering";
        const sideNow = config.sides[0];
        const bent = inferenceLoop.getFeatures()?.[sideNow === "left" ? "leftElbowBent" : "rightElbowBent"];
        const plane = inferenceLoop.getFeatures()?.[sideNow === "left" ? "leftArmPlaneDeg" : "rightArmPlaneDeg"];
        const holdLeft = ghostHoldRemRef.current;
        const wrongArm = repCoachRef.current.wrongArmNow;
        const wrongPathNow = activeRep && (frontFlexion ? pathSidewaysNow() : abdFrontNow());
        const elevNow = inferenceLoop.getFeatures()?.[sideNow === "left" ? "leftArmElevationDeg" : "rightArmElevationDeg"];
        const wrongPlaneNow = wrongPathNow || (frontFlexion && activeRep && sidewaysAtTop(formOf(sessionQueue.getActivePrescription()), sideNow === "left" ? "left" : "right", plane, elevNow));
        // Label the arm to use: before the first rep, and loudly on the wrong arm.
        // v0.55.0: during an arm check, the arm being checked (it may not be the exercise's).
        const labelSide = reaching && currentReachRef.current ? currentReachRef.current.plan.side : sideNow;
        if ((frontFlexion || abductionGuide) && config.sides.length === 1 && labelSide !== "both" && (wrongArm || ((repsDone === 0 || reaching) && (infPhase === "ready" || infPhase === "lifting")))) {
          drawArmLabel(ctx, frame, labelSide as "right" | "left", W, H, wrongArm, now);
        }
        // The guide's viewing angle: side on at the start of a demonstration,
        // turning to three-quarter (55°) as it raises the arm; facing the
        // patient (25°) to show "in front of you" when they go out to the side.
        const sinceReady = (now - ghostReadyStartRef.current) / 1000 + demoLead();
        const clockNow = infPhase === "ready" ? demoClock(repsDone === 0 ? sinceReady : sinceReady - BETWEEN_REPS_REST_S) : null;
        // The rest of the time it walks slowly round the patient, from
        // three-quarter (62°) to nearly facing them (18°) and back over
        // GUIDE_ORBIT_S, like a physio showing the movement from different
        // angles (the owner's testers' request); smoothed, so it never jumps.
        const orbit = orbitYaw(coachRef.current, now / 1000);
        // Abduction is seen from the front (the owner: it shows best facing you);
        // both arms forward skip the side-on start, where the arms overlap.
        const bothArms = ghostPrescriptionRef.current?.side === "both";
        const featsNow = inferenceLoop.getFeatures();
        // (Seated or standing, below, is worked out before the frame.)
        const gIn = (seatedNow: boolean): GuideFrameIn => ({
          phase: infPhase, active: activeRep, metric: metricNow, target, t: anim.ghostT, both: bothArms,
          side: ghostPrescriptionRef.current?.side, armSide: sideNow, holdLeft,
          feats: featsNow as GuideFrameIn["feats"], reachLift, reachBoth: currentReachRef.current?.plan.side === "both",
          reaching: !!reaching, reachCaption: calibGoalRef.current?.caption() ?? "All set",
          wrongArm, wrongPath: wrongPathNow, wrongPlane: wrongPlaneNow, bent,
          orbit, clockT: clockNow ? clockNow.t : null, seatedNow,
        });
        guideYawRef.current += (guideYaw(guideDef!, { both: bothArms, wrongPlane: wrongPlaneNow, clockT: clockNow ? clockNow.t : null, orbit, orbitNear: coachRef.current.guideOrbitNearDeg, orbitFar: coachRef.current.guideOrbitFarDeg }) - guideYawRef.current) * 0.05;
        // Seated or standing like the patient (kept when the legs are hidden).
        // Steady, not per frame: the reading flickers when the legs are half
        // hidden (lib/pose/postureLatch.ts).
        postureLatchRef.current ??= new PostureLatch(ghostPrescriptionRef.current?.posture === "standing" ? "standing" : "seated", coachRef.current.postureSwitchSeconds * 1000);
        // The leg reading, except at the top (a held, leaning trunk shifts the
        // hips). With the legs out of the picture the guide keeps its posture:
        // v0.11.0 guessed from the shoulders, and leaning toward a laptop read
        // as standing up (the owner's run).
        const legsNow = infPhase !== "top" && infPhase !== "holding"
          ? (featsNow?.isSeated ? "seated" : featsNow?.isStanding ? "standing" : "unknown")
          : "unknown";
        const gf = guideFrame(guideDef!, gIn(postureLatchRef.current.update(legsNow, snapNow) === "seated"));
        const caption = gf.caption;
        // The celebration starts when the set's last rep counts, once per exercise; "no, no" when a correction fires.
        {
          const pr = ghostPrescriptionRef.current;
          const key = `${slug}:${sessionQueue.queueIndex}`;
          if (pr && pr.repTarget > 0 && repsDone >= pr.repTarget && cheeredForRef.current !== key) {
            cheeredForRef.current = key;
            cheerStartRef.current = now;
            // v0.164.0: claps and a flourish with it, chosen by what was achieved (lib/coach/celebrations.ts).
            if (coachRef.current.celebrationSoundOn) {
              const cur = ledgerRef.current.current;
              const misses = cur && cur.slug === slug ? cur.reps.filter((r) => !r.ok).length : 0;
              const ach = achievementOf({ lastExercise: sessionQueue.queueIndex >= sessionQueue.queueLength - 1, misses });
              const c = pickCelebration(ach, celebrateRef.current.n, celebrateRef.current.last);
              if (c) {
                celebrateRef.current = { n: celebrateRef.current.n + 1, last: c.file };
                writeDebugLog("info", "CHEER", `Celebration: ${ach} (${misses} missed) -> ${c.file}`);
                void playCelebration(c.file, coachRef.current.celebrationVolume / 100).then((ok) => { if (!ok) writeDebugLog("warning", "CHEER", `The browser didn't play ${c.file}`); });
              }
            }
          }
        }
        const cheerNow = cheerAt(now - cheerStartRef.current);
        const noGesture = noAt(now - noStartRef.current);
        const gc = guideCanvasRef.current;
        const gctx = gc?.getContext("2d") ?? null;
        const GW = 600, GH = 660;
        if (gc && (gc.width !== GW || gc.height !== GH)) { gc.width = GW; gc.height = GH; }
        gctx?.clearRect(0, 0, GW, GH);
        const guideOpts: Parameters<typeof drawExampleCard>[0] | null = gctx ? {
          ctx: gctx, W: GW, H: GH, full: true,
          // Mirrors the patient's arm during a rep (each arm on its own for both arms), else demonstrates.
          armDeg: gf.armDeg,
          armDegLeft: gf.armDegLeft,
          movement: gf.figure,
          showTargetLine: coachRef.current.showGuideTargetLine,
          character: guideFigure(coachRef.current),
          fromMoves: coachRef.current.guideFromMoves,
          targetDeg: target,
          seated: gf.seated,
          side: (reaching && currentReachRef.current ? currentReachRef.current.plan.side : (ghostPrescriptionRef.current?.side ?? "right")) as "right" | "left" | "both",
          faceLeft: gf.followFacing ? guideFacesLeftRef.current ?? undefined : undefined,
          yawDeg: guideYawRef.current,
          caption: cheerNow ? "Yay! Set complete!" : caption,
          rgb: { r: 96, g: 190, b: 250 },
          corner: config.sides.includes("right") ? "bottom-left" : "bottom-right",
          // v0.29.0 (the owner: no mouth movement while the coach guides the exercise): she talks with the voice and blinks.
          talk: mouthLevel(now),
          // v0.30.0: "no, no" (a wagging hand on the arm that isn't exercising, and a head shake), and the celebration.
          ...(noGesture.lift > 0 && !cheerNow ? { wave: { lift: noGesture.lift, swing: noGesture.swing }, waveArm: (ghostPrescriptionRef.current?.side === "right" ? "l" : "r") as "l" | "r" } : {}),
          headShake: noGesture.shake,
          cheer: cheerNow,
          blink: blinkAt(now),
        } : null;
        if (guideOpts) {
          drawExampleCard(guideOpts);
          // v0.72.0: what drew her, for the physio's replay (the mouth and blinks are worked out again there).
          const tNow = Date.now(), gt = guideTrackRef.current, seen = gestureSeenRef.current;
          gt.sample(tNow, {
            arm: guideOpts.armDeg ?? 0, armL: guideOpts.armDegLeft, movement: guideOpts.movement ?? "forward",
            target: guideOpts.targetDeg ?? 0, seated: !!guideOpts.seated, side: guideOpts.side ?? "right",
            faceLeft: guideOpts.faceLeft, yaw: guideOpts.yawDeg ?? 0, caption: guideOpts.caption ?? null, shown: true,
          });
          if (noGesture.lift > 0 && seen.no !== noStartRef.current) { seen.no = noStartRef.current; gt.gesture(Math.round(tNow - (now - noStartRef.current)), "no"); }
          if (cheerNow && seen.cheer !== cheerStartRef.current) { seen.cheer = cheerStartRef.current; gt.gesture(Math.round(tNow - (now - cheerStartRef.current)), "cheer"); }
        }
      } else { guideTrackRef.current.hide(Date.now()); dispatchGhostDraw({
        ctx,
        config,
        lms: lms as any,
        ghostT:          anim.ghostT,
        opacity:         anim.opacity,
        colorRGB:        { r, g, b },
        W, H,
        shoulderWidthPx: ghostSmoothedSW.current,
        torsoLenPx:      ghostSmoothedTorso.current,
        physioTargetDeg,
      }); }

      // ── 13. ROM score ring (top-left) ─────────────────────────────────────
      // Shown once the exercise has started: the owner relies on the percentage to see compliance at a
      // glance (v0.8.2 hid it with the guide in its own panel; restored v0.8.4), but not during the quick check (v0.25.3).
      if (!preExerciseRef.current && !(scanTimeRef.current && performance.now() - scanTimeRef.current.at < scanTimeRef.current.ms + 1200)) {
        const romPct    = score;
        const romRadius = Math.min(W, H) * 0.13;
        const romStrokeW = romRadius * 0.14;
        const romCx = romRadius + romStrokeW * 2 + 12;
        const romCy = romRadius + romStrokeW * 2 + 12;
        const isActivePhase = infPhase === "lifting" || infPhase === "holding" || infPhase === "lowering";
        const ringOpacity   = isActivePhase ? 1.0 : 0.35;
        const rRom = romPct < 0.5 ? 210 : Math.floor(210 + (63  - 210) * ((romPct - 0.5) / 0.5));
        const gRom = romPct < 0.5 ? Math.floor(100 + (185 - 100) * (romPct / 0.5)) : Math.floor(185 + (222 - 185) * ((romPct - 0.5) / 0.5));
        const bRom = romPct < 0.5 ? 34 : Math.floor(34 + (128 - 34) * ((romPct - 0.5) / 0.5));
        const ringColor = `rgba(${rRom},${gRom},${bRom},${ringOpacity})`;
        ctx.save();
        ctx.globalAlpha = ringOpacity;
        ctx.beginPath(); ctx.arc(romCx, romCy, romRadius + romStrokeW * 1.5, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(8,12,20,0.80)"; ctx.fill();
        ctx.beginPath(); ctx.arc(romCx, romCy, romRadius, 0, Math.PI * 2);
        ctx.strokeStyle = "rgba(255,255,255,0.10)"; ctx.lineWidth = romStrokeW; ctx.lineCap = "round"; ctx.stroke();
        if (romPct > 0) {
          ctx.beginPath(); ctx.arc(romCx, romCy, romRadius, -Math.PI / 2, -Math.PI / 2 + romPct * Math.PI * 2);
          ctx.strokeStyle = ringColor; ctx.lineWidth = romStrokeW; ctx.lineCap = "round"; ctx.stroke();
        }
        ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillStyle = "#ffffff";
        ctx.font = `800 ${Math.round(romRadius * 0.72)}px system-ui, sans-serif`;
        ctx.fillText(`${Math.round(romPct * 100)}`, romCx, romCy - romRadius * 0.18);
        const phaseLabel = (() => {
          if (!sessionQueue.sessionStarted) return "ROM %";
          switch (infPhase) {
            case "lifting":  return "Raise ↑";
            case "holding":  return "Hold";
            case "lowering": return "Lower ↓";
            case "ready":    return "Ready";
            case "complete": return "Done ✓";
            default:         return "ROM %";
          }
        })();
        const phaseLabelColor = (() => {
          switch (infPhase) {
            case "lifting":  return `rgba(124,198,255,${ringOpacity})`;
            case "holding":  return `rgba(74,222,128,${ringOpacity})`;
            case "lowering": return `rgba(251,191,36,${ringOpacity})`;
            case "ready":    return `rgba(155,231,176,${ringOpacity})`;
            case "complete": return `rgba(74,222,128,${ringOpacity})`;
            default:         return `rgba(255,255,255,0.55)`;
          }
        })();
        ctx.fillStyle = phaseLabelColor;
        ctx.font = `700 ${Math.round(romRadius * 0.28)}px system-ui, sans-serif`;
        ctx.fillText(phaseLabel, romCx, romCy + romRadius * 0.42);
        ctx.restore();
      }

      // ── 14. Hold countdown ring (bottom-right; v0.36.0, the owner: top-right it was hidden under the rep count) ──
      if (anim.isHolding) {
        const pct       = Math.min(1, anim.holdElapsedMs / holdTotal);
        const remaining = Math.max(0, Math.ceil((holdTotal - anim.holdElapsedMs) / 1000));
        const radius    = Math.min(W, H) * 0.13;
        const strokeW   = radius * 0.14;
        const cx = W - radius - strokeW * 2 - 12;
        const cy = H - radius - strokeW * 2 - 12;
        ctx.beginPath(); ctx.arc(cx, cy, radius + strokeW * 1.5, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(8,12,20,0.80)"; ctx.fill();
        ctx.beginPath(); ctx.arc(cx, cy, radius, 0, Math.PI * 2);
        ctx.strokeStyle = "rgba(255,255,255,0.10)"; ctx.lineWidth = strokeW; ctx.lineCap = "round"; ctx.stroke();
        ctx.beginPath(); ctx.arc(cx, cy, radius, -Math.PI / 2, -Math.PI / 2 + pct * Math.PI * 2);
        ctx.strokeStyle = "#4ade80"; ctx.lineWidth = strokeW; ctx.lineCap = "round"; ctx.stroke();
        ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillStyle = "#ffffff";
        ctx.font = `800 ${Math.round(radius * 0.85)}px system-ui, sans-serif`;
        ctx.fillText(String(remaining), cx, cy - radius * 0.08);
        ctx.fillStyle = "rgba(255,255,255,0.55)";
        ctx.font = `600 ${Math.round(radius * 0.28)}px system-ui, sans-serif`;
        ctx.fillText("HOLD", cx, cy + radius * 0.45);
      }

      // ── 15. Live skeleton overlay ─────────────────────────────────────────
      drawLive(ctx, lms, W, H, score);

      ghostAnimRef.current = requestAnimationFrame(tick);
    }

    ghostAnimRef.current = requestAnimationFrame(tick);
  }

  // v0.53.2 (run A-27B2B914): the camera's watchdog. The picture went black mid-session; now it reconnects, Leena says
  // what is happening, and a camera that can't be brought back pauses the session (Save and finish later) instead of
  // leaving it sitting with the timer running.
  function handleCameraEvent(e: { kind: "reconnect" | "back" | "lost" | "failed"; why: string; attempt?: number }) {
    const live = sessionQueue.sessionStarted && !flowRef.current.over;
    writeDebugLog(e.kind === "back" ? "success" : e.kind === "reconnect" ? "warning" : "error", "CAMERA",
      e.kind === "reconnect" ? `Picture stalled (${e.why}): reconnecting, try ${e.attempt}`
        : e.kind === "back" ? "Picture back" : e.kind === "failed" ? `Reconnect failed (${e.why})` : `Camera lost (${e.why})`);
    if (!live) return;
    if (e.kind === "reconnect" && e.attempt === 1) voice.say({ source: "system", text: CAMERA_STALLED_LINE });
    else if (e.kind === "back") voice.say({ source: "system", text: CAMERA_BACK_LINE });
    else if (e.kind === "lost") {
      voice.say({ source: "system", text: CAMERA_LOST_LINE });
      void endSession(true, { status: "paused", reason: "camera_lost" });
    }
  }

  function handleCameraStop() {
    writeDebugLog("info", "CAMERA", "Camera stopped");
    inferenceLoop.stopLoop();
    cancelAnimationFrame(ghostAnimRef.current);
    ghostLastFrameRef.current = null;
    ghostFrameInitRef.current = false;
    sessionQueue.endSession();
    framingIntelligence.reset("Camera is off.");
    coachingBrain.reset();
    setGhostScore(0); setGhostHoldMs(0);
    setIsPaused(false); setPauseInfo(null);
    videoElementRef.current = null;
    // Flush debug log on every camera stop — catches navigate-away and manual end
    flushDebugLogToSupabase("session_end");
  }

  function pauseSession(why: "tab" | "button" = "button") {
    if (!sessionQueue.sessionStarted || isPaused) return;
    setIsPaused(true);
    setPauseInfo({ why, at: Date.now() });
    flowRef.current.setPhase("paused");
    inferenceLoop.stopLoop();
    cancelAnimationFrame(ghostAnimRef.current);
    voice.setStage("paused");
    coachingBrain.setVoiceEnabled(false);
    framingIntelligence.cancelPendingEval();
    flushDebugLogToSupabase("pause");
    writeDebugLog("info", "SESSION", `Paused (${why === "tab" ? "the window went into the background" : "the Pause button"})`);
  }

  function resumeSession() {
    if (!isPaused) return;
    const video = videoElementRef.current;
    if (!video) { writeDebugLog("error", "SESSION", "Resume failed — no video element"); return; }
    setIsPaused(false);
    const was = pauseInfo;
    setPauseInfo(null);
    flowRef.current.setPhase("running");
    resumingRef.current = true;
    // v0.104.3: they may have moved while paused (run A-84145236: closer, then paused, then coached as if placed).
    framingIntelligence.recheckPlacement("resumed after a pause");
    voice.setStage("positioning");
    voice.say({ source: "system", key: "resumed", interrupt: true,
      text: was?.why === "tab"
        ? "I paused while the window was in the background. Welcome back. Let me check I can still see you properly before we carry on."
        : "Welcome back. Let me check I can still see you properly before we carry on." });
    lastSeenMsRef.current = Date.now();
    presenceRef.current.reset(Date.now());
    coachingBrain.setVoiceEnabled(voiceOn);
    inferenceLoop.setRecording(!!prescriptionId && coachRef.current.recordSessions,
      { sessionId: prescriptionId ?? null, index: () => sessionQueue.getActiveQueueIndex?.() ?? 0 });
    inferenceLoop.setMultiPerson(coachRef.current.multiPerson);
    inferenceLoop.setSeeTune({ tipAfterMs: coachRef.current.seeTipAfterSeconds * 1000, maxTips: coachRef.current.seeMaxTips, skipAfterMs: coachRef.current.seeSkipAfterSeconds * 1000 });
    inferenceLoop.setNoCountTune({ tipMisses: coachRef.current.noCountTipMisses, skipMisses: coachRef.current.noCountSkipMisses, skipOpenMs: coachRef.current.noCountSkipSeconds * 1000, hardMisses: coachRef.current.noCountHardMisses });
    inferenceLoop.startLoop(video, sessionQueue.getActivePrescription, handleExerciseComplete, stableCoachingCallbacks, framingCallbacks, readinessEvaluator);
    startGhostLoop();
    writeDebugLog("info", "SESSION", "Resumed");
  }

  async function endSession(partial = false, mode: { status: "paused" | "completed"; reason?: string } = { status: "paused", reason: "ended" }) {
    sendRecordings(); // an exercise cut off part way is recorded too
    therapyFinishRef.current("session ended");
    endModeRef.current = mode;
    setEndDialog(false);
    setEndingUi(true);
    setPauseInfo(null);
    setAway({ kind: "present" });
    if (capture) {
      // A capture keeps no session results (it isn't therapy): its recording, then the operator's check.
      finishCaptureVideo(null);
      writeDebugLog("info", "CAPTURE", `Finished at attempt ${captureStep} of ${capturePlan.length}`);
      postProgress("completed", doneIdxRef.current);
      flushDebugLogToSupabase("session_end");
      setCaptureCheck(true);
      cameraRef.current?.stopCamera();
      return;
    }
    if (partial && sessionQueue.sessionStarted) {
      // v0.45.1 (run A-F5D18BAB): the session goes quiet and stops watching the moment it is ended. Writing the
      // results waits for the AI's summary (12 s in that run), and meanwhile the camera, the walk-away watcher and the
      // positioning voice ran on: "I can't see you. Your session is paused", then "Welcome back. Let's carry on."
      closePlaybook(mode.status);
      flowRef.current.end(`${mode.status}${mode.reason ? `, ${mode.reason}` : ""}`);
      voice.stopAll("session ended");
      voice.setStage("done");
      inferenceLoop.stopLoop(); // no more reps or positioning; the camera itself stops after the save (it clears the queue the results read)
      { const h = inferenceLoop.healthLine(); if (h) writeDebugLog("info", "HEALTH", h); }
      writeDebugLog("info", "SESSION", `Ended (${mode.status}${mode.reason ? `, ${mode.reason}` : ""}): saving`);
      planTrackRef.current.finish(Date.now(), "stopped");
      await writeSessionResults(true);
      flowRef.current.finish("saved");
      flushDebugLogToSupabase("session_end");
    }
    cameraRef.current?.stopCamera();
  }

  pauseRef.current = pauseSession;
  endRef.current = (partial, mode) => { void endSession(partial, mode); };

  function resetSession() {
    sessionQueue.resetSession();
    inferenceLoop.resetTrackingState();
    coachingBrain.reset();
    framingIntelligence.reset(sessionQueue.sessionStarted ? "Position yourself in view." : "Camera is off.");
    writeDebugLog("info", "SESSION", "Reset");
  }

  function toggleSessionSelection(sessionId: string) {
    if (sessionQueue.sessionStarted || inferenceLoop.engineStatus === "loading" || inferenceLoop.engineStatus === "running") return;
    setSelectedSessionIds((current) => {
      if (current.includes(sessionId)) {
        const next = current.filter((id) => id !== sessionId);
        return next.length > 0 ? next : current;
      }
      return [...current, sessionId];
    });
  }

  // ============================================================
  // DERIVED
  // ============================================================

  // Before Begin Session, with a protocol loaded: a welcome screen (the plan
  // on the left, what to do and a big Begin button on the camera) instead of
  // "Camera is off" and "No active exercise" (the owner's report, v0.6.1).
  const welcomeOnScreen = !sessionQueue.sessionStarted && combinedQueue.length > 0;
  const canBegin = combinedQueue.length > 0 && inferenceLoop.engineStatus !== "running" && inferenceLoop.engineStatus !== "loading";
  const currentPrescription = sessionQueue.currentPrescription;
  // This exercise's tolerances: the patient's (set when assigned), else the
  // clinic's Coach Lab defaults. Applied whenever the exercise changes.
  // v0.77.0: they go on the exercise itself (`form`), with the references learned this session; see applyForms.
  useEffect(() => { applyForms(); }, [combinedQueue, coach]); // eslint-disable-line react-hooks/exhaustive-deps
  const currentQueueItem = sessionQueue.currentQueueItem;
  const { framingPanelState } = framingIntelligence;
  const { panelState: coachingPanelState } = coachingBrain;

    const holdLine = currentPrescription?.hold.required
    ? " Hold each rep for " + Math.round((currentPrescription.hold.durationMs ?? 0) / 1000) + "s."
    : "";
  // ── What the camera panel shows (one thing at a time) ─────────────────
  // Positioning: until the patient is placed and still, before the first rep.
  // v0.36.0 (the owner: when the camera came on, Leena vanished and the exercise's name showed): from the moment the
  // camera starts, Leena's positioning panel shows, "Turning on your camera…" until the first frame is read.
  const startingGuide: PositionGuide | null = sessionPhase === "framing" && !framingIntelligence.positionGuide
    ? { state: "adjusting", issue: { id: "looking", say: "Turning on your camera…", retry: "", arrow: null }, progress: 0,
        silhouette: null, looking: true, setupLine: "", videoWidth: 1280, videoHeight: 720 }
    : null;
  const shownGuide = framingIntelligence.positionGuide ?? startingGuide;
  const positioningOnScreen =
    !!shownGuide &&
    shownGuide.state !== "locked" &&
    (sessionPhase === "framing" || sessionPhase === "running") &&
    // v0.53.2 (run A-27B2B914): not only before the first rep. Placed again mid-exercise (stood up, walked off), Leena
    // asked to fit inside the outline and none was drawn. And never while the session ends: pressing End reset the
    // rep count to 0 and the "step into view" panel flashed up.
    !endingUi;
  // The exercise layer (skeleton, ghost demo): only once running and placed.
  // v0.25.3: the feedback question hides the exercise layer (skeleton, guide marks, score ring) and the rep count.
  const exerciseOnScreen = sessionPhase === "running" && !positioningOnScreen && !feedbackAsk;

  const instructionBody = currentPrescription
    ? getExerciseRequirement(currentPrescription.id) + " Target: " + currentPrescription.repTarget + " rep(s)." + holdLine
    : "Choose a session and begin when ready.";

  // ============================================================
  // RENDER
  // ============================================================

  return (
    <div style={{ marginTop: 12, fontFamily: "system-ui, sans-serif" }}>

      {/* ── ROW 1: HEADER ──
          Only what isn't on the screen below (the owner, v0.6.4): the logo, the
          assignment and build (small, for tests and logs), the AI status light,
          voice on/off, a sound test, and the session controls once running.
          The plan, patient and Begin button are in the panels. */}
      <header style={{
        background: "#141A2E",
        borderRadius: 14,
        padding: isMobile ? "10px 12px" : "10px 18px",
        border: "1px solid rgba(255,255,255,0.06)",
        marginBottom: 12,
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        flexWrap: "wrap",
        gap: 12,
      }}>
        {/* Left: logo, then the assignment and build in small type */}
        <div style={{ display: "flex", alignItems: "center", gap: 14, minWidth: 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
            <div style={{
              width: 32, height: 32, borderRadius: 8, flexShrink: 0,
              background: "linear-gradient(135deg, #6C63FF 0%, #4A90D9 60%, #00C2C7 100%)",
              display: "flex", alignItems: "center", justifyContent: "center",
            }}>
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <path d="M9 2L4 9H8L7 14L12 7H8L9 2Z" fill="white" strokeLinejoin="round"/>
              </svg>
            </div>
            <div style={{ fontSize: 18, fontWeight: 800, color: "white", letterSpacing: -0.4 }}>
              Reha<span style={{ color: "#4FB6E0" }}>bly</span>
            </div>
          </div>
          {!isMobile && (
            <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 11, fontFamily: "monospace", color: "#6B7598" }}>
              {prescriptionId && (
                <button
                  title="Assignment ID: click to copy the full ID"
                  onClick={() => copyToClipboard(prescriptionId)}
                  style={{ font: "inherit", color: "inherit", background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.07)", borderRadius: 6, padding: "3px 8px", cursor: "pointer" }}
                >
                  {assignmentCode(prescriptionId)}
                </button>
              )}
              <span>{versionLabel()}</span>
            </div>
          )}
        </div>

        {/* Right: status and controls */}
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          {/* AI status light: green (steady glow) connected, red blinking not
              connected, amber checking. Click to check again. */}
          {(() => {
            const st = aiEngineStatus;
            const led = st === "ok" ? "#3FB950" : st === "error" ? "#F85149" : st === "checking" ? "#F0B429" : "#6B7598";
            const label = st === "ok" ? "AI connected" : st === "error" ? "AI offline" : st === "checking" ? "Checking AI…" : "AI not checked";
            return (
              <button
                onClick={() => checkAiEngine(false)}
                title={`${label}. Click to check again.${st === "error" ? " Coaching still works with built-in phrases." : ""}`}
                aria-label={`${label}. Check again`}
                style={{
                  display: "flex", alignItems: "center", gap: 8, height: 36, padding: "0 12px",
                  background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.08)", borderRadius: 18,
                  color: "#C9D2EE", fontSize: 13, fontWeight: 600, cursor: "pointer",
                }}
              >
                <span aria-hidden="true" style={{
                  width: 10, height: 10, borderRadius: 5, background: led,
                  boxShadow: st === "ok" || st === "error" ? `0 0 8px ${led}` : "none",
                  animation: st === "error" ? "ledBlink 1s ease-in-out infinite" : st === "ok" ? "ledGlow 2.4s ease-in-out infinite" : st === "checking" ? "pulse 1s infinite" : "none",
                }} />
                AI
              </button>
            );
          })()}

          {/* Voice on / off */}
          <button
            onClick={handleVoiceToggle}
            aria-pressed={voiceOn}
            title={voiceOn ? "Voice coaching is on. Click to mute." : "Voice coaching is muted. Click to turn it on."}
            style={{
              display: "flex", alignItems: "center", gap: 8, height: 36, padding: "0 12px",
              background: voiceOn ? "rgba(63,185,80,0.12)" : "rgba(255,255,255,0.04)",
              border: `1px solid ${voiceOn ? "rgba(63,185,80,0.35)" : "rgba(255,255,255,0.08)"}`, borderRadius: 18,
              color: voiceOn ? "#9be7b0" : "#AEB8D6", fontSize: 13, fontWeight: 600, cursor: "pointer",
            }}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M11 5L6 9H2v6h4l5 4V5z" />
              {voiceOn ? <path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14" /> : <path d="M23 9l-6 6M17 9l6 6" />}
            </svg>
            {voiceOn ? "Voice on" : "Muted"}
          </button>

          {/* Sound test: says one line through the same voice */}
          <button
            onClick={() => {
              primeAudio();
              voice.say({ source: "test", text: voiceOn ? "Hello, I'm your coach. If you can hear me, your sound is working." : "Voice is muted. Turn the voice on to hear me." });
              writeDebugLog("info", "VOICE", "Sound test");
            }}
            title="Play a short line to check your speakers"
            style={{
              height: 36, padding: "0 12px", background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.08)",
              borderRadius: 18, color: "#C9D2EE", fontSize: 13, fontWeight: 600, cursor: "pointer",
            }}
          >
            Test sound
          </button>

          {/* In session: time, pause / resume, end, restart */}
          {sessionQueue.sessionStarted && (
            <>
              <span aria-hidden="true" style={{ width: 1, height: 24, background: "rgba(255,255,255,0.1)", margin: "0 4px" }} />
              <div style={{
                display: "flex", alignItems: "center", gap: 8, height: 36, padding: "0 14px", borderRadius: 18,
                background: isPaused ? "rgba(240,180,41,0.1)" : "rgba(63,185,80,0.1)",
              }}>
                <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: 4, background: isPaused ? "#F0B429" : "#3FB950", animation: isPaused ? "none" : "pulse 2s infinite" }} />
                <span style={{ fontSize: 13, fontWeight: 700, color: isPaused ? "#ffcc80" : "#9be7b0" }}>{isPaused ? "Paused" : "In session"}</span>
                <span style={{ fontSize: 15, fontWeight: 800, fontFamily: "monospace", color: "white", letterSpacing: 1 }}>{sessionTimer}</span>
              </div>
              {isPaused ? (
                <button onClick={resumeSession} style={{
                  height: 36, padding: "0 16px", borderRadius: 18, border: "none", cursor: "pointer",
                  background: "#3FB950", color: "#08240F", fontSize: 13, fontWeight: 800,
                }}>Resume</button>
              ) : (
                <button onClick={() => pauseSession("button")} style={{
                  height: 36, padding: "0 16px", borderRadius: 18, cursor: "pointer",
                  background: "rgba(240,180,41,0.12)", color: "#ffcc80", border: "1px solid rgba(240,180,41,0.3)", fontSize: 13, fontWeight: 700,
                }}>Pause</button>
              )}
              <button onClick={() => { writeDebugLog("info", "SESSION", "End tapped: the end dialog opened"); setEndDialog(true); }} style={{
                height: 36, padding: "0 16px", borderRadius: 18, cursor: "pointer",
                background: "rgba(255,255,255,0.06)", color: "#EEF2FF", border: "1px solid rgba(255,255,255,0.1)", fontSize: 13, fontWeight: 700,
              }}>End session</button>
              <button onClick={resetSession} title="Start this session again from the beginning" style={{
                height: 36, padding: "0 10px", borderRadius: 18, cursor: "pointer",
                background: "transparent", color: "#8892B4", border: "none", fontSize: 13,
              }}>Restart</button>
            </>
          )}
        </div>
      </header>

      {/* ── ROW 2: THE EXERCISE SCREEN (read from 2-3 m) ──
          The guide in its own panel on the left, the camera large on the
          right (the owner's request: at home, once placed far enough back to
          be measured, patients could not see the small camera view). The
          coaching, Camera Sees, session details and logs stay underneath for
          now (the owner, 2026-11-26). */}
      <div style={{
        display: "grid",
        // v0.33.0 (the owner: "the coach and camera more dominant, fitting the screen"): side by side, the camera
        // column is as wide as the screen's height allows for its 16:10 picture (v0.36.0, the owner's photos: capped at 58%
        // of the width it left a third of the screen empty below; now the screen's height decides, leaving the coach at
        // least ~460 px), and
        // the coach takes the rest; with the details hidden the two fill the screen.
        // v0.42.3 (the owner's photos): while recording, the Record new bar is fixed at the bottom; the row leaves room for it
        // (CAPTURE_BAR_PX) instead of running under it and hiding the bottom of Leena's panel.
        gridTemplateColumns: isMobile || isPortrait ? "1fr" : `minmax(440px, 1fr) minmax(0, min(calc((100dvh - ${118 + (capture && !captureCheck ? CAPTURE_BAR_PX : 0)}px) * 1.6), calc(100vw - 500px)))`,
        gap: 16,
        alignItems: "stretch",
        marginBottom: capture && !captureCheck ? CAPTURE_BAR_PX + 16 : 16,
      }}>

        {/* LEFT: the guide */}
        <section aria-label="Your guide" style={{
          position: "relative",
          background: "#141A2E", borderRadius: 16, border: "1px solid rgba(255,255,255,0.06)",
          padding: 12, display: "flex", flexDirection: "column", justifyContent: "center", minHeight: isMobile || isPortrait ? 0 : 360,
        }}>
          {/* v0.82.0: after a possible fall, the coach asks if they're all right. */}
          {fallRaise !== null && <FallCheckCard raise={fallRaise} isMobile={isMobile} onOkay={() => { fallClickRef.current = true; }} />}
          {/* v0.83.0: arms crossed: the coach asks if they want to stop (under the fall check if both are open). */}
          {stopConfirm !== null && fallRaise === null && <StopCheckCard confirm={stopConfirm} isMobile={isMobile} onAnswer={(c) => { stopClickRef.current = c; }} />}
          {/* v0.104.3: paused (the button, or the window in the background): why, for how long, and Resume. */}
          {isPaused && pauseInfo && (() => {
            void pauseTick;
            const sec = Math.max(0, Math.floor((Date.now() - pauseInfo.at) / 1000));
            return (
              <div role="alert" style={{
                position: "absolute", inset: 0, zIndex: 6, borderRadius: 16, background: "#141A2E",
                display: "flex", flexDirection: "column", justifyContent: "center", gap: isMobile ? 12 : 20, padding: isMobile ? 16 : 28,
              }}>
                <div style={{ fontSize: isMobile ? 13 : 16, fontWeight: 700, letterSpacing: "0.08em", color: "#9DB8FF" }}>SESSION PAUSED</div>
                <div style={{ background: "#F0B429", color: "#1A1200", borderRadius: 20, padding: isMobile ? "14px 16px" : "22px 24px" }}>
                  <div style={{ fontSize: isMobile ? 22 : "clamp(26px, 2.4vw, 38px)", fontWeight: 800, lineHeight: 1.15 }}>
                    {pauseInfo.why === "tab" ? "I paused because this window went into the background." : "You paused the session."}
                  </div>
                  <div style={{ marginTop: 8, fontSize: isMobile ? 18 : 24, fontWeight: 700, fontFamily: "monospace" }}>
                    Paused for {Math.floor(sec / 60)}:{String(sec % 60).padStart(2, "0")}
                  </div>
                </div>
                <div style={{ fontSize: isMobile ? 17 : 22, color: "#C9D2EE", lineHeight: 1.35 }}>
                  Nothing is counted while paused. When you resume, I&apos;ll check I can still see you properly first.
                </div>
                <button onClick={resumeSession} style={{
                  alignSelf: "flex-start", background: "#3FB950", color: "#08240F", border: "none", borderRadius: 16,
                  padding: isMobile ? "14px 28px" : "18px 40px", fontSize: isMobile ? 20 : 28, fontWeight: 800, cursor: "pointer",
                }}>Resume</button>
              </div>
            );
          })()}
          {/* Walked away: the coach says so, counts down, and offers "I'm back". */}
          {(away.kind === "paused" || away.kind === "countdown") && (
            <div role="alert" style={{
              position: "absolute", inset: 0, zIndex: 5, borderRadius: 16, background: "#141A2E",
              display: "flex", flexDirection: "column", justifyContent: "center", gap: isMobile ? 12 : 20, padding: isMobile ? 16 : 28,
            }}>
              <div style={{ fontSize: isMobile ? 13 : 16, fontWeight: 700, letterSpacing: "0.08em", color: "#9DB8FF" }}>YOUR COACH</div>
              <div style={{ background: away.kind === "countdown" ? "#F0B429" : "#58a6ff", color: away.kind === "countdown" ? "#1A1200" : "#04162E", borderRadius: 20, padding: isMobile ? "14px 16px" : "22px 24px" }}>
                <div style={{ fontSize: isMobile ? 22 : "clamp(26px, 2.4vw, 38px)", fontWeight: 800, lineHeight: 1.15 }}>
                  {away.kind === "countdown" ? `Saving and closing in ${away.secondsLeft}…` : "I can't see you. Your session is paused."}
                </div>
              </div>
              <div style={{ fontSize: isMobile ? 17 : 22, color: "#C9D2EE", lineHeight: 1.35 }}>
                Step back in front of the camera to carry on.{away.kind === "countdown" ? " Your progress will be saved, and you can finish later today." : ""}
              </div>
              <button onClick={imBack} style={{
                alignSelf: "flex-start", background: "#3FB950", color: "#08240F", border: "none", borderRadius: 16,
                padding: isMobile ? "12px 24px" : "16px 34px", fontSize: isMobile ? 18 : 24, fontWeight: 800, cursor: "pointer",
              }}>
                I'm back
              </button>
            </div>
          )}
          {/* Side by side, the panel takes the camera's height (its content sits
              in a box that doesn't stretch the row, and scrolls if it must);
              stacked, it flows. */}
          <div style={stacked ? { display: "flex", flexDirection: "column", gap: 0 } : {
            // One scroll, thin, only if it must ("safe": tall content starts at the top
            // instead of being cut off above it). The plan list no longer scrolls on its
            // own inside it (the owner: scroll bars within scroll bars, v0.18.0).
            position: "absolute", inset: 12, display: "flex", flexDirection: "column", justifyContent: "safe center", overflowY: "auto",
            scrollbarWidth: "thin", scrollbarColor: "#3A4466 transparent", // v0.33.1: no bright white bar
          }}>
          {/* Where the patient is in the protocol (any number of exercises). */}
          {sessionQueue.sessionStarted && fullQueue.length > 0 && (() => {
            const qi = Math.min(fullIndexOf(sessionQueue.queueIndex), fullQueue.length - 1);
            const nextRun = combinedQueue[sessionQueue.queueIndex + 1];
            const next = nextRun ?? null;
            const nm = (it: typeof combinedQueue[number]) => (it.prescription as any)?.clinicalName ?? it.displayName;
            return (
              <div style={{ padding: isMobile ? "4px 8px 8px" : "4px 16px 12px", display: "flex", flexDirection: "column", gap: 8 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 12 }}>
                  <span style={{ fontSize: isMobile ? 12 : 14, fontWeight: 700, letterSpacing: "0.08em", color: "#AEB8D6", whiteSpace: "nowrap" }}>
                    EXERCISE {qi + 1} OF {fullQueue.length}
                  </span>
                  {next && <span style={{ fontSize: isMobile ? 12 : 14, color: "#8892B4", textAlign: "right" }}>Next: {nm(next)}</span>}
                </div>
                <div role="img" aria-label={`Exercise ${qi + 1} of ${fullQueue.length}`} style={{ display: "flex", gap: 4 }}>
                  {fullQueue.map((it, i) => (
                    <span key={`${it.id}-${i}`} title={nm(it)} style={{
                      flex: 1, height: 6, borderRadius: 3,
                      background: doneIdx.includes(i) ? "#3FB950" : i === qi ? "#9DB8FF" : "#2A3352",
                    }} />
                  ))}
                </div>
              </div>
            );
          })()}
          <canvas
            ref={guideCanvasRef}
            width={600} height={660}
            aria-label="Your guide showing the movement"
            style={{
              width: "100%", height: stacked ? "34vh" : "auto", flex: stacked ? undefined : "1 1 0", minHeight: 0,
              objectFit: "contain", display: guideInPanel && exerciseOnScreen ? "block" : "none",
            }}
          />
          {welcomeOnScreen && (
            <div style={{ padding: isMobile ? 8 : 16, display: "flex", flexDirection: "column", gap: 14 }}>
              <div style={{ fontSize: isMobile ? 13 : 16, fontWeight: 700, letterSpacing: "0.08em", color: "#9DB8FF" }}>
                {patientName ? `GOOD ${new Date().getHours() < 12 ? "MORNING" : new Date().getHours() < 17 ? "AFTERNOON" : "EVENING"}, ${patientName.split(" ")[0].toUpperCase()}` : "WELCOME"}
              </div>
              <div style={{ fontSize: isMobile ? 24 : 34, fontWeight: 800, lineHeight: 1.15, color: "white" }}>
                {resume.resumable ? "Welcome back" : (sessionTitle ?? "Today's exercises")}
              </div>
              <div style={{ fontSize: isMobile ? 14 : 17, fontWeight: 700, color: resume.resumable ? "#9be7b0" : "#AEB8D6" }}>
                {resume.resumable
                  ? `You finished ${resume.done.length} of ${fullQueue.length} exercise${fullQueue.length !== 1 ? "s" : ""} ${resume.stoppedAt ? whenWords(resume.stoppedAt, new Date()) : "earlier"}. Continue where you left off, or start over.`
                  : `${combinedQueue.length === 1 ? "1 exercise" : `${combinedQueue.length} exercises`} · ${formatDurationRange(combinedDurationSeconds)}`}
              </div>
              <ol style={{
                margin: 0, padding: "0 4px 0 0", listStyle: "none", display: "flex", flexDirection: "column",
                gap: combinedQueue.length > 4 ? 8 : 12,
              }}>
                {fullQueue.map((item, i) => {
                  const p = item.prescription as any;
                  const target = p.romTargetDegrees ?? p.targetThreshold ?? null;
                  const wasDone = resume.resumable && resume.done.includes(i);
                  const hold = p.hold?.required && p.hold?.durationMs ? Math.round(p.hold.durationMs / 1000) : null;
                  return (
                    <li key={`${item.id}-${i}`} style={{ display: "flex", gap: 14, alignItems: "flex-start" }}>
                      <span aria-label={wasDone ? "done" : undefined} style={{ flexShrink: 0, width: 36, height: 36, borderRadius: 18, background: wasDone ? "#3FB950" : "#2A3352", color: wasDone ? "#08240F" : "#C9D2EE", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 800, fontSize: 18 }}>{wasDone ? "✓" : i + 1}</span>
                      <span style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                        <span style={{ fontSize: isMobile ? 17 : fullQueue.length > 4 ? 19 : 22, fontWeight: 700, color: "white" }}>{p.clinicalName ?? item.displayName}</span>
                        <span style={{ fontSize: isMobile ? 14 : fullQueue.length > 4 ? 16 : 18, color: "#AEB8D6" }}>
                          {[`${p.repTarget} reps`, hold ? `hold ${hold} s` : null, targetPhrase(p.target?.metric, target)].filter(Boolean).join(" · ")}
                        </span>
                      </span>
                    </li>
                  );
                })}
              </ol>
            </div>
          )}
          {/* The coach, while the patient gets into place: the ONE instruction
              (big, coloured by state), the setup line, a checklist of what is
              already right, and what comes next. The camera keeps only the
              outline and an arrow (the owner's request: the same words were
              shown in three places). */}
          {/* The coach greets the patient (it is the coach speaking, so it is
              shown here, not on the camera), then confirms they are placed. */}
          {!welcomeOnScreen && sessionPhase === "greeting" && (
            // v0.27.0 (the owner's request): Leena greets the patient, waves and talks; a sentence at a time
            // under her, not the whole paragraph.
            // v0.42.1 (the owner's photo): it takes the room left under the "EXERCISE 1 OF n" bar, not 100% of the panel
            // on top of it, which overflowed and cut her speech bubble off at the bottom.
            <div style={{ padding: isMobile ? 8 : 16, flex: stacked ? undefined : "1 1 0", minHeight: 0, boxSizing: "border-box" as const, display: "flex", flexDirection: "column" }}>
              <CoachAvatar
                text={greetingCaption ?? openerLine}
                isMobile={isMobile}
                footer={(welcomeLine(patientHistory) || previousSession) ? (
                  <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 4 }}>
                    {welcomeLine(patientHistory) && (
                      <div style={{ fontSize: isMobile ? 16 : 20, color: "#FFD27A", fontWeight: 700 }}>{welcomeLine(patientHistory)}</div>
                    )}
                    {previousSession && (
                      <div style={{ fontSize: isMobile ? 14 : 17, color: "#AEB8D6" }}>Last time: {previousSession.sessionTitle}</div>
                    )}
                  </div>
                ) : undefined}
              />
            </div>
          )}
          {!welcomeOnScreen && sessionPhase === "confirmed" && (
            <div style={{ padding: isMobile ? 8 : 16, flex: stacked ? undefined : "1 1 0", minHeight: 0, boxSizing: "border-box" as const, display: "flex", flexDirection: "column" }}>
              <CoachAvatar
                text="Perfect, I can see you clearly. Let's begin."
                isMobile={isMobile}
                footer={<div style={{ background: "#3FB950", color: "#08240F", borderRadius: 999, padding: "8px 18px", fontSize: isMobile ? 16 : 20, fontWeight: 800 }}>✓ You're in place</div>}
              />
            </div>
          )}
          {!welcomeOnScreen && positioningOnScreen && shownGuide && (() => {
            const g = shownGuide;
            const col = POSITION_COLOR[g.state];
            const ink = g.state === "adjusting" ? "#1A1200" : "#08240F";
            const arrow = g.issue?.arrow ?? null;
            const steps = positioningSteps(g.issue?.id ?? null, g.state === "locked");
            const first = combinedQueue[sessionQueue.queueIndex] ?? combinedQueue[0];
            return (
              <div style={{ padding: isMobile ? 8 : "8px 16px", display: "flex", flexDirection: "column", gap: isMobile ? 10 : 14 }}>
                <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                  <div style={{ fontSize: isMobile ? 13 : 16, fontWeight: 700, letterSpacing: "0.08em", color: "#9DB8FF" }}>
                    {COACH_NAME.toUpperCase()} · FIRST, LET ME SEE YOU PROPERLY
                  </div>
                  {/* v0.34.0 (the owner): she says why this step comes first. */}
                  <div style={{ fontSize: isMobile ? 14 : 17, color: "#AEB8D6", lineHeight: 1.35 }}>
                    I need to see you clearly to guide you through each exercise.
                  </div>
                </div>
                {/* v0.28.6 (the owner's request): Leena guides the placement. She stands beside a speech bubble with the one
                    instruction (coloured by state, as the box was), points toward the camera picture when the
                    instruction changes, waves when the patient is in place, and talks with the voice. */}
                {/* v0.33.1 (the owner: Leena and the bubble were squished side by side): on a wide screen she stands above
                    the bubble, which takes the panel's full width, its tail pointing up at her. */}
                <div style={{ display: "flex", flexDirection: stacked ? "row" : "column", alignItems: stacked ? "center" : "stretch", gap: isMobile ? 8 : 6 }}>
                  <LeenaCanvas
                    pointKey={g.state === "locked" ? undefined : (g.issue?.id ?? g.state)}
                    waveKey={g.state === "locked" ? "placed" : "positioning"}
                    seated={!!g.coachSeated} fullBody={!stacked} raiseHand={!!g.raise}
                    style={stacked
                      ? { width: 120, aspectRatio: "1 / 1", flexShrink: 0 }
                      // v0.36.0 (the owner: she got so small it was hard to see her): one steady, larger size.
                      : { alignSelf: "center", height: "clamp(200px, 36vh, 420px)", aspectRatio: "1 / 1", flexShrink: 0 }} />
                  <div aria-live="polite" style={{
                    position: "relative", flex: stacked ? 1 : "0 0 auto", minWidth: 0,
                    background: col, color: ink, borderRadius: 20, padding: isMobile ? "12px 14px" : "18px 20px",
                    display: "flex", alignItems: "center", gap: 14, boxShadow: "0 6px 24px rgba(0,0,0,0.25)",
                  }}>
                    {/* The bubble's tail, toward Leena (beside her on a phone, above her otherwise). */}
                    {stacked ? (
                      <span aria-hidden="true" style={{ position: "absolute", left: -12, top: "50%", marginTop: -12, width: 0, height: 0,
                        borderTop: "12px solid transparent", borderBottom: "12px solid transparent", borderRight: `14px solid ${col}` }} />
                    ) : (
                      <span aria-hidden="true" style={{ position: "absolute", top: -13, left: "50%", marginLeft: -13, width: 0, height: 0,
                        borderLeft: "13px solid transparent", borderRight: "13px solid transparent", borderBottom: `14px solid ${col}` }} />
                    )}
                    {arrow && (
                      <span aria-hidden="true" style={{
                        flexShrink: 0, width: isMobile ? 40 : 56, height: isMobile ? 40 : 56, borderRadius: 40,
                        background: "rgba(0,0,0,0.14)", display: "flex", alignItems: "center", justifyContent: "center",
                        fontSize: isMobile ? 22 : 32,
                      }}>{POSITION_ICON[arrow]}</span>
                    )}
                    <span style={{ display: "flex", flexDirection: "column", gap: 10, minWidth: 0, flex: 1 }}>
                      <span style={{ fontSize: isMobile ? 19 : "clamp(20px, 1.7vw, 30px)", fontWeight: 800, lineHeight: 1.2 }}>
                        {g.issue?.say ?? (g.state === "locked" ? "Perfect. Stay just like that." : "Fit yourself inside the outline.")}
                      </span>
                      {g.state === "hold_still" && (
                        <span style={{ height: 10, borderRadius: 5, background: "rgba(0,0,0,0.18)", overflow: "hidden" }}>
                          <span style={{ display: "block", height: "100%", width: `${Math.round(g.progress * 100)}%`, background: ink, transition: "width 0.3s linear" }} />
                        </span>
                      )}
                    </span>
                  </div>
                </div>
                {/* v0.32.0: the set-up line only once there is an outline (not while she looks or asks to stand). */}
                {g.silhouette && <div style={{ fontSize: isMobile ? 15 : 18, color: "#C9D2EE", lineHeight: 1.35 }}>{g.setupLine}</div>}
                {/* v0.36.0 (the owner: the checklist under her pushed her down and made the panel scroll): one compact row of
                    steps, the current one highlighted. */}
                <ul aria-label="Getting you in place" style={{ margin: 0, padding: 0, listStyle: "none", display: "flex", flexWrap: "wrap", gap: 8, justifyContent: "center" }}>
                  {steps.map((st) => (
                    <li key={st.key} style={{
                      display: "flex", alignItems: "center", gap: 6, padding: "5px 11px", borderRadius: 999,
                      fontSize: isMobile ? 12 : 14, fontWeight: st.status === "now" ? 800 : 600,
                      background: st.status === "done" ? "rgba(63,185,80,0.16)" : st.status === "now" ? "rgba(255,255,255,0.10)" : "transparent",
                      border: `1.5px solid ${st.status === "done" ? "rgba(63,185,80,0.55)" : st.status === "now" ? col : "#3A4466"}`,
                      color: st.status === "done" ? "#9be7b0" : st.status === "now" ? "#FFFFFF" : "#6B7598",
                    }}>
                      <span aria-hidden="true">{st.status === "done" ? "✓" : st.status === "now" ? "●" : "○"}</span>
                      <span>{st.short}<span style={{ position: "absolute", left: -9999 }}>{`: ${st.label}`}{st.status === "done" ? " (done)" : st.status === "now" ? " (now)" : ""}</span></span>
                    </li>
                  ))}
                </ul>
                {first && (
                  <div style={{ fontSize: isMobile ? 14 : 17, color: "#8892B4" }}>
                    {/* v0.34.0 (the owner: it said the exercise, but calibration comes first). */}
                    Next: {calibrationNext(first)
                      ? "Calibration, a quick check of how you move"
                      : (first.prescription as any)?.clinicalName ?? first.displayName}
                  </div>
                )}
              </div>
            );
          })()}
          {!welcomeOnScreen && !positioningOnScreen && sessionPhase !== "greeting" && sessionPhase !== "confirmed" && !(guideInPanel && exerciseOnScreen) && (
            <div style={{ padding: isMobile ? 8 : 16, display: "flex", flexDirection: "column", gap: 14 }}>
              <div style={{ fontSize: isMobile ? 13 : 16, fontWeight: 700, letterSpacing: "0.08em", color: "#9DB8FF" }}>
                {positioningOnScreen ? "LET'S GET YOU IN PLACE" : "YOUR EXERCISE"}
              </div>
              <div style={{ fontSize: isMobile ? 24 : 34, fontWeight: 800, lineHeight: 1.15, color: "white" }}>
                {(currentQueueItem?.prescription as any)?.clinicalName ?? currentQueueItem?.displayName ?? "Your session"}
              </div>
              <div style={{ fontSize: isMobile ? 17 : 22, color: "#C9D2EE", lineHeight: 1.4 }}>
                {positioningOnScreen ? framingPanelState.message : instructionBody}
              </div>
            </div>
          )}
          </div>
        </section>

        {/* RIGHT: Framing Intelligence Bar + Camera */}
        <div>

          {/* ── FRAMING INTELLIGENCE BAR ── (not on the welcome screen) */}
          <div style={{
            // Hidden on the welcome screen, while positioning (the coach panel
            // says it) and during the exercise (the instruction band does).
            display: welcomeOnScreen || positioningOnScreen || exerciseOnScreen || sessionPhase === "greeting" || sessionPhase === "confirmed" ? "none" : "flex",
            marginBottom: 8,
            padding: "9px 14px",
            borderRadius: 9,
            fontSize: 13,
            fontWeight: 600,
            background: sessionPhase === "confirmed"
              ? "rgba(63,185,80,0.10)"
              : sessionPhase === "greeting"
              ? "rgba(108,99,255,0.10)"
              : framingPanelState.tone === "good"
              ? "rgba(63,185,80,0.10)"
              : framingPanelState.tone === "critical"
              ? "rgba(248,81,73,0.10)"
              : "rgba(210,153,34,0.10)",
            border: `1px solid ${
              sessionPhase === "confirmed" ? "rgba(63,185,80,0.30)"
              : sessionPhase === "greeting" ? "rgba(108,99,255,0.30)"
              : framingPanelState.tone === "good" ? "rgba(63,185,80,0.30)"
              : framingPanelState.tone === "critical" ? "rgba(248,81,73,0.30)"
              : "rgba(210,153,34,0.30)"
            }`,
            
            alignItems: "center",
            gap: 10,
          }}>
            <div style={{
              width: 8, height: 8, borderRadius: "50%", flexShrink: 0,
              background: sessionPhase === "confirmed" ? "#3fb950"
                : sessionPhase === "greeting" ? "#a78bfa"
                : framingPanelState.tone === "good" ? "#3fb950"
                : framingPanelState.tone === "critical" ? "#f85149" : "#d29922",
              boxShadow: `0 0 6px ${
                sessionPhase === "confirmed" ? "#3fb950"
                : sessionPhase === "greeting" ? "#a78bfa"
                : framingPanelState.tone === "good" ? "#3fb950"
                : framingPanelState.tone === "critical" ? "#f85149" : "#d29922"
              }`,
              animation: sessionPhase === "greeting" ? "pulse 1.5s infinite" : framingPanelState.evaluating ? "pulse 1s infinite" : "none",
            }} />
            <span style={{
              flex: 1,
              color: sessionPhase === "confirmed" ? "#9be7b0"
                : sessionPhase === "greeting" ? "#c4b5fd"
                : framingPanelState.tone === "good" ? "#9be7b0"
                : framingPanelState.tone === "critical" ? "#ff8f8f" : "#ffcc80",
            }}>
              {sessionPhase === "greeting"
                ? "Preparing your session…"
                : sessionPhase === "confirmed"
                ? "Perfect — I can see you clearly. Starting…"
                : framingPanelState.message}
            </span>
          </div>

          {/* ── CAMERA CARD ── */}
          <div style={{ background: "#1a2040", borderRadius: 12, padding: 16, border: "1px solid rgba(255,255,255,0.08)" }}>

            {/* GREETING / CONFIRMED: the coach panel does the talking; the
                camera panel only says what is happening to the camera. */}
            {(sessionPhase === "greeting" || sessionPhase === "confirmed") && (
              <div style={{
                // v0.42.1: the camera picture's own 16:10 shape, so the screen is laid out as it will be once the camera
                // is on (a fixed 360 px left the row short and the coach panel squeezed).
                minHeight: isMobile ? 200 : 360, aspectRatio: isMobile ? undefined : "16 / 10", width: "100%", boxSizing: "border-box" as const,
                display: "flex", flexDirection: "column",
                alignItems: "center", justifyContent: "center", gap: 14, padding: 24, textAlign: "center",
              }}>
                {sessionPhase === "confirmed" ? (
                  <div aria-hidden="true" style={{ width: 96, height: 96, borderRadius: 48, background: "#3FB950", color: "#08240F", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 56, fontWeight: 900 }}>✓</div>
                ) : (
                  <>
                    <svg width="64" height="64" viewBox="0 0 24 24" fill="none" stroke="#6B7598" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M23 7l-7 5 7 5V7z" /><rect x="1" y="5" width="15" height="14" rx="2" />
                    </svg>
                    <div style={{ fontSize: isMobile ? 17 : 22, color: "#AEB8D6" }}>Your camera turns on in a moment.</div>
                  </>
                )}
              </div>
            )}

            {/* CAMERA — shown during framing and running phases */}
            <div style={{ display: sessionPhase === "greeting" || sessionPhase === "confirmed" ? "none" : "block" }}>
              <div style={{ position: "relative" }}>
                <CameraViewport ref={cameraRef} onVideoReady={handleCameraReady} onCameraStop={handleCameraStop} onCameraEvent={handleCameraEvent} showStartButton={false} />
                {/* One thing at a time. While the patient is being positioned, only
                    the positioning guide shows; the skeleton and the ghost demo
                    appear once they are in place and the exercise is running. */}
                <div style={{ position: "absolute", inset: 0, pointerEvents: "none", opacity: exerciseOnScreen ? 0.55 : 0, transition: "opacity 0.5s ease" }}>
                  <PoseCanvasOverlay frame={inferenceLoop.frame} />
                </div>
                {/* Ghost silhouette canvas — layered on top of pose skeleton */}
                <canvas
                  ref={ghostCanvasRef}
                  width={640} height={480}
                  style={{ position: "absolute", inset: 0, width: "100%", height: "100%", pointerEvents: "none", display: "block", opacity: exerciseOnScreen ? 1 : 0, transition: "opacity 0.5s ease" }}
                />
                <BodyScanOverlay frameRef={ghostFrameRef} startedAt={scanAt} durationMs={scanMs} sound={voiceOn} />
                {/* v0.74.0: every measured angle, all session long, for checking against an instrument (Coach Lab, off for patients). */}
                {coach.showAnglesLive && (
                  <AngleOverlay frameRef={ghostFrameRef} getFeatures={inferenceLoop.getFeatures} getWorld3D={inferenceLoop.getWorld3D}
                    getPrescription={sessionQueue.getActivePrescription} getCoachState={inferenceLoop.getCoachState} />
                )}
                {/* v0.76.0: keep the readings now and type the instrument's, to measure the app's error (lib/review/angleChecks.ts). */}
                {coach.showAnglesLive && prescriptionId && (
                  <AngleCheck sessionId={prescriptionId} frameRef={ghostFrameRef} getFeatures={inferenceLoop.getFeatures}
                    getWorld3D={inferenceLoop.getWorld3D} getPrescription={sessionQueue.getActivePrescription}
                    getView={inferenceLoop.getFacingView} getCoachState={inferenceLoop.getCoachState}
                    onLog={(line) => writeDebugLog("info", "CHECK", line)} />
                )}
                {filmingNow && (
                  // v0.69.0: while the exercise is being filmed (therapy video), so the patient always knows.
                  <div style={{ position: "absolute", top: 10, left: "50%", transform: "translateX(-50%)", display: "flex", alignItems: "center", gap: 6, background: "rgba(10,12,24,0.66)", color: "#fff", borderRadius: 14, padding: "3px 10px", fontSize: 12, fontWeight: 600, pointerEvents: "none" }}>
                    <span style={{ width: 8, height: 8, borderRadius: 4, background: "#F85149", boxShadow: "0 0 6px #F85149" }} /> Recording for your physio
                  </div>
                )}
                {/* Positioning coach: until the patient is placed and still (before the first rep) */}
                {/* v0.36.1: the shown guide (the "Turning on your camera…" placeholder before the first frame); reading the real one
                    here crashed the page in that moment (v0.36.0, the owner's six-exercise protocol). */}
                {positioningOnScreen && shownGuide && <PositionGuideOverlay guide={shownGuide} textInPanel onSitTap={framingIntelligence.tapSit} />}
                {welcomeOnScreen && (
                  <div style={{
                    position: "absolute", inset: 0, borderRadius: 18, background: "#141A2E",
                    // v0.104.2 (run A-84145236: the Begin button was below the fold): the words scroll in their own box and the
                    // buttons sit in a footer that is always in view. v0.104.1 had the words cut off at the top instead.
                    display: "flex", flexDirection: "column", padding: isMobile ? 16 : "20px 40px", gap: isMobile ? 10 : 14,
                  }}>
                  <div style={{
                    flex: "1 1 0", minHeight: 0, overflowY: "auto", scrollbarWidth: "thin",
                    display: "flex", flexDirection: "column", justifyContent: isMobile ? "flex-start" : "safe center", gap: isMobile ? 12 : 18,
                  }}>
                    {welcomeLine(patientHistory) && (
                      <div style={{ fontSize: isMobile ? 18 : "clamp(20px, 1.8vw, 28px)", fontWeight: 800, color: "#FFD27A" }}>{welcomeLine(patientHistory)}</div>
                    )}
                    {repeatRound && (
                      <div style={{ fontSize: isMobile ? 16 : "clamp(18px, 1.5vw, 24px)", fontWeight: 700, color: "#9FE6B8" }}>
                        🔁 An extra round: you've already done this session. Go gently, and stop if anything hurts.
                        {repeatsLeft === 0 ? " This is the last extra round for today." : ""}
                      </div>
                    )}
                    <div style={{ fontSize: isMobile ? 13 : 16, fontWeight: 700, letterSpacing: "0.08em", color: "#9DB8FF" }}>BEFORE YOU START</div>
                    <ul style={{ margin: 0, padding: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: isMobile ? 8 : 14 }}>
                      {/* v0.103.0 (docs/LEENA.md M2): this session's set-up plan, not one fixed list for every session. */}
                      {[...setupPlan.card.steps, "Turn the sound up: I'll talk you through each exercise."].map((t, i) => (
                        <li key={i} style={{ display: "flex", gap: 12, alignItems: "flex-start", fontSize: isMobile ? 16 : "clamp(18px, 1.6vw, 24px)", color: "#EEF2FF", lineHeight: 1.3 }}>
                          <span style={{ flexShrink: 0, width: 10, height: 10, borderRadius: 5, background: "#3FB950", marginTop: "0.45em" }} />
                          {t}
                        </li>
                      ))}
                    </ul>
                    {coach.visionOn && !capture && prescriptionId && (
                      // v0.56.0: Leena's look. Patients are told before they begin (the consent decision, 2026-12-06).
                      <div style={{ fontSize: isMobile ? 13 : "clamp(14px, 1.1vw, 17px)", color: "#9AA6C8", lineHeight: 1.4 }}>
                        📷 To check your set-up, {COACH_NAME} sends a few still pictures to an AI service (in the United States), with your face blurred. They aren&apos;t stored.
                      </div>
                    )}
                    {sessionVideo && !capture && (
                      // v0.69.0: therapy video, with the patient's consent; they are told before they begin.
                      <div style={{ fontSize: isMobile ? 13 : "clamp(14px, 1.1vw, 17px)", color: "#9AA6C8", lineHeight: 1.4 }}>
                        🎥 As you agreed, a video of your exercises (not the rest of the session, no sound) is saved for your physio. You can turn this off in your portal or by telling your clinic.
                      </div>
                    )}
                  </div>
                  <div style={{ flexShrink: 0, display: "flex", flexDirection: "column", gap: 8, borderTop: "1px solid #232B47", paddingTop: isMobile ? 10 : 14 }}>
                    {resume.resumable ? (
                      <div style={{ display: "flex", gap: 14, flexWrap: "wrap", alignItems: "center" }}>
                        <button onClick={continueSession} disabled={!canBegin} style={{
                          background: canBegin ? "#3FB950" : "rgba(63,185,80,0.2)", color: canBegin ? "#08240F" : "#7a88a8",
                          border: "none", borderRadius: 16, padding: isMobile ? "14px 28px" : "18px 40px",
                          fontSize: isMobile ? 20 : 28, fontWeight: 800, cursor: canBegin ? "pointer" : "not-allowed",
                        }}>
                          Continue
                        </button>
                        <button onClick={startOver} disabled={!canBegin} style={{
                          background: "transparent", color: "#C9D2EE", border: "2px solid #3A4466", borderRadius: 16,
                          padding: isMobile ? "12px 20px" : "16px 28px", fontSize: isMobile ? 17 : 22, fontWeight: 700,
                          cursor: canBegin ? "pointer" : "not-allowed",
                        }}>
                          Start over
                        </button>
                      </div>
                    ) : (
                    <button
                      onClick={beginCombinedSession}
                      disabled={!canBegin}
                      style={{
                        alignSelf: "flex-start",
                        background: canBegin ? "#3FB950" : "rgba(63,185,80,0.2)", color: canBegin ? "#08240F" : "#7a88a8",
                        border: "none", borderRadius: 16, padding: isMobile ? "14px 28px" : "18px 40px",
                        fontSize: isMobile ? 20 : 28, fontWeight: 800, cursor: canBegin ? "pointer" : "not-allowed",
                      }}
                    >
                      Begin session
                    </button>
                    )}
                    <div style={{ fontSize: isMobile ? 13 : 16, color: "#AEB8D6" }}>
                      {resume.resumable
                        ? `Continue starts with ${(() => { const it = fullQueue[resume.remaining[0]]; return it ? ((it.prescription as any)?.clinicalName ?? it.displayName) : "the next exercise"; })()}. Your camera turns on when you begin.`
                        : "Your camera turns on when you begin."}
                    </div>
                  </div>
                  </div>
                )}
                {/* Big rep count and one instruction line, readable from across the room. */}
                {exerciseOnScreen && currentPrescription && !preExercise && scanAt === null && !feedbackAsk && (
                  <div style={{
                    position: "absolute", top: 12, right: 12, pointerEvents: "none",
                    background: "rgba(11,16,32,0.82)", borderRadius: 16, padding: isMobile ? "6px 12px" : "10px 20px",
                    display: "flex", flexDirection: "column", alignItems: "flex-end",
                  }}>
                    <span style={{ fontSize: isMobile ? 11 : 15, fontWeight: 700, letterSpacing: "0.08em", color: "#AEB8D6" }}>REPS</span>
                    <span style={{ fontSize: isMobile ? 40 : "clamp(48px, 5vw, 88px)", fontWeight: 800, lineHeight: 1, color: "white" }}>
                      {inferenceLoop.repCount}
                      <span style={{ fontSize: "0.5em", color: "#AEB8D6" }}> / {currentPrescription.repTarget}</span>
                    </span>
                  </div>
                )}
                {/* With the guide in its own panel, its caption carries the instruction
                    and the hold count; the camera stays clear (the owner). */}
                {exerciseOnScreen && !guideInPanel && (() => {
                  const holding = inferenceLoop.phase === "holding" && inferenceLoop.holdRemainingMs !== null;
                  const text = holding
                    ? `Hold it there… ${Math.max(1, Math.ceil(inferenceLoop.holdRemainingMs! / 1000))}`
                    : coachingPanelState.isThinking ? null : coachingPanelState.message;
                  if (!text) return null;
                  const tone = holding ? "encouraging" : coachingPanelState.tone;
                  const look =
                    tone === "encouraging" ? { bg: "#3FB950", fg: "#08240F" }
                    : tone === "corrective" ? { bg: "#F5A524", fg: "#1A1200" }
                    : tone === "urgent" ? { bg: "#F85149", fg: "#FFFFFF" }
                    : { bg: "#E7ECFA", fg: "#0B1020" };
                  return (
                    <div aria-live="polite" style={{
                      position: "absolute", left: 12, right: 12, bottom: 12, pointerEvents: "none",
                      background: look.bg, color: look.fg, borderRadius: 16,
                      padding: isMobile ? "10px 14px" : "16px 24px",
                      fontSize: isMobile ? 20 : "clamp(24px, 2.8vw, 46px)", fontWeight: 800, lineHeight: 1.15,
                    }}>
                      {text}
                    </div>
                  );
                })()}
              </div>
              {inferenceLoop.engineError && (
                <div style={{ marginTop: 10, padding: "8px 12px", borderRadius: 8, background: "rgba(255,100,100,0.1)", color: "#ff8f8f", fontSize: 13 }}>
                  {inferenceLoop.engineError}
                </div>
              )}
            </div>
          </div>
        </div>

      </div>

      {/* v0.33.0: everything under the coach and camera is hidden unless the clinic turns it on (Coach Lab
          "Show the details under the coach and camera"); the local demo (no prescription) keeps it. */}
      {(coach.showSessionDetails || !prescriptionQueue?.length) && (<>
      {/* ── ROW 2b: coaching, progress and Camera Sees, under the exercise screen ── */}
        <div style={{ display: "grid", gap: 12, gridTemplateColumns: isMobile ? "1fr" : "repeat(auto-fit, minmax(320px, 1fr))", alignItems: "start", marginBottom: 16 }}>

          {/* ── LIVE COACHING CARD ── */}
          <div style={{ background: "#1a2040", borderRadius: 12, padding: 16, border: "1px solid rgba(255,255,255,0.08)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12, gap: 8, flexWrap: "wrap" }}>
              <div style={{ fontSize: 11, color: "#7cc6ff", textTransform: "uppercase", letterSpacing: 0.8, fontWeight: 700 }}>Live Coaching</div>
              <div style={{ display: "flex", gap: 5, flexWrap: "wrap" }}>
                <span style={{ padding: "3px 8px", borderRadius: 999, background: "rgba(124,198,255,0.12)", color: "#7cc6ff", fontSize: 11, fontWeight: 700 }}>
                  {formatPhase(inferenceLoop.phase)}
                </span>
                <span style={{ padding: "3px 8px", borderRadius: 999, background: "rgba(255,255,255,0.06)", color: "white", fontSize: 11, fontWeight: 700 }}>
                  {inferenceLoop.repCount}/{currentPrescription?.repTarget ?? 0} reps
                </span>
                {inferenceLoop.holdRemainingMs !== null && inferenceLoop.phase === "holding" && (
                  <span style={{ padding: "3px 8px", borderRadius: 999, background: "rgba(100,220,150,0.12)", color: "#9be7b0", fontSize: 11, fontWeight: 700 }}>
                    Hold {Math.max(1, Math.ceil(inferenceLoop.holdRemainingMs / 1000))}s
                  </span>
                )}
              </div>
            </div>

            {/* Exercise title + instructions */}
            <div style={{ fontSize: isMobile ? 18 : 22, fontWeight: 800, marginBottom: 2, lineHeight: 1.2 }}>
              {(currentQueueItem?.prescription as any)?.clinicalName ?? currentQueueItem?.displayName
                ?? (combinedQueue[0] ? `First up: ${(combinedQueue[0].prescription as any)?.clinicalName ?? combinedQueue[0].displayName}` : "No active exercise")}
            </div>
            {currentQueueItem && (
              <div style={{ fontSize: 11, color: "#7a88a8", marginBottom: 8 }}>{currentQueueItem.displayName}</div>
            )}
            <div style={{ fontSize: 13, color: "#aab6d3", marginBottom: 12, lineHeight: 1.5 }}>
              {instructionBody}
            </div>
            <div style={{ fontSize: 12, color: "#7a88a8", marginBottom: 12 }}>
              <strong style={{ color: "#c7d3f5" }}>Position:</strong> {getPositionRequirement(currentPrescription?.id)}
            </div>

            {/* AI coaching message */}
            <div style={{
              background: "#0d1526", borderRadius: 10, padding: 14, minHeight: 52,
              border: `1px solid ${
                coachingPanelState.tone === "corrective" ? "rgba(255,200,80,0.25)" :
                coachingPanelState.tone === "urgent" ? "rgba(255,100,100,0.25)" :
                coachingPanelState.tone === "encouraging" ? "rgba(100,220,150,0.25)" :
                "rgba(255,255,255,0.06)"
              }`,
              display: "flex", alignItems: "center", gap: 10,
            }}>
              {coachingPanelState.isThinking ? (
                <div style={{ color: "#7a88a8", fontSize: 13, fontStyle: "italic" }}>Thinking…</div>
              ) : coachingPanelState.message ? (
                <>
                  <div style={{
                    width: 8, height: 8, borderRadius: "50%", flexShrink: 0,
                    background: coachingPanelState.tone === "corrective" ? "#ffcc80" :
                      coachingPanelState.tone === "urgent" ? "#ff8f8f" :
                      coachingPanelState.tone === "encouraging" ? "#9be7b0" : "#7cc6ff",
                  }} />
                  <div style={{ fontSize: 15, color: "white", fontWeight: 500, lineHeight: 1.4, flex: 1 }}>
                    {coachingPanelState.message}
                  </div>
                  <div style={{ fontSize: 10, color: "#7a88a8", flexShrink: 0 }}>
                    {coachingPanelState.source}
                  </div>
                </>
              ) : (
                <div style={{ color: "#7a88a8", fontSize: 13 }}>
                  {sessionQueue.sessionStarted ? "Watching your movement…" : "Start a session to begin coaching."}
                </div>
              )}
            </div>

            <div style={{ marginTop: 10, fontSize: 11, color: "#7a88a8" }}>
              Patient: <strong style={{ color: "white" }}>{patientName ?? patientProfile.type.replace(/_/g, " ")}</strong>
              {" · "}Session #{patientProfile.sessionNumber}
            </div>
          </div>

          {/* ── EXERCISE PROGRESS ── */}
          {sessionQueue.sessionStarted && currentPrescription && (
            <div style={{ background: "#1a2040", borderRadius: 12, padding: 16, border: "1px solid rgba(255,255,255,0.08)" }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
                <div style={{ fontSize: 11, color: "#7cc6ff", textTransform: "uppercase" as const, letterSpacing: 0.8, fontWeight: 700 }}>Exercise Progress</div>
                <div style={{ fontSize: 12, color: "#7a88a8" }}>{inferenceLoop.repCount} / {currentPrescription.repTarget} reps</div>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8, marginBottom: 12 }}>
                <div style={{ background: "#0d1526", borderRadius: 10, padding: "10px 12px" }}>
                  <div style={{ fontSize: 10, color: "#7a88a8", textTransform: "uppercase" as const, letterSpacing: 0.5, fontWeight: 700, marginBottom: 4 }}>Reps</div>
                  <div style={{ fontSize: 22, fontWeight: 800, color: "white", lineHeight: 1 }}>
                    {inferenceLoop.repCount}<span style={{ fontSize: 13, color: "#7a88a8", fontWeight: 500 }}> / {currentPrescription.repTarget}</span>
                  </div>
                  <div style={{ fontSize: 10, color: "#7a88a8", marginTop: 4 }}>This Exercise</div>
                </div>
                {(() => {
                  const qIdx = sessionQueue.queueIndex;
                  const peaks = exercisePeakMetricsRef.current[qIdx] ?? [];
                  const avgPeak = peaks.length > 0 ? Math.round(peaks.reduce((a: number, b: number) => a + b, 0) / peaks.length) : null;
                  const liveMetric = inferenceLoop.phase !== "ready" ? inferenceLoop.activeMetricValue : null;
                  const displayVal = liveMetric !== null ? Math.round(liveMetric) : avgPeak;
                  const romTarget = (currentPrescription as any).romTargetDegrees ?? (currentPrescription as any).romAcceptableMin ?? null;
                  return (
                    <div style={{ background: "#0d1526", borderRadius: 10, padding: "10px 12px" }}>
                      <div style={{ fontSize: 10, color: "#7a88a8", textTransform: "uppercase" as const, letterSpacing: 0.5, fontWeight: 700, marginBottom: 4 }}>ROM</div>
                      <div style={{ fontSize: 22, fontWeight: 800, color: displayVal !== null ? "#7cc6ff" : "#7a88a8", lineHeight: 1 }}>
                        {displayVal !== null ? `${displayVal}°` : "—"}
                      </div>
                      <div style={{ fontSize: 10, color: "#7a88a8", marginTop: 4 }}>
                        {peaks.length > 0 ? "Avg Peak" : "Live"}{romTarget !== null ? ` · Target ${romTarget}°` : ""}
                      </div>
                    </div>
                  );
                })()}
                {(() => {
                  const qIdx = sessionQueue.queueIndex;
                  const holds = exerciseHoldDurationsRef.current[qIdx] ?? [];
                  const avgHold = holds.length > 0 ? (holds.reduce((a: number, b: number) => a + b, 0) / holds.length / 1000).toFixed(1) : null;
                  const liveHold = inferenceLoop.phase === "holding" && inferenceLoop.holdRemainingMs !== null
                    ? Math.max(0, currentPrescription.hold.durationMs - inferenceLoop.holdRemainingMs) : null;
                  const displayVal = liveHold !== null ? (liveHold / 1000).toFixed(1) : avgHold;
                  const targetHold = currentPrescription.hold.required ? (currentPrescription.hold.durationMs / 1000).toFixed(1) : null;
                  return (
                    <div style={{ background: "#0d1526", borderRadius: 10, padding: "10px 12px" }}>
                      <div style={{ fontSize: 10, color: "#7a88a8", textTransform: "uppercase" as const, letterSpacing: 0.5, fontWeight: 700, marginBottom: 4 }}>Hold</div>
                      <div style={{ fontSize: 22, fontWeight: 800, color: inferenceLoop.phase === "holding" ? "#9be7b0" : "white", lineHeight: 1 }}>
                        {displayVal !== null ? `${displayVal}s` : "—"}
                      </div>
                      <div style={{ fontSize: 10, color: "#7a88a8", marginTop: 4 }}>
                        {holds.length > 0 ? "Avg" : inferenceLoop.phase === "holding" ? "Live" : "—"}{targetHold !== null ? ` · Target ${targetHold}s` : ""}
                      </div>
                    </div>
                  );
                })()}
              </div>

              {/* Vision confidence — landmark detection quality */}
              {(() => {
                const confPct = framingIntelligence.getLandmarkConfidencePct();
                if (confPct === null) return null;
                const confColor = confPct >= 80 ? "#3fb950" : confPct >= 60 ? "#d29922" : "#f85149";
                return (
                  <div style={{ marginBottom: 10, background: "#0d1526", borderRadius: 8, padding: "8px 12px" }}>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 5 }}>
                      <span style={{ fontSize: 10, color: "#7a88a8", textTransform: "uppercase" as const, letterSpacing: 0.5, fontWeight: 700 }}>Vision Confidence</span>
                      <span style={{ fontSize: 12, fontWeight: 700, color: confColor }}>{confPct}%</span>
                    </div>
                    <div style={{ height: 4, background: "rgba(255,255,255,0.08)", borderRadius: 2, overflow: "hidden" }}>
                      <div style={{ height: "100%", width: `${confPct}%`, background: confColor, borderRadius: 2, transition: "width 0.5s ease" }} />
                    </div>
                    <div style={{ fontSize: 10, color: "#484f58", marginTop: 4 }}>Landmark detection quality this exercise</div>
                  </div>
                );
              })()}

              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" as const }}>
                {[
                  { label: "Aligned",  color: "#3fb950", bg: "rgba(63,185,80,0.12)",   show: Boolean(inferenceLoop.frame?.personDetected) },
                  { label: inferenceLoop.phase === "holding" ? "Holding" : inferenceLoop.phase === "lifting" ? "Lifting" : inferenceLoop.phase === "lowering" ? "Lowering" : "Ready",
                    color: inferenceLoop.phase === "holding" ? "#9be7b0" : inferenceLoop.phase === "lifting" ? "#7cc6ff" : inferenceLoop.phase === "lowering" ? "#a78bfa" : "#7a88a8",
                    bg: inferenceLoop.phase === "holding" ? "rgba(100,220,150,0.12)" : inferenceLoop.phase === "lifting" ? "rgba(124,198,255,0.12)" : inferenceLoop.phase === "lowering" ? "rgba(167,139,250,0.12)" : "rgba(255,255,255,0.06)",
                    show: true },
                  { label: "Centered", color: "#7cc6ff", bg: "rgba(124,198,255,0.12)", show: framingPanelState.tone === "good" },
                ].filter(p => p.show).map(pill => (
                  <span key={pill.label} style={{ fontSize: 11, padding: "3px 10px", borderRadius: 999, background: pill.bg, color: pill.color, fontWeight: 600 }}>{pill.label}</span>
                ))}
              </div>
            </div>
          )}

          {/* ── NEXT EXERCISE ── */}
          {sessionQueue.sessionStarted && (() => {
            const nextIdx = sessionQueue.queueIndex + 1;
            const queue = sessionQueue.getActiveQueue();
            const nextItem = queue[nextIdx];
            if (!nextItem) return null;
            const np = nextItem.prescription as any;
            const nextTarget = np.romTargetDegrees ?? np.romAcceptableMin ?? null;
            const nextHold = nextItem.prescription.hold.required ? ` · ${nextItem.prescription.hold.durationMs / 1000}s hold` : "";
            return (
              <div style={{ background: "#1a2040", borderRadius: 12, padding: "14px 16px", border: "1px solid rgba(255,255,255,0.08)" }}>
                <div style={{ fontSize: 11, color: "#7cc6ff", textTransform: "uppercase" as const, letterSpacing: 0.8, fontWeight: 700, marginBottom: 10 }}>Next Exercise</div>
                <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                  <div style={{ width: 34, height: 34, borderRadius: 8, flexShrink: 0, background: "rgba(124,198,255,0.1)", border: "1px solid rgba(124,198,255,0.2)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 14, fontWeight: 700, color: "#7cc6ff" }}>
                    {nextIdx + 1}
                  </div>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: 14, fontWeight: 700, color: "white" }}>{(nextItem.prescription as any).clinicalName ?? nextItem.displayName}</div>
                    <div style={{ fontSize: 11, color: "#7a88a8", marginTop: 1 }}>{nextItem.displayName}</div>
                    <div style={{ fontSize: 12, color: "#7a88a8", marginTop: 2 }}>
                      {nextItem.prescription.repTarget} reps{nextHold}
                      {nextTarget !== null && <span style={{ color: "#d29922" }}> · Target {nextTarget}°</span>}
                    </div>
                  </div>
                </div>
              </div>
            );
          })()}


          {/* ── CAMERA SEES (secondary observations) ── */}
          <div style={{ background: "#1a2040", borderRadius: 12, padding: 16, border: "1px solid rgba(255,255,255,0.08)" }}>
            <div style={{ fontSize: 11, color: "#7cc6ff", textTransform: "uppercase", letterSpacing: 0.8, fontWeight: 700, marginBottom: 10 }}>Camera Sees</div>
            <div style={{ display: "grid", gap: 3 }}>
              {inferenceLoop.liveObservation.visibilityLines.slice(0, 4).map((line, i) => (
                <div key={i} style={{ fontSize: 12, color: "#aab6d3" }}>• {line}</div>
              ))}
              {inferenceLoop.liveObservation.movementLines.slice(0, 4).map((line, i) => (
                <div key={i} style={{ fontSize: 12, color: "#d8e2ff" }}>• {line}</div>
              ))}
            </div>
          </div>
        </div>

      {/* ── ROW 3: SESSION DETAILS TABLE ── */}
      {combinedQueue.length > 0 && (
        <div style={{ background: "#1a2040", borderRadius: 12, border: "1px solid rgba(255,255,255,0.08)", marginBottom: 12, overflow: "hidden" }}>
          {/* Header */}
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "14px 18px", borderBottom: "1px solid rgba(255,255,255,0.06)", flexWrap: "wrap", gap: 8 }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: "white" }}>Session Details &amp; Performance</div>
            <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
              {combinedGoal && <span style={{ fontSize: 12, color: "#7a88a8" }}>{combinedGoal}</span>}
              <span style={{ fontSize: 11, padding: "3px 9px", borderRadius: 999, background: "rgba(124,198,255,0.08)", color: "#7cc6ff", fontWeight: 600 }}>
                {combinedTotalReps} reps total
              </span>
            </div>
          </div>

          {/* Table — scrollable on mobile */}
          <div style={{ overflowX: "auto" as const }}>
            <table style={{ width: "100%", borderCollapse: "collapse" as const, fontSize: 13 }}>
              <thead>
                <tr style={{ borderBottom: "1px solid rgba(255,255,255,0.06)" }}>
                  {["#", "Exercise", "ROM Target", "Push Target", "Peak ROM", "Sets", "Avg ROM", "Avg Hold", "Confidence"].map(h => (
                    <th key={h} style={{ padding: "9px 14px", textAlign: "left" as const, fontSize: 10, fontWeight: 700, color: "#7a88a8", textTransform: "uppercase" as const, letterSpacing: 0.5, whiteSpace: "nowrap" as const }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {combinedQueue.map((item, i) => {
                  const p = item.prescription as any;
                  const romTarget   = p.romTargetDegrees ?? p.romAcceptableMin ?? null;
                  const encourage   = p.encourageThreshold ?? null;
                  const isActive    = sessionQueue.sessionStarted && sessionQueue.queueIndex === i;
                  const isPast      = sessionQueue.sessionStarted && sessionQueue.queueIndex > i;
                  const repsCompleted = isActive ? inferenceLoop.repCount : isPast ? item.prescription.repTarget : 0;
                  const completionRate = item.prescription.repTarget > 0 ? repsCompleted / item.prescription.repTarget : 0;

                  // ROM accumulators
                  const peakMetrics = exercisePeakMetricsRef.current[i] ?? [];
                  const maxPeak  = peakMetrics.length > 0 ? Math.max(...peakMetrics) : null;
                  const avgPeak  = peakMetrics.length > 0 ? Math.round(peakMetrics.reduce((a: number, b: number) => a + b, 0) / peakMetrics.length) : null;
                  const holds    = exerciseHoldDurationsRef.current[i] ?? [];
                  const avgHold  = holds.length > 0 ? (holds.reduce((a: number, b: number) => a + b, 0) / holds.length / 1000).toFixed(1) : null;
                  const confPct  = exerciseLandmarkConfidenceRef.current[i] ?? null;
                  const liveConf = isActive ? framingIntelligence.getLandmarkConfidencePct() : null;
                  const confVal  = confPct ?? liveConf;
                  const confColor = confVal !== null ? (confVal >= 80 ? "#3fb950" : confVal >= 60 ? "#d29922" : "#f85149") : "#484f58";

                  return (
                    <React.Fragment key={i}>
                    <tr style={{
                      borderBottom: i < combinedQueue.length - 1 ? "1px solid rgba(255,255,255,0.04)" : "none",
                      background: isActive ? "rgba(124,198,255,0.04)" : "transparent",
                    }}>
                      {/* # */}
                      <td style={{ padding: "12px 14px", color: "#7a88a8", fontWeight: 600 }}>{i + 1}</td>

                      {/* Exercise */}
                      <td style={{ padding: "12px 14px" }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" as const }}>
                          <div>
                            <span style={{ fontWeight: 600, color: "white" }}>
                              {(item.prescription as any).clinicalName ?? item.displayName}
                            </span>
                            <div style={{ fontSize: 10, color: "#7a88a8", marginTop: 1 }}>
                              {item.displayName}
                            </div>
                          </div>
                          {isActive && <span style={{ fontSize: 10, padding: "2px 7px", borderRadius: 999, background: "rgba(124,198,255,0.15)", color: "#7cc6ff", fontWeight: 700, flexShrink: 0 }}>Active</span>}
                        </div>
                      </td>

                      {/* ROM Target */}
                      <td style={{ padding: "12px 14px", whiteSpace: "nowrap" as const }}>
                        {romTarget !== null ? (
                          <div>
                            <div style={{ fontWeight: 700, color: "#d29922" }}>{romTarget}°</div>
                            <div style={{ fontSize: 10, color: "#7a88a8" }}>
                              {item.prescription.repTarget} reps·{item.prescription.hold.required ? ` ${item.prescription.hold.durationMs / 1000}s` : "—"}
                            </div>
                          </div>
                        ) : <span style={{ color: "#484f58" }}>—</span>}
                      </td>

                      {/* Push Target */}
                      <td style={{ padding: "12px 14px", whiteSpace: "nowrap" as const }}>
                        {encourage !== null ? (
                          <div style={{ fontWeight: 700, color: "#3fb950" }}>{encourage}°</div>
                        ) : <span style={{ color: "#484f58" }}>—</span>}
                      </td>

                      {/* Peak ROM */}
                      <td style={{ padding: "12px 14px", whiteSpace: "nowrap" as const }}>
                        {maxPeak !== null ? (
                          <div>
                            <div style={{ fontWeight: 700, color: maxPeak >= (romTarget ?? 0) ? "#7cc6ff" : "#ffcc80" }}>{maxPeak}°</div>
                            {romTarget !== null && <div style={{ fontSize: 10, color: maxPeak >= romTarget ? "#3fb950" : "#f85149" }}>{maxPeak >= romTarget ? "↑ target" : `↓ ${romTarget - maxPeak}° short`}</div>}
                          </div>
                        ) : isActive && inferenceLoop.activeMetricValue !== null ? (
                          <div style={{ fontWeight: 700, color: "#a78bfa" }}>{Math.round(inferenceLoop.activeMetricValue)}°</div>
                        ) : <span style={{ color: "#484f58" }}>—</span>}
                      </td>

                      {/* Sets Completed */}
                      <td style={{ padding: "12px 14px", whiteSpace: "nowrap" as const }}>
                        {sessionQueue.sessionStarted ? (
                          <div style={{ display: "flex", alignItems: "center", gap: 5 }}>
                            <span style={{ fontWeight: 700, color: completionRate >= 0.9 ? "#9be7b0" : completionRate >= 0.6 ? "#ffcc80" : repsCompleted > 0 ? "#ff8f8f" : "#7a88a8" }}>
                              {repsCompleted} / {item.prescription.repTarget}
                            </span>
                            {isPast && completionRate >= 1 && <span style={{ fontSize: 12 }}>✓</span>}
                          </div>
                        ) : <span style={{ color: "#484f58" }}>—</span>}
                      </td>

                      {/* Avg ROM */}
                      <td style={{ padding: "12px 14px", whiteSpace: "nowrap" as const }}>
                        {avgPeak !== null ? (
                          <div style={{ fontWeight: 700, color: "#7cc6ff" }}>{avgPeak}°</div>
                        ) : <span style={{ color: "#484f58" }}>—</span>}
                      </td>

                      {/* Avg Hold */}
                      <td style={{ padding: "12px 14px", whiteSpace: "nowrap" as const }}>
                        {avgHold !== null ? (
                          <div>
                            <div style={{ fontWeight: 700, color: "white" }}>{avgHold}s</div>
                            {item.prescription.hold.required && (
                              <div style={{ fontSize: 10, color: parseFloat(avgHold) >= item.prescription.hold.durationMs / 1000 * 0.9 ? "#3fb950" : "#f85149" }}>
                                target {item.prescription.hold.durationMs / 1000}s
                              </div>
                            )}
                          </div>
                        ) : <span style={{ color: "#484f58" }}>—</span>}
                      </td>

                      {/* Vision Confidence */}
                      <td style={{ padding: "12px 14px", whiteSpace: "nowrap" as const }}>
                        {confVal !== null ? (
                          <div>
                            <div style={{ fontWeight: 700, color: confColor }}>{confVal}%</div>
                            <div style={{ height: 3, width: 48, background: "rgba(255,255,255,0.08)", borderRadius: 2, marginTop: 3 }}>
                              <div style={{ height: "100%", width: `${confVal}%`, background: confColor, borderRadius: 2 }} />
                            </div>
                          </div>
                        ) : <span style={{ color: "#484f58" }}>—</span>}
                      </td>
                      {/* Expand toggle */}
                      <td style={{ padding: "0 14px 0 0", textAlign: "right" as const }}>
                        {(peakMetrics.length > 0 || (exerciseRepTimelineRef.current[i]?.length ?? 0) > 0) && (
                          <button
                            onClick={() => setExpandedExerciseRow(expandedExerciseRow === i ? null : i)}
                            style={{ background: "none", border: "none", color: "#7a88a8", cursor: "pointer", fontSize: 11, padding: "4px 6px", borderRadius: 4, fontFamily: "inherit" }}
                          >
                            {expandedExerciseRow === i ? "▲" : "▼"}
                          </button>
                        )}
                      </td>
                    </tr>
                    {/* Per-rep breakdown row */}
                    {expandedExerciseRow === i && (() => {
                      const repTimeline = exerciseRepTimelineRef.current[i] ?? [];
                      if (repTimeline.length === 0) return null;
                      const romTarget = ((item.prescription as any).romTargetDegrees ?? (item.prescription as any).romAcceptableMin ?? null) as number | null;
                      return (
                        <tr key={`${i}-reps`} style={{ background: "rgba(0,0,0,0.2)" }}>
                          <td colSpan={10} style={{ padding: "0 14px 12px 14px" }}>
                            <div style={{ borderLeft: "2px solid rgba(124,198,255,0.2)", paddingLeft: 16, marginLeft: 8 }}>
                              <div style={{ fontSize: 10, color: "#7a88a8", textTransform: "uppercase" as const, letterSpacing: 0.5, fontWeight: 700, marginBottom: 8, marginTop: 8 }}>
                                Per-Rep Breakdown
                              </div>
                              <div style={{ display: "grid", gridTemplateColumns: "40px 70px 80px 80px 80px 1fr", gap: "4px 12px", fontSize: 11 }}>
                                {/* Header */}
                                {["Rep", "Outcome", "Peak ROM", "Hold", "vs Target", ""].map(h => (
                                  <div key={h} style={{ color: "#484f58", fontWeight: 700, fontSize: 10, textTransform: "uppercase" as const, letterSpacing: 0.4, paddingBottom: 4, borderBottom: "1px solid rgba(255,255,255,0.04)" }}>{h}</div>
                                ))}
                                {/* Rows */}
                                {repTimeline.map((rep, ri) => {
                                  const isSuccess = rep.outcome === "success";
                                  const vsTarget = rep.peakRomDeg !== null && romTarget !== null
                                    ? rep.peakRomDeg - romTarget : null;
                                  return (
                                    <React.Fragment key={ri}>
                                      <div style={{ color: "#aab6d3", fontWeight: 600 }}>{rep.rep}</div>
                                      <div style={{ color: isSuccess ? "#3fb950" : "#f85149", fontWeight: 600 }}>
                                        {isSuccess ? "✓ Done" : "✗ Failed"}
                                      </div>
                                      <div style={{ color: isSuccess ? "#7cc6ff" : "#7a88a8" }}>
                                        {rep.peakRomDeg !== null ? `${rep.peakRomDeg}°` : "—"}
                                      </div>
                                      <div style={{ color: rep.holdMs !== null ? "white" : "#484f58" }}>
                                        {rep.holdMs !== null ? `${(rep.holdMs / 1000).toFixed(1)}s` : "—"}
                                      </div>
                                      <div style={{ color: vsTarget === null ? "#484f58" : vsTarget >= 0 ? "#3fb950" : "#f85149" }}>
                                        {vsTarget !== null ? `${vsTarget >= 0 ? "+" : ""}${vsTarget.toFixed(0)}°` : "—"}
                                      </div>
                                      <div style={{ color: "#7a88a8", fontSize: 10 }}>
                                        {!isSuccess && rep.failureReason ? rep.failureReason.replace(/_/g, " ") : ""}
                                      </div>
                                    </React.Fragment>
                                  );
                                })}
                              </div>
                            </div>
                          </td>
                        </tr>
                      );
                    })()}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ── SESSION SELECTOR (local builder mode only — hidden when prescription loaded) ── */}
      {!prescriptionQueue?.length && (
      <div style={{ background: "#1a2040", borderRadius: 12, padding: 16, border: "1px solid rgba(255,255,255,0.08)", marginBottom: 12 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: selectorCollapsed ? 0 : 14, flexWrap: "wrap", gap: 10 }}>
          <div style={{ fontSize: 11, color: "#7cc6ff", textTransform: "uppercase", letterSpacing: 0.8, fontWeight: 700 }}>Session Selector</div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button onClick={() => { writeDebugLog("info", "SESSION", "Stop button tapped"); endSession(true); }} disabled={inferenceLoop.engineStatus !== "running"} style={{
              background: "rgba(124,198,255,0.1)", color: "#7cc6ff", padding: "7px 14px",
              borderRadius: 8, border: "1px solid rgba(124,198,255,0.2)", cursor: "pointer", fontSize: 13
            }}>End</button>
            <button onClick={resetSession} style={{
              background: "rgba(255,255,255,0.06)", color: "#aab6d3", padding: "7px 14px",
              borderRadius: 8, border: "none", cursor: "pointer", fontSize: 13
            }}>Reset</button>
            <button onClick={() => setSelectorCollapsed(v => !v)} style={{
              background: "rgba(255,255,255,0.06)", color: "#7a88a8", padding: "7px 12px",
              borderRadius: 8, border: "none", cursor: "pointer", fontSize: 13
            }}>{selectorCollapsed ? "▼" : "▲"}</button>
          </div>
        </div>

        {!selectorCollapsed && (
          <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "240px 1fr", gap: 16 }}>
            <div style={{ display: "grid", gap: 10 }}>
              <div style={{ fontSize: 11, color: "#7a88a8", textTransform: "uppercase", letterSpacing: 0.6 }}>Sessions</div>
              {sessions.map((session) => {
                const checked = selectedSessionIds.includes(session.id);
                return (
                  <label key={session.id} style={{
                    display: "flex", gap: 8, alignItems: "flex-start",
                    padding: "10px 12px", borderRadius: 10, cursor: "pointer",
                    background: checked ? "rgba(124,198,255,0.08)" : "#121933",
                    border: `1px solid ${checked ? "rgba(124,198,255,0.3)" : "rgba(255,255,255,0.06)"}`
                  }}>
                    <input type="checkbox" checked={checked} onChange={() => toggleSessionSelection(session.id)} style={{ marginTop: 2 }} />
                    <div>
                      <div style={{ fontWeight: 600, fontSize: 13 }}>{session.name}</div>
                      <div style={{ fontSize: 11, color: "#7a88a8", marginTop: 2 }}>{session.exercises.length} exercises</div>
                    </div>
                  </label>
                );
              })}
              <PatientProfileSelector
                profile={patientProfile}
                onChange={(updates) => setPatientProfile(prev => ({ ...prev, ...updates }))}
                disabled={sessionQueue.sessionStarted}
              />
            </div>

            <div style={{ background: "#121933", borderRadius: 10, padding: 14 }}>
              <div style={{ fontSize: 11, color: "#7a88a8", textTransform: "uppercase", letterSpacing: 0.6, marginBottom: 12 }}>Plan Preview</div>
              {combinedQueue.length > 0 ? (
                <>
                  <div style={{ color: "#d8e2ff", fontSize: 13, marginBottom: 10 }}>{combinedGoal}</div>
                  <div style={{ display: "flex", gap: 8, marginBottom: 14, flexWrap: "wrap" }}>
                    {[formatDurationRange(combinedDurationSeconds), `${combinedQueue.length} exercises`, `${combinedTotalReps} reps`].map(label => (
                      <span key={label} style={{ padding: "3px 10px", borderRadius: 999, background: "rgba(255,255,255,0.06)", color: "#aab6d3", fontSize: 11 }}>{label}</span>
                    ))}
                  </div>
                  <div style={{ display: "grid", gap: 6 }}>
                    {combinedQueue.map((item, i) => (
                      <div key={i} style={{ display: "flex", justifyContent: "space-between", padding: "8px 10px", borderRadius: 8, background: "rgba(255,255,255,0.03)", fontSize: 12 }}>
                        <span style={{ fontWeight: 600 }}>{item.displayName}</span>
                        <span style={{ color: "#7a88a8" }}>{item.prescription.repTarget} reps{item.prescription.hold.required ? ` · ${item.prescription.hold.durationMs / 1000}s hold` : ""}</span>
                      </div>
                    ))}
                  </div>
                </>
              ) : (
                <div style={{ color: "#7a88a8", fontSize: 13 }}>Select sessions above to preview.</div>
              )}
            </div>
          </div>
        )}
      </div>
      )}

      {/* ── DEVELOPER TOOLS ── */}
      <div style={{ marginBottom: 4 }}>
        <div style={{ fontSize: 10, color: "#484f58", textTransform: "uppercase", letterSpacing: 0.8, fontWeight: 700, marginBottom: 6, paddingLeft: 2 }}>
          Developer Tools
        </div>
      </div>

      {/* ── GHOST INTELLIGENCE LOG ── */}
      <div style={{ background: "#0a0f1e", borderRadius: 12, border: "1px solid rgba(167,139,250,0.2)", overflow: "hidden", marginBottom: 8 }}>
        <div onClick={() => setGhostLogOpen(v => !v)} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "10px 16px", background: "rgba(167,139,250,0.05)", borderBottom: ghostLogOpen ? "1px solid rgba(167,139,250,0.1)" : "none", cursor: "pointer" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <span style={{ fontSize: 11, fontWeight: 700, color: "#a78bfa", textTransform: "uppercase", letterSpacing: 0.8 }}>Ghost Intelligence</span>
            <span style={{ fontSize: 11, color: "#7a88a8" }}>{ghostLog.length} transitions</span>
            {sessionQueue.sessionStarted && (
              <span style={{ fontSize: 11, color: "#a78bfa" }}>phase: {ghostPhaseInfRef.current} | score: {Math.round(ghostScore*100)}% | rep: {inferenceLoop.repCount}</span>
            )}
          </div>
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <button onClick={e => { e.stopPropagation(); const text = ghostLog.map(e => `[${e.time}] [${e.phase.toUpperCase()}] rep=${e.rep} score=${e.score}% | ${e.detail}`).join("\n"); copyToClipboard(text); }} style={{ background: "rgba(167,139,250,0.15)", color: "#a78bfa", border: "1px solid rgba(167,139,250,0.3)", borderRadius: 6, padding: "3px 12px", fontSize: 11, fontWeight: 700, cursor: "pointer" }}>Copy Log</button>
            <button onClick={e => { e.stopPropagation(); ghostLogRef.current=[]; setGhostLog([]); }} style={{ background: "rgba(255,255,255,0.05)", color: "#7a88a8", border: "none", borderRadius: 6, padding: "3px 10px", fontSize: 11, cursor: "pointer" }}>Clear</button>
            <span style={{ color: "#7a88a8", fontSize: 12 }}>{ghostLogOpen ? "▲" : "▼"}</span>
          </div>
        </div>
        {ghostLogOpen && (
          <div style={{ maxHeight: 280, overflowY: "auto", padding: 10, display: "grid", gap: 3 }}>
            {ghostLog.length === 0 ? (
              <div style={{ color: "#7a88a8", fontSize: 12, padding: "8px 4px" }}>No transitions yet. Start a session to see ghost phase changes.</div>
            ) : ghostLog.map(entry => {
              const phaseColors: Record<string, string> = { lifting: "#7cc6ff", top: "#4ade80", holding: "#4ade80", lowering: "#fbbf24", ready: "#a78bfa", complete: "#9be7b0", bottom: "#9be7b0", idle: "#7a88a8", unknown: "#7a88a8" };
              const col = phaseColors[entry.phase] ?? "#aab6d3";
              return (
                <div key={entry.id} style={{ background: `${col}10`, borderRadius: 6, padding: "5px 10px", border: `1px solid ${col}22` }}>
                  <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                    <span style={{ fontSize: 10, color: "#7a88a8", fontFamily: "monospace", flexShrink: 0 }}>{entry.time}</span>
                    <span style={{ fontSize: 10, fontWeight: 700, padding: "1px 6px", borderRadius: 4, background: `${col}22`, color: col, flexShrink: 0 }}>{entry.phase.toUpperCase()}</span>
                    <span style={{ fontSize: 10, color: "#7a88a8", flexShrink: 0 }}>rep {entry.rep}</span>
                    <span style={{ fontSize: 10, color: col, flexShrink: 0 }}>{entry.score}%</span>
                    <span style={{ fontSize: 11, color: "#aab6d3", flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{entry.detail}</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* ── REP CYCLE DEBUG LOG ── */}
      <div style={{ background: "#0a0f1e", borderRadius: 12, border: "1px solid rgba(74,222,128,0.2)", marginBottom: 8 }}>
        <div onClick={() => setRepCycleOpen(v => !v)} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "10px 16px", background: "rgba(74,222,128,0.04)", borderBottom: repCycleOpen ? "1px solid rgba(74,222,128,0.1)" : "none", cursor: "pointer" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <span style={{ fontSize: 11, fontWeight: 700, color: "#4ade80", textTransform: "uppercase", letterSpacing: "0.08em" }}>REP CYCLE LOG</span>
            <span style={{ fontSize: 11, color: "#7a88a8" }}>{repCycleLog.length} events</span>
            <span style={{ fontSize: 10, color: "#4ade80", opacity: 0.7 }}>metric · thresh · physioTarget · encourage · romMin · romNorm</span>
          </div>
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <button onClick={e => { e.stopPropagation(); const text = repCycleLog.map(e => `[${e.time}] [${e.event}] rep=${e.repCount} | ${e.detail}`).join("\n"); copyToClipboard(text); }} style={{ background: "rgba(74,222,128,0.15)", color: "#4ade80", border: "1px solid rgba(74,222,128,0.3)", borderRadius: 6, padding: "3px 12px", fontSize: 11, fontWeight: 700, cursor: "pointer" }}>Copy</button>
            <button onClick={e => { e.stopPropagation(); repCycleLogRef.current=[]; setRepCycleLog([]); }} style={{ background: "rgba(255,255,255,0.05)", color: "#7a88a8", border: "none", borderRadius: 6, padding: "3px 10px", fontSize: 11, cursor: "pointer" }}>Clear</button>
            <span style={{ color: "#7a88a8", fontSize: 12 }}>{repCycleOpen ? "▲" : "▼"}</span>
          </div>
        </div>
        {repCycleOpen && (
          <div style={{ maxHeight: 400, overflowY: "auto", padding: 10, display: "grid", gap: 4 }}>
            {repCycleLog.length === 0 ? (
              <div style={{ color: "#7a88a8", fontSize: 12, padding: "8px 4px" }}>No rep events yet. Begin a session and perform reps.</div>
            ) : repCycleLog.map(entry => {
              const isHold = entry.event === "HOLD START";
              const col = isHold ? "#4ade80" : entry.event === "REP COMPLETE" ? "#7cc6ff" : "#ff8f8f";
              const metricAboveTarget = entry.metricValue !== null && entry.targetThreshold !== null && entry.metricValue >= entry.targetThreshold;
              const metricAboveEncourage = entry.encourageThreshold !== null && entry.metricValue !== null && entry.metricValue >= entry.encourageThreshold;
              return (
                <div key={entry.id} style={{ background: `${col}10`, borderRadius: 6, padding: "6px 10px", border: `1px solid ${col}20` }}>
                  <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" as const }}>
                    <span style={{ fontSize: 10, color: "#7a88a8", fontFamily: "monospace", flexShrink: 0 }}>{entry.time}</span>
                    <span style={{ fontSize: 11, fontWeight: 700, color: col, padding: "1px 6px", borderRadius: 4, background: `${col}20`, flexShrink: 0 }}>{entry.event}</span>
                    <span style={{ fontSize: 10, color: "#7a88a8", flexShrink: 0 }}>rep {entry.repCount}</span>
                  </div>
                  <div style={{ marginTop: 4, display: "flex", gap: 10, flexWrap: "wrap" as const }}>
                    {/* Metric vs target */}
                    <span style={{ fontSize: 11, color: metricAboveTarget ? "#4ade80" : "#ff8f8f" }}>
                      metric: <strong>{entry.metricValue?.toFixed(1) ?? "?"}°</strong>
                    </span>
                    <span style={{ fontSize: 11, color: "#7cc6ff" }}>
                      thresh: <strong>{entry.targetThreshold?.toFixed(1) ?? "?"}°</strong>
                    </span>
                    {/* Physio override indicator */}
                    <span style={{ fontSize: 11, color: entry.romTargetDegrees !== null ? "#d29922" : "#484f58" }}>
                      physio: <strong>{entry.romTargetDegrees !== null ? `${entry.romTargetDegrees}°` : "population"}</strong>
                    </span>
                    {/* Encourage threshold */}
                    <span style={{ fontSize: 11, color: entry.encourageThreshold !== null ? (metricAboveEncourage ? "#3fb950" : "#a78bfa") : "#484f58" }}>
                      push-to: <strong>{entry.encourageThreshold !== null ? `${entry.encourageThreshold}°` : "—"}</strong>
                      {metricAboveEncourage && <span style={{ color: "#3fb950", marginLeft: 4 }}>✓ reached</span>}
                    </span>
                    {/* Population reference values */}
                    <span style={{ fontSize: 11, color: "#ffcc80" }}>romMin: <strong>{entry.romAcceptableMin ?? "?"}°</strong></span>
                    <span style={{ fontSize: 11, color: "#a78bfa" }}>norm: <strong>{entry.romNormDegrees ?? "?"}°</strong></span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* ── DEBUG LOG ── */}
      <div style={{ background: "#0a0f1e", borderRadius: 12, border: "1px solid rgba(124,198,255,0.15)", overflow: "hidden" }}>
        <div
          onClick={() => setDebugOpen(v => !v)}
          style={{
            display: "flex", justifyContent: "space-between", alignItems: "center",
            padding: "10px 16px", background: "rgba(124,198,255,0.04)",
            borderBottom: debugOpen ? "1px solid rgba(124,198,255,0.1)" : "none",
            cursor: "pointer"
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <span style={{ fontSize: 11, fontWeight: 700, color: "#7cc6ff", textTransform: "uppercase", letterSpacing: 0.8 }}>Debug Log</span>
            <span style={{ fontSize: 11, color: "#7a88a8" }}>{debugLog.length} entries</span>
          </div>
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <button
              onClick={(e) => {
                e.stopPropagation();
                const snapshot = [
                  "=== AI PHYSIO DEBUG SNAPSHOT ===",
                  "Time: " + new Date().toISOString(),
                  "Engine: " + inferenceLoop.engineStatus,
                  "Phase: " + inferenceLoop.phase,
                  "RepCount: " + inferenceLoop.repCount + " / " + (currentPrescription?.repTarget ?? "?"),
                  "Exercise: " + (currentQueueItem?.displayName ?? "none"),
                  "Patient: " + patientProfile.type + " session#" + patientProfile.sessionNumber,
                  "Framing: " + framingPanelState.severity + " — " + framingPanelState.message,
                  "Coaching msg: " + (coachingPanelState.message ?? "none") + " [" + coachingPanelState.source + "]",
                  "API Status: " + aiEngineStatus,
                  "",
                  "=== DEBUG LOG (newest first) ===",
                  ...debugLog.map(e => "[" + e.timestamp + "] [" + e.level.toUpperCase() + "] [" + e.category + "] " + e.message + (e.detail ? " | " + e.detail.slice(0, 200) : ""))
                ].join("\n");
                copyToClipboard(snapshot);
              }}
              style={{ background: "rgba(155,231,176,0.15)", color: "#9be7b0", border: "1px solid rgba(155,231,176,0.3)", borderRadius: 6, padding: "3px 12px", fontSize: 11, fontWeight: 700, cursor: "pointer" }}>
              📋 Copy Snapshot
            </button>
            <button
              onClick={(e) => {
                e.stopPropagation();
                const text = debugLog.map(e => "[" + e.timestamp + "] [" + e.level.toUpperCase() + "] [" + e.category + "] " + e.message + (e.detail ? "\n  " + e.detail : "")).join("\n");
                copyToClipboard(text);
              }}
              style={{ background: "rgba(124,198,255,0.1)", color: "#7cc6ff", border: "1px solid rgba(124,198,255,0.2)", borderRadius: 6, padding: "3px 12px", fontSize: 11, cursor: "pointer" }}>
              Copy Log
            </button>
            <button onClick={(e) => { e.stopPropagation(); globalDebugLog = []; setDebugLog([]); }}
              style={{ background: "rgba(255,255,255,0.05)", color: "#7a88a8", border: "none", borderRadius: 6, padding: "3px 10px", fontSize: 11, cursor: "pointer" }}>
              Clear
            </button>
            <span style={{ color: "#7a88a8", fontSize: 12 }}>{debugOpen ? "▲" : "▼"}</span>
          </div>
        </div>

        {debugOpen && (
          <div style={{ maxHeight: 380, overflowY: "auto", padding: 10, display: "grid", gap: 3 }}>
            {debugLog.length === 0 ? (
              <div style={{ color: "#7a88a8", fontSize: 12, padding: "8px 4px" }}>
                No entries. Click Test to verify API, then begin a session.
              </div>
            ) : (
              debugLog.map((entry) => {
                const s = LOG_COLORS[entry.level];
                const isExpanded = expandedLogId === entry.id;
                return (
                  <div key={entry.id}
                    onClick={() => setExpandedLogId(isExpanded ? null : (entry.detail ? entry.id : null))}
                    style={{ background: s.bg, borderRadius: 6, padding: "5px 10px", cursor: entry.detail ? "pointer" : "default", border: `1px solid ${isExpanded ? s.color + "33" : "transparent"}` }}
                  >
                    <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                      <span style={{ fontSize: 10, color: "#7a88a8", fontFamily: "monospace", flexShrink: 0 }}>{entry.timestamp}</span>
                      <span style={{ fontSize: 10, fontWeight: 700, padding: "1px 6px", borderRadius: 4, background: `${s.color}22`, color: s.color, flexShrink: 0 }}>{s.label}</span>
                      <span style={{ fontSize: 10, color: "#7a88a8", flexShrink: 0 }}>{entry.category}</span>
                      <span style={{ fontSize: 12, color: "white", flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: isExpanded ? "normal" : "nowrap" }}>{entry.message}</span>
                      {entry.detail && <span style={{ fontSize: 10, color: "#7a88a8", flexShrink: 0 }}>{isExpanded ? "▲" : "▼"}</span>}
                    </div>
                    {isExpanded && entry.detail && (
                      <div style={{ marginTop: 6, padding: "8px 10px", background: "rgba(0,0,0,0.3)", borderRadius: 6, fontSize: 11, color: "#aab6d3", fontFamily: "monospace", lineHeight: 1.6, whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
                        {entry.detail}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        )}
      </div>

      </>)}

      {/* ── RECORD NEW: the script while recording, then the operator's check ── */}
      {capture && !captureCheck && (
        <CaptureBanner capture={capture} planned={capturePlan} step={captureStep} onStep={setCaptureStep}
          canFinish={sessionQueue.sessionStarted} onFinish={() => { void endSession(true, { status: "completed" }); }}
          video={capture.video ? videoUi ?? { filming: false, usedS: 0, maxS: capture.video.maxSeconds } : null} />
      )}
      {capture && captureCheck && prescriptionId && (
        <CaptureCheck capture={capture} planned={capturePlan} sessionId={prescriptionId} index={0} reached={captureStep} />
      )}

      {/* ── END SESSION: save and finish later, or finish now ── */}
      {endDialog && (
        <div role="dialog" aria-modal="true" aria-labelledby="endTitle" style={{
          position: "fixed", inset: 0, zIndex: 50, background: "rgba(5,8,18,0.75)",
          display: "flex", alignItems: "center", justifyContent: "center", padding: 16,
        }}>
          <div style={{ width: "100%", maxWidth: 520, background: "#141A2E", border: "1px solid rgba(255,255,255,0.1)", borderRadius: 20, padding: 28, display: "flex", flexDirection: "column", gap: 16 }}>
            <div id="endTitle" style={{ fontSize: 26, fontWeight: 800, color: "white" }}>End your session?</div>
            <div style={{ fontSize: 17, color: "#C9D2EE", lineHeight: 1.4 }}>
              {doneIdx.length} of {fullQueue.length} exercise{fullQueue.length !== 1 ? "s" : ""} finished.
              {doneIdx.length < fullQueue.length ? " You can save and finish the rest later today." : ""}
            </div>
            {doneIdx.length < fullQueue.length && (
              <button onClick={() => { writeDebugLog("info", "SESSION", "End dialog: Finish later tapped"); endSession(true, { status: "paused", reason: "ended" }); }} style={{
                background: "#3FB950", color: "#08240F", border: "none", borderRadius: 14, padding: "16px 20px", fontSize: 20, fontWeight: 800, cursor: "pointer", textAlign: "left",
              }}>
                Save and finish later
                <div style={{ fontSize: 14, fontWeight: 600, marginTop: 2 }}>Open your link again today to carry on.</div>
              </button>
            )}
            <button onClick={() => { writeDebugLog("info", "SESSION", "End dialog: Finish now tapped"); endSession(true, { status: "completed" }); }} style={{
              background: "rgba(255,255,255,0.06)", color: "#EEF2FF", border: "1px solid rgba(255,255,255,0.12)", borderRadius: 14, padding: "14px 20px", fontSize: 18, fontWeight: 700, cursor: "pointer", textAlign: "left",
            }}>
              Finish now
              <div style={{ fontSize: 14, fontWeight: 500, color: "#AEB8D6", marginTop: 2 }}>Anything not done is recorded as not done.</div>
            </button>
            <button onClick={() => { writeDebugLog("info", "SESSION", "End dialog: carried on"); setEndDialog(false); }} style={{
              background: "transparent", color: "#AEB8D6", border: "none", padding: 8, fontSize: 16, cursor: "pointer",
            }}>
              Keep going
            </button>
          </div>
        </div>
      )}

      {/* ── REST SCREEN OVERLAY ── */}
      {restScreen && (
        <RestScreenOverlay
          restMs={restScreen.restMs}
          label={restScreen.label}
          onDone={() => { setRestScreen(null); restScreen.onDone(); }}
        />
      )}

      {feedbackAsk && <QuestionnaireOverlay ready={feedbackListen} onAsk={onAskQuestion} onDone={onQuestionnaire} />}

      {/* ── POST-SESSION SUMMARY OVERLAY ── */}
      {sessionSummary && !feedbackAsk && (
        <SessionSummaryOverlay
          summary={sessionSummary}
          sessionTitle={sessionTitle}
          showLogs={coach.showSessionDetails || !prescriptionId}
          doneLabel={portalActive ? "Back to my portal" : undefined}
          onDone={() => {
            setSessionSummary(null);
            // v0.63.2 (the owner, saving to finish later: no way back to the portal). It went to the old /patient page.
            if (prescriptionId) window.location.href = portalActive ? "/portal" : "/";
          }}
          onViewLogs={() => {
            setSessionSummary(null);
            // Overlay dismissed — debug panels are now visible underneath
          }}
        />
      )}

      {/* ── MOVEMENT TIMELINE ── (v0.33.1: with the other details, hidden unless the clinic shows them) */}
      {(coach.showSessionDetails || !prescriptionQueue?.length) && <MovementTimelinePanel defaultOpen={true} />}

      <style>{`
        @keyframes wave {
          0%, 100% { transform: scaleY(0.4); opacity: 0.5; }
          50% { transform: scaleY(1); opacity: 1; }
        }
        @keyframes ledBlink { 0%, 100% { opacity: 1; } 50% { opacity: 0.2; } }
        @keyframes ledGlow { 0%, 100% { opacity: 1; } 50% { opacity: 0.55; } }
        @keyframes pulse {
          0%, 100% { opacity: 1; }
          50% { opacity: 0.4; }
        }
      `}</style>
    </div>
  );
}
