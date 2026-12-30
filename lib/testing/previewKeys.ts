// ============================================================
// lib/testing/previewKeys.ts
// ============================================================
// v0.132.0: which Coach Lab settings the recordings' replay can show (lib/testing/preview.ts), kept apart so the Coach
// Lab can name them without loading the replay (it loads when "Try" is pressed).
// ============================================================

import type { CoachSettings } from "@/lib/coach/coachSettings";

/** v0.166.0: the Coach Lab's graded-reps settings (lib/coaching/grade.ts gradeFromCoach). */
export const GRADE_KEYS: Array<keyof CoachSettings> = ["gradeOn", "gradeFloorPct", "gradeAcceptablePct", "gradeHoldFloorPct", "gradePartialCounts",
  "gradeDropAfter", "gradeDropMarginDeg", "gradeRaiseByPct", "gradeRaiseAfter", "gradeStepPct", "gradeFatiguePct"];

/** Coach Lab settings the replay uses, and how each goes into the recording's form settings. */
export const FORM_KEYS: Partial<Record<keyof CoachSettings, (v: number | boolean) => Record<string, unknown>>> = {
  sidewaysAllowanceDeg: (v) => ({ maxPlaneDeg: v }),
  holdSlipSeconds: (v) => ({ holdSlipMs: (v as number) * 1000 }),
  restSettleSeconds: (v) => ({ restSettleMs: (v as number) * 1000 }),
  easeFloorPct: (v) => ({ easeFloorPct: v }),
  struggleOn: (v) => ({ struggleOn: v }),
  bendArmUp: (v) => ({ bendArmUp: v }),
  armOverLine: (v) => ({ bendOverLine: v }),
  armOverFloor: (v) => ({ bendOverFloor: v }),
  struggleStallSeconds: (v) => ({ struggleStallMs: (v as number) * 1000 }),
  struggleMaxEases: (v) => ({ struggleMaxEases: v }),
  struggleFewerAfter: (v) => ({ struggleFewerAfter: v }),
  struggleMaxFewer: (v) => ({ struggleMaxFewer: v }),
  struggleMoveOnAfter: (v) => ({ struggleMoveOnAfter: v }),
  // v0.135.0: off clears both (null: unset); on alone keeps what the recording had (the numbers carry the limits).
  uprightOn: (v) => (v ? {} : { uprightTiltDeg: null, uprightLeanDeg: null }),
  uprightTiltDeg: (v) => ({ uprightTiltDeg: v }),
  uprightLeanDeg: (v) => ({ uprightLeanDeg: v }),
  // v0.166.0: graded reps (lib/coaching/grade.ts). Any one changed sends the whole set (lib/testing/preview.ts).
  ...Object.fromEntries(GRADE_KEYS.map((k) => [k, () => ({})])),
};
/** Coach Lab settings that act through the replayed watchdogs (lib/coach/tuning.ts). */
export const TUNING_KEYS: Array<keyof CoachSettings> = ["stallReleaseSeconds", "stuckExplainOn", "stuckTriedSeconds", "notStartedSeconds", "explainEverySeconds", "explainSayMax"];
/** Changed settings a replay can't show. */
export const VOICE_ONLY: Array<keyof CoachSettings> = ["quietCorrectionSeconds", "shakeGapSeconds", "holdCountFinishSeconds", "greetingMaxWords",
  // v0.133.0: the replay doesn't pause the reps for a breather, so its length shows only live.
  "struggleBreatherSeconds",
  // v0.167.0: Leena's words for graded reps (lib/coaching/gradeWords.ts).
  "gradeTellPartial", "gradeTellEvery", "gradeSayMoves", "gradeNotYetReassure"];

/** The settings changed between the saved ones and the draft, split by what the preview can show. */
export function changedKeys(saved: CoachSettings, draft: CoachSettings) {
  const keys = (Object.keys(draft) as Array<keyof CoachSettings>).filter((k) => draft[k] !== saved[k]);
  return {
    replayed: keys.filter((k) => k in FORM_KEYS || TUNING_KEYS.includes(k)),
    voiceOnly: keys.filter((k) => VOICE_ONLY.includes(k)),
    other: keys.filter((k) => !(k in FORM_KEYS) && !TUNING_KEYS.includes(k) && !VOICE_ONLY.includes(k)),
  };
}
