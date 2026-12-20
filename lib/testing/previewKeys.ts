// ============================================================
// lib/testing/previewKeys.ts
// ============================================================
// v0.132.0: which Coach Lab settings the recordings' replay can show (lib/testing/preview.ts), kept apart so the Coach
// Lab can name them without loading the replay (it loads when "Try" is pressed).
// ============================================================

import type { CoachSettings } from "@/lib/coach/coachSettings";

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
};
/** Coach Lab settings that act through the replayed watchdogs (lib/coach/tuning.ts). */
export const TUNING_KEYS: Array<keyof CoachSettings> = ["stallReleaseSeconds", "stuckExplainOn", "stuckTriedSeconds", "notStartedSeconds", "explainEverySeconds", "explainSayMax"];
/** Changed settings a replay can't show. */
export const VOICE_ONLY: Array<keyof CoachSettings> = ["quietCorrectionSeconds", "shakeGapSeconds", "holdCountFinishSeconds", "greetingMaxWords"];

/** The settings changed between the saved ones and the draft, split by what the preview can show. */
export function changedKeys(saved: CoachSettings, draft: CoachSettings) {
  const keys = (Object.keys(draft) as Array<keyof CoachSettings>).filter((k) => draft[k] !== saved[k]);
  return {
    replayed: keys.filter((k) => k in FORM_KEYS || TUNING_KEYS.includes(k)),
    voiceOnly: keys.filter((k) => VOICE_ONLY.includes(k)),
    other: keys.filter((k) => !(k in FORM_KEYS) && !TUNING_KEYS.includes(k) && !VOICE_ONLY.includes(k)),
  };
}
