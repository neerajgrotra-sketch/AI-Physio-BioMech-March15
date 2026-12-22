// ============================================================
// lib/coaching/useCoachingBrain.ts
// Version: module-2-v1 (immediate rep cues + hesitation fix)
// ============================================================
// AI coaching brain — clean rewrite.
//
// Key design decisions:
//
// 1. ONE API CALL AT A TIME
//    A single pendingCallRef tracks the active call.
//    New triggers cancel lower-priority pending calls.
//    Higher-priority triggers (rep_failed) always fire.
//
// 2. HOLD CUES ARE DETERMINISTIC
//    Hold phase cues come from prescription.coaching strings,
//    not from Claude. This eliminates the hold/rep_failed race
//    where both fired within milliseconds of each other.
//
// 3. PHASE-CHANGE CLEARING
//    When phase changes, the coaching panel clears immediately.
//    No stale "Hold at the top" persisting into lowering phase.
//
// 4. ALWAYS SPEAK ON REP COMPLETE
//    Claude is instructed to always return a brief cue after
//    a rep, even if it is just "Good." Silence is only allowed
//    for observation triggers.
//
// 5. TRIGGER PRIORITY
//    rep_failed (5) > rep_completed (4) > exercise_started (3)
//    > hesitation_detected (2) > observation_ready (1)
//    Lower-priority calls are dropped if a higher one is queued.
//
// 6. RATE LIMITING
//    Separate clocks for coaching vs framing.
//    Minimum 5s between coaching calls except rep_failed
//    which always fires.
// ============================================================

import { missWords, ruleFor, sideForMetric } from "@/lib/exercises/rulebook";
import { holdWords, repCountLine } from "@/lib/coaching/repCount";
import { armUpLine, leanOf } from "@/lib/exercises/bendArm";
import { COACH_NAME } from "@/lib/coach/leena";
import { noteLine } from "@/lib/brief/brief";
import { watchLine } from "@/lib/brief/watchFor";
import { aimLine } from "@/lib/coach/planFacts";
import { introLine } from "@/lib/coaching/introText";
import { countdownLine } from "@/lib/voice/countdown";
import { useRef, useState, useCallback } from "react";

import { ObservationBuffer } from "@/lib/coaching/ObservationBuffer";
import {
  assembleClinicalContext,
  createSilenceGateState,
  updateSilenceGate,
  isSilenceWindowActive,
  type CoachingTrigger,
  type SilenceGateState
} from "@/lib/coaching/clinicalContextAssembler";
import {
  buildCoachingPrompt,
  parseCoachingResponse
} from "@/lib/coaching/coachingPromptBuilder";

import type { PatientProfile, ExerciseSessionContext } from "@/lib/patient/patientTypes";
import type { ExercisePrescription } from "@/lib/types/exercise";
import type { Observation } from "@/lib/coaching/types";
import { recordMessage, recordVoiceEvent } from "@/lib/debug/movementTimeline";
import { voice } from "@/lib/voice/voice";
import { sayInSet, setVoiceBound } from "@/lib/voice/setChannel";
import type { SetKind } from "@/lib/conductor/setVoice";
import type { VoiceSource } from "@/lib/voice/director";

// ============================================================
// CONSTANTS
// ============================================================

const API_TIMEOUT_MS = 5000;
const HESITATION_THRESHOLD_MS = 12000;
const MIN_COACHING_INTERVAL_MS = 3000;
const NOTE_FRESH_MS = 15000; // a kept-back AI remark is said within this, or forgotten
const NOTE_PAUSE_MS = 1200;  // ...when the patient has rested this long between reps
const MIN_OBSERVATION_INTERVAL_MS = 15000;

// Priority values — higher number = higher priority
const TRIGGER_PRIORITY: Record<CoachingTrigger, number> = {
  rep_failed:        5,
  exercise_completing: 4,
  rep_completed:     4,
  exercise_started:  3,
  hold_started:      2,
  hesitation_detected: 2,
  coach_note: 1,
  observation_ready: 1
};

// The live session record (lib/coaching/sessionLedger.ts), set by the session
// screen: every AI prompt starts with it, so the AI coaches from what the
// camera actually saw (v0.15.0).
let liveSummary: (() => string) | null = null;
export function setCoachContext(fn: (() => string) | null) { liveSummary = fn; }
const withLive = (prompt: string) => {
  const live = liveSummary?.();
  return live ? `LIVE SESSION (what the camera has measured so far):\n${live}\n\n${prompt}` : prompt;
};

// ============================================================
// VOICE SYNTHESIS
// ============================================================
// Browser speech synthesis for spoken coaching cues.
// Speaks the coaching message when it is set.
// Respects a minimum silence window between utterances.
// Automatically cancelled when a new message arrives.
// ============================================================

// v0.14.0: everything goes through the session's one voice (lib/voice):
// it decides whether the line fits the moment, waits its turn, or is dropped.
// This used to cancel whatever was being said and speak straight away.
// v0.47.0 (the Session Brief): the physio's note on the exercise is said as written, straight after its intro.
let introNote: string | null = null;
// v0.48.0 (S2): and what the physio asked her to watch for.
let introWatch: string | null = null;
// v0.140.0: the fixed announcement (lib/coaching/announce.ts) said in place of the AI's intro.
let introAnnounce: string | null = null;

function speakMessage(text: string, source: VoiceSource = "ai") {
  // v0.104.2: no greeting in the intro (the session is under way), and nothing said twice.
  if (source === "intro") {
    text = introLine(introAnnounce ?? text, introNote ? noteLine(introNote) : null, introWatch);
    introNote = null; introWatch = null; introAnnounce = null;
  }
  // v0.108.0: during a set the conductor picks (lib/conductor/setVoice.ts); the intro and the last rep's celebration are
  // the opening's and the session's own.
  const kind: SetKind | null = source === "rep" ? "praise" : source === "ai" ? "remark" : source === "wrapup" ? "wrapup" : null;
  const ok = kind ? sayInSet({ kind, text, source, tag: kind === "praise" ? "rep" : undefined }, { source, text }) : voice.say({ source, text });
  if (ok) {
    const estimatedDurationMs = Math.round((text.length / 15) * 1000);
    recordVoiceEvent({ event: "spoken", text, nowMs: Date.now(), durationEstimateMs: estimatedDurationMs });
  }
}

/** Which voice a coaching call speaks with: the intro, a failed rep, or a remark. */
function sourceFor(trigger: string): VoiceSource {
  return trigger === "exercise_started" ? "intro" : trigger === "rep_failed" ? "rep"
    : trigger === "exercise_completing" ? "wrapup" : "ai";
}

function cancelSpeech() {
  // Only the coach's own waiting lines; the one being said (the last rep's
  // praise) finishes, and the next exercise's intro follows it. The session's
  // other voices (positioning, the range check) are the director's business.
  voice.stopOwn(["ai", "rep", "hold", "count", "intro"], "coach reset", false);
}

// ============================================================
// CUE ROTATION HELPERS
// ============================================================
// All cue selection is deterministic — no API call.
// Rotation is index-based so the same rep always gets the
// same cue within a session (consistent, not random).
// ============================================================

const FALLBACK_SUCCESS_CUES = [
  "Good.",
  "That's it.",
  "Nice.",
  "Well done.",
  "Good rep.",
];

/** v0.146.0: the hold's word when it isn't counted in numbers, and how soon after one it may be said again (a hold that
 *  restarts within this, the tracking flickering, says nothing more). */
export const HOLD_WORD = "Hold.";
export const HOLD_RESAY_MS = 4000;

const FALLBACK_HOLD_CUES = [
  "Hold it there.",
  "Hold there.",
  "Stay there.",
  "Good, hold.",
  "Keep it up.",
];

const HESITATION_CUES = [
  "Take your time — begin when ready.",
  "Whenever you're ready.",
  "No rush — start when you feel ready.",
  "Ready when you are.",
  "Take a breath and go when ready.",
];

/** Pick from an array by rep index. Falls back to fallbacks if array is empty. */
function pickCue(variants: string[], fallbacks: string[], index: number): string {
  const pool = variants.length > 0 ? variants : fallbacks;
  return pool[index % pool.length];
}

function getImmediateRepCue(
  repNumber: number,   // 0-indexed rep just completed
  repTarget: number,
  failedRepCount: number,
  successVariants: string[],
  successFirst?: string
): string {
  const completedCount = repNumber + 1; // 1-indexed for display

  // First rep — use success_first from DB if available
  if (repNumber === 0) {
    if (successFirst) return successFirst;
    return failedRepCount > 0
      ? "Good — that one counted."
      : "Good form on the first one.";
  }

  // Final rep
  if (completedCount === repTarget) {
    return "That's all of them. Well done.";
  }

  // Halfway milestone
  if (repTarget >= 4 && completedCount === Math.floor(repTarget / 2)) {
    return "Halfway there.";
  }

  // Second to last
  if (completedCount === repTarget - 1) {
    return "One more.";
  }

  // Rotate through DB success_rotating variants
  return pickCue(successVariants, FALLBACK_SUCCESS_CUES, repNumber);
}

// ============================================================
// COACHING PANEL STATE
// ============================================================

export type CoachingPanelState = {
  message: string | null;
  tone: "encouraging" | "corrective" | "neutral" | "urgent";
  isThinking: boolean;
  source: "ai" | "fallback" | "deterministic" | "idle";
  setAtMs: number;
};

function createIdleState(): CoachingPanelState {
  return {
    message: null,
    tone: "neutral",
    isThinking: false,
    source: "idle",
    setAtMs: 0
  };
}

// ============================================================
// HOOK
// ============================================================

export function useCoachingBrain() {
  // Observation buffer
  const observationBufferRef = useRef(new ObservationBuffer());

  // Silence gate
  const silenceGateRef = useRef<SilenceGateState>(createSilenceGateState());

  // Active call tracking
  const activeCallIdRef = useRef<string | null>(null);
  const activePriorityRef = useRef<number>(0);

  // Rate limiting — separate from framing
  const lastCoachingCallAtMsRef = useRef<number>(0);
  const lastObservationCallAtMsRef = useRef<number>(0);

  // Hesitation tracking
  const lastRepCompletedAtMsRef = useRef<number | null>(null);
  const hesitationExRef = useRef<string | null>(null);
  const hesitationFiredRef = useRef(false);
  // v0.16.1 (run A-30156354, a patient moving fast): an AI remark that arrives
  // while the patient is mid-rep waits here for their next pause, or rides on
  // the next rep's praise, instead of being dropped.
  const pendingNoteRef = useRef<{ text: string; at: number } | null>(null);
  const lastRepFailedRef = useRef(false);
  const lastHoldSaidRef = useRef(0); // v0.146.0: when the hold word was last said
  const readySinceRef = useRef<number | null>(null);

  // Phase tracking for clearing
  const lastPhaseFedRef = useRef<string>("ready");

  // Track rep count for immediate completion cues
  const repCountAtLastCompletionRef = useRef<number>(0);

  // Track when exercise started to protect intro speech
  const exerciseStartedAtMsRef = useRef<number>(0);

  // Track when exercise_completing fired to protect its speech
  const exerciseCompletingFiredAtMsRef = useRef<number>(0);

  // Phase at the time each call was triggered
  // Used to expire responses that arrive after phase has changed
  const phaseAtCallRef = useRef<string>("ready");

  // Voice enabled state
  const voiceEnabledRef = useRef<boolean>(true);

  // Timeout handle
  const timeoutHandleRef = useRef<number | null>(null);

  // Panel state
  const [panelState, setPanelState] = useState<CoachingPanelState>(createIdleState());

  // ----------------------------------------------------------
  // RESET
  // ----------------------------------------------------------

  const reset = useCallback(() => {
    observationBufferRef.current = new ObservationBuffer();
    silenceGateRef.current = createSilenceGateState();
    activeCallIdRef.current = null;
    activePriorityRef.current = 0;
    lastCoachingCallAtMsRef.current = 0;
    lastObservationCallAtMsRef.current = 0;
    lastRepCompletedAtMsRef.current = null;
    hesitationFiredRef.current = false;
    pendingNoteRef.current = null;
    lastRepFailedRef.current = false;
    lastPhaseFedRef.current = "ready";

    if (timeoutHandleRef.current !== null) {
      window.clearTimeout(timeoutHandleRef.current);
      timeoutHandleRef.current = null;
    }

    cancelSpeech();
    setPanelState(createIdleState());
  }, []);

  // ----------------------------------------------------------
  // CLEAR PANEL
  // Called when phase changes to avoid stale messages
  // ----------------------------------------------------------

  const clearPanel = useCallback(() => {
    setPanelState(createIdleState());
  }, []);

  // ----------------------------------------------------------
  // CALL CLAUDE
  // Async — never blocks frame loop.
  // ----------------------------------------------------------

  const callClaude = useCallback(async (params: {
    callId: string;
    prompt: string;
    fallbackText: string | null;
    trigger: CoachingTrigger;
    nowMs: number;
    phaseAtTrigger: string;
  }) => {
    const { callId, prompt, fallbackText, trigger, nowMs, phaseAtTrigger } = params;

    // Show thinking indicator only for important triggers
    if (trigger === "rep_failed" || trigger === "exercise_started") {
      setPanelState(prev => ({ ...prev, isThinking: true }));
    }

    // Set up timeout
    if (timeoutHandleRef.current !== null) {
      window.clearTimeout(timeoutHandleRef.current);
    }

    timeoutHandleRef.current = window.setTimeout(() => {
      if (activeCallIdRef.current !== callId) return;

      activeCallIdRef.current = null;
      activePriorityRef.current = 0;
      timeoutHandleRef.current = null;

      if (fallbackText) {
        const fbMs = Date.now();
        recordMessage({ source: "fallback", trigger, text: fallbackText, tone: "neutral", nowMs: fbMs });
        setPanelState({ message: fallbackText, tone: "neutral", isThinking: false, source: "fallback", setAtMs: fbMs });
        if (voiceEnabledRef.current) speakMessage(fallbackText, sourceFor(trigger));
      } else {
        setPanelState(prev => ({ ...prev, isThinking: false }));
      }
    }, API_TIMEOUT_MS);

    try {
      const response = await fetch("/api/coach", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt,
          // Live cues need to land while they still fit the moment: the fast model.
          fast: trigger === "coach_note" || trigger === "rep_failed" || trigger === "hesitation_detected",
          system:
            `You are ${COACH_NAME}, a warm physiotherapy coach, talking to the patient like a real person. You make coaching decisions during live exercise sessions. Always respond with valid JSON only. Be concise — coaching cues must be short.`
        })
      });

      // Clear timeout
      if (timeoutHandleRef.current !== null) {
        window.clearTimeout(timeoutHandleRef.current);
        timeoutHandleRef.current = null;
      }

      // Check if still current
      if (activeCallIdRef.current !== callId) return;

      activeCallIdRef.current = null;
      activePriorityRef.current = 0;

      if (!response.ok) throw new Error("API " + response.status);

      const data = await response.json();
      const rawText = data.text ?? "";
      const parsed = parseCoachingResponse(rawText);

      if (!parsed || !parsed.speak || !parsed.text) {
        // Claude chose not to speak — clear thinking indicator
        setPanelState(prev => ({ ...prev, isThinking: false }));
        return;
      }

      // Expire response if it arrived too late to be contextually relevant.
      // Different triggers have different expiry rules.
      const currentPhase = lastPhaseFedRef.current;
      const isPhaseIndependent =
        trigger === "exercise_started" ||
        trigger === "exercise_completing" ||
        trigger === "rep_failed";

      // Active movement phases — patient is mid-rep
      const activeMovementPhases = ["lifting", "top", "holding"];

      let isExpired = false;

      if (!isPhaseIndependent) {
        if (trigger === "rep_completed") {
          // rep_completed: expire only if patient is actively holding again
          // 'lifting' (0.3-0.5s) and 'top' (instant) are brief enough that
          // feedback arriving then is still contextually relevant
          // Only expire when clearly into the next hold
          isExpired = currentPhase === "holding";
        } else if (trigger === "hold_started") {
          // hold_started: expire if no longer holding
          isExpired = currentPhase !== "holding";
        } else if (trigger === "coach_note") {
          // a remark between reps: stale once the patient is up again
          isExpired = activeMovementPhases.includes(currentPhase);
        } else if (trigger === "hesitation_detected") {
          // hesitation: expire if patient has started moving
          isExpired = currentPhase !== "ready";
        } else {
          // Default: expire if phase changed at all
          isExpired = currentPhase !== phaseAtTrigger;
        }
      }

      if (isExpired && trigger === "coach_note") {
        // v0.108.0: bound, the conductor keeps it for the next pause.
        if (setVoiceBound()) { if (voiceEnabledRef.current) sayInSet({ kind: "remark", text: parsed.text, tag: "note", maxWaitMs: NOTE_FRESH_MS }, { source: "ai", text: parsed.text }); }
        else pendingNoteRef.current = { text: parsed.text, at: Date.now() };
        setPanelState(prev => ({ ...prev, isThinking: false }));
        return;
      }
      if (isExpired) {
        recordMessage({
          source: "ai",
          trigger: trigger + "_EXPIRED",
          text: parsed.text + " [expired]",
          tone: "neutral",
          nowMs: Date.now()
        });
        setPanelState(prev => ({ ...prev, isThinking: false }));
        return;
      }

      // Update silence gate
      silenceGateRef.current = updateSilenceGate(
        silenceGateRef.current,
        trigger,
        nowMs
      );

      const setAtMs = Date.now();
      recordMessage({
        source: "ai",
        trigger,
        text: parsed.text,
        tone: parsed.tone,
        nowMs: setAtMs
      });

      // Speak the message if voice is enabled
      if (voiceEnabledRef.current) {
        if (trigger === "coach_note") {
          const text = parsed.text;
          // v0.108.0: bound, the remark waits in the conductor for a pause (up to NOTE_FRESH_MS), not here.
          sayInSet({ kind: "remark", text, tag: "note", maxWaitMs: NOTE_FRESH_MS },
            { source: "ai", text, maxWaitMs: 1200, onDone: (said) => {
              if (!said) pendingNoteRef.current = { text, at: Date.now() };
            } });
        } else {
          speakMessage(parsed.text, sourceFor(trigger));
        }
      }

      setPanelState({
        message: parsed.text,
        tone: parsed.tone,
        isThinking: false,
        source: "ai",
        setAtMs
      });
    } catch {
      if (timeoutHandleRef.current !== null) {
        window.clearTimeout(timeoutHandleRef.current);
        timeoutHandleRef.current = null;
      }

      // Bail only if a newer call has taken over. (The try block clears
      // activeCallIdRef before checking response.ok, so the old check,
      // `!== callId`, always bailed on an API error and left "Thinking…"
      // on screen with nothing said: the exercise looked as if it never
      // started.)
      if (activeCallIdRef.current !== null && activeCallIdRef.current !== callId) return;
      activeCallIdRef.current = null;
      activePriorityRef.current = 0;

      if (fallbackText) {
        recordMessage({ source: "fallback", trigger, text: fallbackText, tone: "neutral", nowMs: Date.now() });
        setPanelState({
          message: fallbackText,
          tone: "neutral",
          isThinking: false,
          source: "fallback",
          setAtMs: Date.now()
        });
        if (voiceEnabledRef.current) speakMessage(fallbackText, sourceFor(trigger));
      } else {
        setPanelState(prev => ({ ...prev, isThinking: false }));
      }
    }
  }, []);

  // ----------------------------------------------------------
  // TRIGGER COACHING DECISION
  // Core gate — decides whether to call Claude
  // ----------------------------------------------------------

  const triggerCoachingDecision = useCallback((params: {
    trigger: CoachingTrigger;
    prescription: ExercisePrescription;
    patientProfile: PatientProfile;
    exerciseContext: ExerciseSessionContext;
    failureReason?: string | null;
    observation?: Observation | null;
    holdElapsedMs?: number | null;
    holdRequiredMs?: number | null;
    nowMs: number;
    note?: string | null;
    fallback?: string | null;
  }) => {
    const {
      trigger,
      prescription,
      patientProfile,
      exerciseContext,
      failureReason = null,
      observation = null,
      holdElapsedMs = null,
      holdRequiredMs = null,
      nowMs
    } = params;

    const priority = TRIGGER_PRIORITY[trigger];

    // Drop lower-priority calls if a higher one is in flight
    if (
      activeCallIdRef.current !== null &&
      priority < activePriorityRef.current
    ) {
      return;
    }

    // Silence gate — rep_failed and exercise_started always bypass
    // coach_note is already rationed by the session record (at most every two reps).
    const bypassSilence =
      trigger === "rep_failed" ||
      trigger === "exercise_started" ||
      trigger === "exercise_completing" ||
      trigger === "coach_note";

    if (
      !bypassSilence &&
      isSilenceWindowActive(silenceGateRef.current, nowMs)
    ) {
      return;
    }

    // Rate limit — rep_failed and exercise_started always bypass
    const bypassRateLimit =
      trigger === "rep_failed" ||
      trigger === "exercise_started" ||
      trigger === "exercise_completing" ||
      trigger === "coach_note";

    if (
      !bypassRateLimit &&
      nowMs - lastCoachingCallAtMsRef.current < MIN_COACHING_INTERVAL_MS
    ) {
      return;
    }

    // Build context and prompt
    const clinicalContext = assembleClinicalContext({
      prescription,
      patientProfile,
      exerciseContext,
      trigger,
      failureReason,
      observation,
      holdElapsedMs,
      holdRequiredMs,
      nowMs,
      note: params.note ?? null
    });

    const prompt = withLive(buildCoachingPrompt(clinicalContext));
    const fallbackText = params.fallback !== undefined ? params.fallback : getFallbackText(trigger, prescription, failureReason);

    const callId = trigger + "-" + nowMs;
    // Only cancel previous call if new trigger has strictly higher priority
    // This allows previous responses to still arrive and display
    // unless something more important superseded them
    if (priority >= activePriorityRef.current) {
      activeCallIdRef.current = callId;
      activePriorityRef.current = priority;
    }
    lastCoachingCallAtMsRef.current = nowMs;
    phaseAtCallRef.current = lastPhaseFedRef.current;

    callClaude({ callId, prompt, fallbackText, trigger, nowMs, phaseAtTrigger: phaseAtCallRef.current });
  }, [callClaude]);

  // ----------------------------------------------------------
  // FEED FRAME
  // Called every frame — feeds observation buffer,
  // detects phase changes, detects hesitation
  // ----------------------------------------------------------

  const feedFrame = useCallback((params: {
    phase: string;
    repCount: number;
    holdElapsedMs: number | null;
    holdRequiredMs: number | null;
    primaryIssue: string;
    armElevation?: number | null;
    prescription: ExercisePrescription;
    patientProfile: PatientProfile;
    exerciseContext: ExerciseSessionContext;
    nowMs: number;
  }) => {
    const {
      phase,
      repCount,
      holdElapsedMs,
      holdRequiredMs,
      primaryIssue,
      armElevation,
      prescription,
      patientProfile,
      exerciseContext,
      nowMs
    } = params;

    const prevPhase = lastPhaseFedRef.current;

    // Phase transition handling
    if (prevPhase !== phase) {
      const staleOnChange =
        (prevPhase === "holding" && phase === "lowering") ||
        (prevPhase === "lowering" && phase === "ready") ||
        (prevPhase === "ready" && phase === "lifting");

      if (staleOnChange) {
        clearPanel();
      }

      // "Now lower" is part of the rep-completed line (onRepCompleted): the
      // rep is counted the moment the hold is done, and two separate cues
      // 100 ms apart cancelled each other.
    }

    lastPhaseFedRef.current = phase;

    // A remark kept back (pendingNoteRef) is said when the patient pauses.
    readySinceRef.current = phase === "ready" ? (readySinceRef.current ?? nowMs) : null;
    const note = pendingNoteRef.current;
    if (note && Date.now() - note.at > NOTE_FRESH_MS) pendingNoteRef.current = null;
    else if (note && readySinceRef.current !== null && nowMs - readySinceRef.current >= NOTE_PAUSE_MS && !voice.busy() && voiceEnabledRef.current) {
      pendingNoteRef.current = null;
      sayInSet({ kind: "remark", text: note.text, tag: "note" }, { source: "ai", text: note.text, maxWaitMs: 800 });
    }

    // Feed observation buffer
    const observations = observationBufferRef.current.add({
      timestampMs: nowMs,
      phase: phase as any,
      repCount,
      holdElapsedMs,
      holdRequiredMs,
      detectedIssues: primaryIssue !== "idle" ? [primaryIssue] : [],
      primaryIssue,
      armElevation
    });

    // Observation-triggered coaching (heavily throttled)
    // Suppress until at least 1 rep has been attempted to avoid
    // premature "stopped_moving" observations at exercise start
    if (
      observations.length > 0 &&
      repCount >= 1 &&
      !isSilenceWindowActive(silenceGateRef.current, nowMs) &&
      nowMs - lastObservationCallAtMsRef.current >= MIN_OBSERVATION_INTERVAL_MS &&
      activeCallIdRef.current === null
    ) {
      const topObservation = observations.reduce((best, obs) =>
        obs.confidence > best.confidence ? obs : best
      );

      lastObservationCallAtMsRef.current = nowMs;

      triggerCoachingDecision({
        trigger: "observation_ready",
        prescription,
        patientProfile,
        exerciseContext,
        observation: topObservation,
        holdElapsedMs,
        holdRequiredMs,
        nowMs
      });
    }

    // Hesitation detection
    // Suppressed after exercise COMPLETE — patient is done,
    // hesitation prompts after completion are confusing
    const exerciseIsComplete = repCount >= prescription.repTarget ||
      phase === "complete";

    // v0.121.0 (run A-22AEC991, the fifth: "Whenever you're ready, lift both arms together." at the start of Left Arm
    // Out): the time since the last rep is this exercise's; the last exercise's final rep doesn't make a new one "hesitating".
    if (hesitationExRef.current !== (prescription.id ?? null)) {
      hesitationExRef.current = prescription.id ?? null;
      lastRepCompletedAtMsRef.current = null;
      hesitationFiredRef.current = false;
    }
    if (
      phase === "ready" &&
      !exerciseIsComplete &&
      lastRepCompletedAtMsRef.current !== null &&
      !hesitationFiredRef.current
    ) {
      const hesitationMs = nowMs - lastRepCompletedAtMsRef.current;
      if (hesitationMs >= HESITATION_THRESHOLD_MS) {
        hesitationFiredRef.current = true;
        // v0.15.0: the AI checks in, from the session record (tired? a
        // pattern of misses?); the old rotating cue is its fallback.
        const hesitationCue = pickCue(HESITATION_CUES, HESITATION_CUES, exerciseContext.repCount);
        triggerCoachingDecision({
          trigger: "hesitation_detected",
          prescription,
          patientProfile,
          exerciseContext,
          nowMs,
          fallback: hesitationCue,
        });
      }
    }

    // Reset hesitation when movement resumes
    if (phase !== "ready") {
      hesitationFiredRef.current = false;
    }
  }, [triggerCoachingDecision, clearPanel]);

  // ----------------------------------------------------------
  // EVENT HANDLERS
  // ----------------------------------------------------------

  const onRepCompleted = useCallback((params: {
    prescription: ExercisePrescription;
    patientProfile: PatientProfile;
    exerciseContext: ExerciseSessionContext;
    nowMs: number;
    /** v0.144.0 (docs/SESSION_SPEC.md, rep count): say the count (lib/coaching/repCount.ts); `good` a really good rep. */
    count?: { good: boolean; numbers?: boolean; held?: boolean } | null;
  }) => {
    lastRepCompletedAtMsRef.current = params.nowMs;
    hesitationFiredRef.current = false;
    lastHoldSaidRef.current = 0; // the next attempt's hold is a new one

    const completedRepNumber = params.exerciseContext.repCount;
    const repTarget = params.prescription.repTarget;
    const failedReps = params.exerciseContext.failedReps;
    const successVariants = params.prescription.coaching.successVariants ?? [];
    const successFirst = params.prescription.coaching.successFirst;

    // IMMEDIATE deterministic rep completion cue — no API call.
    // Uses DB success_rotating variants for per-exercise variation.
    // Win 1: full array rotation instead of always index 0.
    // Win 2: no API call — deterministic cue IS the coaching response.
    const immediateCue = params.count
      ? repCountLine({ n: completedRepNumber + 1, target: repTarget, ...params.count })
      : getImmediateRepCue(
      completedRepNumber,
      repTarget,
      failedReps,
      successVariants,
      successFirst
    );

    const setAtMs = params.nowMs;
    // v0.147.0: a words-only rep with nothing to say (no hold, no praise due) is silent; the screen still shows the count.
    const shown = immediateCue || `${completedRepNumber + 1} of ${repTarget}`;
    recordMessage({ source: "deterministic", trigger: "rep_completed", text: shown, tone: "encouraging", nowMs: setAtMs });

    setPanelState({
      message: shown,
      tone: "encouraging",
      isThinking: false,
      source: "deterministic",
      setAtMs
    });

    lastRepFailedRef.current = false;
    if (voiceEnabledRef.current) {
      // Counted when the hold is done. The hold's own line is stale now, so it
      // stops. The praise is short and says nothing about lowering: a patient
      // moving at their own pace has usually lowered before it could be heard
      // (run A-30156354: "Now lower your arm slowly" came as the arm reached
      // rest). The rep coach says "And down, slowly" if the arm stays up.
      // v0.23.3: the countdown line is left to finish (it ends about when the hold does); the praise follows it.
      voice.stopOwn(["hold", "count"], "rep counted", false);
      const last = completedRepNumber + 1 >= repTarget; // repNumber is 0-indexed
      const note = pendingNoteRef.current;
      const ride = !last && note && Date.now() - note.at <= NOTE_FRESH_MS && note.text.split(/\s+/).length <= 10 ? ` ${note.text}` : "";
      if (ride) pendingNoteRef.current = null;
      // The last rep is a celebration, said even as the session ends.
      const line = (immediateCue + ride).trim();
      if (line) speakMessage(line, last ? "celebrate" : "rep");
    }

    repCountAtLastCompletionRef.current = completedRepNumber;
    // API calls reserved for rep_failed and exercise_started only.
  }, []);

  const onRepFailed = useCallback((params: {
    prescription: ExercisePrescription;
    patientProfile: PatientProfile;
    exerciseContext: ExerciseSessionContext;
    failureReason: string;
    nowMs: number;
  }) => {
    // Cancel any pending lower-priority call
    activeCallIdRef.current = null;
    activePriorityRef.current = 0;

    // Reset hesitation clock after a failure — the rep_failed API call
    // handles this moment. Without this, hesitation fires immediately
    // on the next READY entry because lastRepCompletedAtMsRef still
    // holds the timestamp from the previous successful rep.
    lastRepCompletedAtMsRef.current = params.nowMs;
    hesitationFiredRef.current = true; // suppress until patient attempts next rep
    lastRepFailedRef.current = true;
    voice.stopOwn(["hold", "count"], "rep missed");

    triggerCoachingDecision({
      trigger: "rep_failed",
      ...params
    });
  }, [triggerCoachingDecision]);

  const onHoldStarted = useCallback((params: {
    prescription: ExercisePrescription;
    patientProfile: PatientProfile;
    exerciseContext: ExerciseSessionContext;
    holdRequiredMs: number;
    nowMs: number;
    /** v0.146.0: the hold counted in numbers ("Hold… 3… 2… 1."); false: just "Hold." (the rep count is the number). */
    numbers?: boolean;
    /** v0.147.0: the rep isn't numbered: the hold's words carry the praise and "Last one" (repCount.ts holdWords). */
    words?: boolean;
  }) => {
    // Hold cues are DETERMINISTIC — no API call.
    // Win 1: rotates through holdVariants from DB coaching_strings.hold array
    // so each hold gets a different cue across the set.
    const holdVariants = params.prescription.coaching.holdVariants ?? [];
    const repIndex = params.exerciseContext.repCount;
    const message = pickCue(holdVariants, FALLBACK_HOLD_CUES, repIndex);

    // Only show if not currently showing a more important message
    setPanelState(prev => {
      if (prev.source === "ai" && prev.tone === "corrective") return prev;
      const holdMs = Date.now();
      recordMessage({ source: "deterministic", trigger: "hold_started", text: message, tone: "neutral", nowMs: holdMs });

      // Speak hold cue if voice enabled
      // But don't interrupt if exercise intro was spoken recently (< 4s)
      // Queue it to play after current speech ends instead
      if (voiceEnabledRef.current) {
        // "Hold it there" is about now: it waits for a line of its own rank
        // (the intro, a rep) but cuts the guide's chatter or an AI remark.
        // Once the patient has the rhythm (two reps in, the last one counted,
        // a short hold) it isn't said: they know, and it kept the voice busy
        // when the rep's praise was due (run A-30156354).
        const knowsIt = params.exerciseContext.repCount >= 2 && !lastRepFailedRef.current && params.holdRequiredMs < 3000;
        // v0.22.1 (run A-D72C855F): a hold of 2 s or more is COUNTED, and the count replaces the hold
        // phrase. "Hold it there" took ~1.4 s of a 3 s hold, so "3" and "2" waited behind it and expired:
        // only "1" was ever heard. Now "Hold. 3" (or just "3" once they have the rhythm), then "2", "1".
        const holdMs = params.holdRequiredMs;
        const secs = Math.floor(holdMs / 1000);
        // v0.146.0 (run on 2026-12-22: the browser voice's count ran 1.5 s past every hold, was cut before "1", and the
        // rep's own number came straight after: "Hold… 3… 2…" then "One."): by default the hold is the word alone and
        // the rep count (lib/coaching/repCount.ts) is the only number. Said once per attempt (HOLD_RESAY_MS).
        if (params.numbers === false) {
          if (params.nowMs - lastHoldSaidRef.current >= HOLD_RESAY_MS) {
            lastHoldSaidRef.current = params.nowMs;
            const words = params.words ? holdWords(params.exerciseContext.repCount + 1, params.prescription.repTarget, holdMs) : HOLD_WORD;
            sayInSet({ kind: "hold", text: words, tag: "hold" }, { source: "hold", text: words, interrupt: true });
          }
        } else if (secs >= 2) {
          // v0.23.3 (run A-1B0CD2D1): ONE line, paced by the voice itself. Separate numbers each took ~1.2 s to
          // play and queued behind one another, so in a 2 s hold the "1" was dropped or cut every time.
          const text = countdownLine(secs, !knowsIt);
          sayInSet({ kind: "hold", text, tag: "count" }, { source: "hold", text, interrupt: true });
        } else if (!knowsIt) {
          sayInSet({ kind: "hold", text: message, tag: "hold" }, { source: "hold", text: message, interrupt: true });
        }
      }

      return {
        message,
        tone: "neutral",
        isThinking: false,
        source: "deterministic",
        setAtMs: holdMs
      };
    });
  }, []);

  const onExerciseStarted = useCallback((params: {
    prescription: ExercisePrescription;
    patientProfile: PatientProfile;
    exerciseContext: ExerciseSessionContext;
    nowMs: number;
    /** v0.140.0: the fixed announcement, said in place of the AI's intro. */
    announce?: string | null;
  }) => {
    reset();
    introAnnounce = params.announce ?? null;
    repCountAtLastCompletionRef.current = 0;
    exerciseStartedAtMsRef.current = params.nowMs;
    introNote = params.prescription.brief?.note ?? null;
    // v0.85.0 (C2): with today's plan, its aim is said in place of "I'll keep an eye on…".
    const plan = params.prescription.brief?.plan;
    introWatch = plan ? aimLine(plan) : watchLine(params.prescription.brief?.watch ?? []);
    // The intro is being written: the guide's narration waits for it.
    voice.reserve("intro", API_TIMEOUT_MS + 500);
    triggerCoachingDecision({
      trigger: "exercise_started",
      ...params
    });
  }, [reset, triggerCoachingDecision]);

  const onExerciseCompleting = useCallback((params: {
    prescription: ExercisePrescription;
    patientProfile: PatientProfile;
    exerciseContext: ExerciseSessionContext;
    nowMs: number;
  }) => {
    exerciseCompletingFiredAtMsRef.current = params.nowMs;
    triggerCoachingDecision({
      trigger: "exercise_completing",
      ...params
    });
  }, [triggerCoachingDecision]);

  // Voice toggle — exposed so SessionRunner can add a UI control
  const setVoiceEnabled = useCallback((enabled: boolean) => {
    voiceEnabledRef.current = enabled;
    if (!enabled) cancelSpeech();
  }, []);

  const isVoiceEnabled = () => voiceEnabledRef.current;

  // Between reps, when the session record shows something worth a word
  // (SessionLedger.noteDue). The AI may choose to say nothing.
  const onCoachNote = useCallback((params: {
    prescription: ExercisePrescription;
    patientProfile: PatientProfile;
    exerciseContext: ExerciseSessionContext;
    note: string;
    nowMs: number;
  }) => {
    triggerCoachingDecision({ trigger: "coach_note", ...params, fallback: null });
  }, [triggerCoachingDecision]);

  return {
    panelState,
    feedFrame,
    onRepCompleted,
    onRepFailed,
    onHoldStarted,
    onExerciseStarted,
    onExerciseCompleting,
    onCoachNote,
    reset,
    setVoiceEnabled,
    isVoiceEnabled
  };
}

// ============================================================
// FALLBACK TEXT
// Deterministic text used when Claude times out.
// Drawn from prescription coaching strings.
// ============================================================

/** The words for a moment when the AI has none (a miss: lib/exercises/rulebook.ts `misses` describes them, rulebook.test.ts checks). */
export function getFallbackText(
  trigger: CoachingTrigger,
  prescription: ExercisePrescription,
  failureReason: string | null
): string | null {
  switch (trigger) {
    // rep_completed and hesitation_detected are now fully deterministic —
    // they never reach Claude so no fallback needed.
    case "rep_completed":
      return null;

    case "rep_failed": {
      // v0.122.0 (rulebook R2): the exercise's rule says the words for each miss (lib/exercises/rulebook.ts).
      const rule = ruleFor(prescription.id);
      const side = rule ? sideForMetric(rule, prescription.target.metric) : null;
      if (rule && side && failureReason) return missWords(rule, failureReason, side, prescription.coaching);
    }
      // An exercise the rulebook doesn't know: as before.
      if (failureReason === "failed_height")
        return prescription.coaching.failedHeight;
      if (failureReason === "failed_hold")
        return prescription.coaching.failedHold;
      if (failureReason === "failed_balance")
        return prescription.coaching.failedBalance;
      if (failureReason === "failed_straight_arm")
        return "Keep your arm straight, and lift it from the shoulder.";
      if (failureReason === "failed_form" && leanOf(prescription.target.metric))
        return armUpLine(leanOf(prescription.target.metric)!);
      if (failureReason === "failed_form")
        return prescription.target.metric.includes("ShoulderAbduction")
          ? (prescription.side === "both" ? "Take your arms out to the sides, not in front of you." : "Take your arm out to the side, not in front of you.")
          : "Raise your arm in front of you, not out to the side.";
      if (failureReason === "failed_isolation")
        return prescription.coaching.failedIsolation ?? null;
      return prescription.coaching.failedHeight;

    case "exercise_started":
      return prescription.coaching.intro;

    case "exercise_completing":
      return prescription.coaching.exerciseComplete ?? "Well done — exercise complete.";

    case "hesitation_detected":
      return null;

    case "hold_started":
      return prescription.coaching.hold;

    case "observation_ready":
      return null;

    default:
      return null;
  }
}
