// ============================================================
// lib/coach/tuning.ts
// ============================================================
// v0.130.0 (the owner: "We keep hard coding the coaching agent but ideally we should be building these as settings in
// coaching settings to allow us to fine tune"). The numbers that shape how Leena coaches, which used to be constants in
// each module, read live from here. The session fills it from the clinic's Coach Lab settings (`applyTuning`, called
// when they load); tests and replays use the defaults unless they apply settings themselves (the Coach Lab's replay
// preview does). Behaviour (what happens when) stays in code with its tests; only these numbers are tuned.
//
// What changes counting (the arm over the head on side bends) is not here: it goes with each exercise's form settings
// (lib/interpreter/formSettings.ts), which recordings keep, so a replay judges as the run did.
// ============================================================

import type { CoachSettings } from "@/lib/coach/coachSettings";

export type Tuning = {
  /** lib/coach/nudge.ts: the same fault again within this long of naming it gets a head shake alone (0: always said). */
  quietMs: number;
  /** lib/coach/nudge.ts: at most one head shake alone this often. */
  shakeGapMs: number;
  /** lib/conductor/setVoice.ts: a counted rep's hold count may finish this long after the rep. */
  holdFinishMs: number;
  /** lib/session/stuckExplain.ts: explain when she can't get an exercise going. */
  stuckOn: boolean;
  stuckTriedMs: number;
  notStartedMs: number;
  explainEveryMs: number;
  sayMax: number;
  /** lib/session/stallWatch.ts: a guess that holds a trying patient this long is let go. */
  stallMs: number;
  /** lib/coach/opening.ts: the AI's greeting at most this many words. */
  greetingMaxWords: number;
};

export const TUNING_DEFAULTS: Readonly<Tuning> = Object.freeze({
  quietMs: 15000,
  shakeGapMs: 4000,
  holdFinishMs: 1500,
  stuckOn: true,
  stuckTriedMs: 10000,
  notStartedMs: 45000,
  explainEveryMs: 30000,
  sayMax: 2,
  stallMs: 15000,
  greetingMaxWords: 30,
});

/** The live values (read at the moment of use). */
export const TUNING: Tuning = { ...TUNING_DEFAULTS };

/** The Coach Lab's settings into the live values. */
export function tuningOf(s: Partial<CoachSettings>): Tuning {
  const sec = (v: unknown, d: number) => (typeof v === "number" && Number.isFinite(v) ? Math.round(v * 1000) : d);
  const num = (v: unknown, d: number) => (typeof v === "number" && Number.isFinite(v) ? v : d);
  const D = TUNING_DEFAULTS;
  return {
    quietMs: sec(s.quietCorrectionSeconds, D.quietMs),
    shakeGapMs: sec(s.shakeGapSeconds, D.shakeGapMs),
    holdFinishMs: sec(s.holdCountFinishSeconds, D.holdFinishMs),
    stuckOn: typeof s.stuckExplainOn === "boolean" ? s.stuckExplainOn : D.stuckOn,
    stuckTriedMs: sec(s.stuckTriedSeconds, D.stuckTriedMs),
    notStartedMs: sec(s.notStartedSeconds, D.notStartedMs),
    explainEveryMs: sec(s.explainEverySeconds, D.explainEveryMs),
    sayMax: Math.round(num(s.explainSayMax, D.sayMax)),
    stallMs: sec(s.stallReleaseSeconds, D.stallMs),
    greetingMaxWords: Math.round(num(s.greetingMaxWords, D.greetingMaxWords)),
  };
}

export function applyTuning(s: Partial<CoachSettings>): Tuning {
  Object.assign(TUNING, tuningOf(s));
  return TUNING;
}

export function resetTuning(): void {
  Object.assign(TUNING, TUNING_DEFAULTS);
}
