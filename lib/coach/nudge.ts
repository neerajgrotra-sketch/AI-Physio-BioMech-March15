// ============================================================
// lib/coach/nudge.ts
// ============================================================
// v0.129.0 (run A-E8A38423, the owner: "Leena observes that something is wrong, shakes her head which is good … how
// did she correct. Felt mismatched. She does not have to speak all the time as it can get annoying").
//
// The run's 43 head shakes, matched to her voice on the recordings' tracks: 31 with the words; 6 with nothing said (the
// shake started when the rep coach PROPOSED a line, and the set voice then dropped it); 6 with other words (the hold's
// count, "Let's go again"), some while the patient was holding the rep right; and the same correction said again and
// again ("Reach your left arm up and over your head", 9 times in one side bend).
//
// Now (`Nudger`, pure):
//  - the shake goes with the words: it starts when the set voice SAYS the correction (`shakeOnSaid`), not when it is asked;
//  - never while the patient is holding (doing it right), nor just after a counted rep (`AFTER_REP_MS`);
//  - the same fault again within `QUIET_MS` of saying it: a head shake alone, no words (at most every `SHAKE_GAP_MS`);
//    the words come back after `QUIET_MS`, or for a fault she hasn't named yet.
// Each shake is logged (GESTURE), so a run can be checked.
// ============================================================

import { TUNING, TUNING_DEFAULTS } from "@/lib/coach/tuning";

/** Defaults; the live values are the Coach Lab's (lib/coach/tuning.ts). */
export const QUIET_MS = TUNING_DEFAULTS.quietMs;
export const SHAKE_GAP_MS = TUNING_DEFAULTS.shakeGapMs;
export const AFTER_REP_MS = 1500;
/** The rep coach's kinds that are a wrong move (she shakes her head for them). */
export const SHAKE_TAGS: ReadonlySet<string> = new Set(["wrongArm", "wrongWay", "plane", "straight", "both", "upright", "otherUp", "held", "sitDown"]);
/** v0.149.0: a wrong movement still held is always put in words (with the head shake), however soon after it was named. */
export const ALWAYS_SAY: ReadonlySet<string> = new Set(["held", "otherUp", "both"]);
/** v0.149.0 (the run on 2026-12-22: the arm held in front on an Arm Out, 11 s and not a word): the wrong movement itself
 *  is named even while the hold runs; finer form points (a bent elbow, a lean) still wait for the hold to end. */
export const WRONG_MOVE_TAGS: ReadonlySet<string> = new Set(["wrongArm", "wrongWay", "plane", "otherUp", "held", "both", "sitDown"]);

export type NudgeMoment = { now: number; phase: string; countedAt: number };
export type Nudge = "say" | "shake" | "none";

export class Nudger {
  private saidAt = new Map<string, number>();
  private shookAt = -Infinity;

  /** A new exercise: every fault may be named again. */
  reset() { this.saidAt.clear(); this.shookAt = -Infinity; }

  /** The rep coach has a correction for `tag`: say it, only shake the head, or neither. */
  decide(tag: string, m: NudgeMoment): Nudge {
    if (!SHAKE_TAGS.has(tag) || ALWAYS_SAY.has(tag)) return "say";
    if ((m.phase === "holding" && !WRONG_MOVE_TAGS.has(tag)) || m.now - m.countedAt < AFTER_REP_MS) return "none";
    const said = this.saidAt.get(tag);
    if (said !== undefined && m.now - said < TUNING.quietMs) {
      if (m.now - this.shookAt < TUNING.shakeGapMs) return "none";
      this.shookAt = m.now;
      return "shake";
    }
    return "say";
  }

  /** The set voice said a line: whether her head shakes with it now. */
  shakeOnSaid(tag: string | undefined, m: NudgeMoment): boolean {
    if (!tag) return false;
    const tags = tag.split("+").filter((t) => SHAKE_TAGS.has(t));
    if (!tags.length) return false;
    for (const t of tags) this.saidAt.set(t, m.now);
    if (m.phase === "holding" || m.now - m.countedAt < AFTER_REP_MS) return false;
    this.shookAt = m.now;
    return true;
  }
}
