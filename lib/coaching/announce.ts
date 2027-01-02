// ============================================================
// lib/coaching/announce.ts — the rule for starting an exercise (v0.140.0)
// ============================================================
// The owner (run A-C6F01AAD): "after calibration and prior to start or any exercise coach should tell that now we are
// starting this exercise and explain the exercise and use the proper name and simple name, today users are too confused
// when the exercise start or transitions to next exercises, this needs to be a well defined rule".
//
// The rule: every exercise's intro, after its set-up check and before its reps open, is built here, never by the AI:
//   1. where we are:     "Let's start with exercise 1 of 12" / "Now exercise 2 of 12" / "Last one, exercise 12 of 12"
//   2. the simple name:  the patient's name for it ("Left Arm Out")
//   3. the proper name:  what the physio calls it ("left shoulder abduction")
//   4. how:              one plain sentence for the movement and side
//   5. the dose:         the hold and how many times
// e.g. "Exercise 1 of 12: Left Arm Out, that's shoulder abduction. Left arm out to the side, to shoulder height. Six
// times, holding for 3 seconds." v0.142.0 (docs/SESSION_SPEC.md R7, 12 s or less; the owner's decisions): shorter,
// the dose in one sentence, and the proper name only the first time the patient does the exercise (`firstTime`).
// The physio's note and today's aim may follow (introText.ts introLine). Coach Lab `announceOn` (on) can hand the
// intro back to the AI. Pure; tested by announce.test.ts.
// ============================================================

import { movementOf, ruleFor } from "@/lib/exercises/rulebook";

type Side = "right" | "left" | "both" | "alternating" | (string & {}) | null | undefined;

/** What the physio calls each movement. */
const PROPER: Record<string, (side: Side) => string> = {
  shoulder_flexion: (s) => s === "both" ? "shoulder flexion, both arms" : s === "alternating" ? "shoulder flexion, right and left in turn" : `${s ? `${s} ` : ""}shoulder flexion`,
  shoulder_abduction: (s) => s === "both" ? "shoulder abduction, both arms" : `${s ? `${s} ` : ""}shoulder abduction`,
  knee_extension: (s) => s === "both" ? "knee extension, both legs" : `${s ? `${s} ` : ""}knee extension`,
  standing_side_bend: (s) => s === "alternating" ? "standing lateral flexion, side to side" : `standing lateral flexion${s && s !== "both" ? ` to the ${s}` : ""}`,
  sit_to_stand: () => "sit-to-stand",
};

/** v0.142.0 (docs/SESSION_SPEC.md R7: the announcement in 12 s or less; the old one ran about 14 s): the physio's
 *  name without the side (the simple name already says it). */
const PROPER_SHORT: Record<string, string> = {
  shoulder_flexion: "shoulder flexion", shoulder_abduction: "shoulder abduction", knee_extension: "knee extension",
  standing_side_bend: "lateral flexion", sit_to_stand: "sit-to-stand",
};

const Cap = (s: Side) => (s === "left" ? "Left" : s === "right" ? "Right" : "Your");

/** One short sentence: how to do it (v0.142.0: trimmed for R7). */
const HOW: Record<string, (side: Side) => string> = {
  shoulder_flexion: (s) => s === "both" ? "Both arms up in front, as high as is comfortable."
    : s === "alternating" ? "Right arm up in front, then left, in turn." : `${Cap(s)} arm up in front, as high as is comfortable.`,
  shoulder_abduction: (s) => s === "both" ? "Both arms out to the sides, to shoulder height." : `${Cap(s)} arm out to the side, to shoulder height.`,
  knee_extension: (s) => s === "both" ? "Sitting, straighten both knees all the way." : `Sitting, straighten your ${s === "left" || s === "right" ? `${s} ` : ""}knee all the way.`,
  standing_side_bend: (s) => s === "alternating" ? "Stand tall, bend to one side, then the other."
    : `Stand tall, slide your ${s === "left" ? "left" : "right"} hand down your leg.`,
  sit_to_stand: () => "Stand up from the chair, then sit back down slowly.",
};

const NUM = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];

export type Announce = {
  slug: string;
  /** The patient's name for it ("Left Arm Out"). */
  name: string;
  side?: Side;
  /** 0-based place in today's session, and how many there are. */
  index: number;
  total: number;
  repTarget: number;
  holdMs?: number;
  /** v0.142.0 (the owner's decision): the proper name is said only the first time the patient does this exercise
   *  (no earlier session with it). Unknown: said. */
  firstTime?: boolean;
  /** v0.173.0 (Test 006: "Next, exercise 11 of 9" for a skipped exercise tried again at the end): a retry says "Once
   *  more", not a place past the session's end. */
  retry?: boolean;
};

/** The proper name, or null for an exercise the rule doesn't know. */
export function properName(slug: string, side: Side): string | null {
  const m = movementOf(slug);
  // Step 5: a movement's own words (its file's `words`) when it isn't listed here.
  if (m && PROPER[m]) return PROPER[m](side);
  const w = ruleFor(slug)?.words;
  return w ? w.proper(side === "right" || side === "left" || side === "both" || side === "alternating" ? side as "right" | "left" | "both" | "alternating" : null) : null;
}

export function announceLine(a: Announce): string {
  // Only a real side is named ("center" and the like are not).
  a = { ...a, side: a.side === "right" || a.side === "left" || a.side === "both" || a.side === "alternating" ? a.side : null };
  // v0.142.0 (the whole-start replay: "Side Bend Left and Right" was told to slide the left hand): an alternating
  // exercise is alternating whatever side the prescription carries.
  if (/alternat/i.test(a.slug)) a = { ...a, side: "alternating" };
  const n = a.index + 1;
  const where = a.retry || n > a.total ? "Once more" : a.total <= 1 ? "Here's our exercise" : n === 1 ? `Exercise 1 of ${a.total}`
    : n === a.total ? `Last one, exercise ${n} of ${a.total}` : `Next, exercise ${n} of ${a.total}`;
  const name = a.name.trim();
  const m = movementOf(a.slug);
  const own = ruleFor(a.slug)?.words;
  const proper = a.firstTime !== false && m ? PROPER_SHORT[m] ?? own?.properShort ?? null : null;
  // Only when it adds something: "Sit to Stand" is already its proper name.
  const sameName = proper && proper.replace(/[^a-z]/gi, "").toLowerCase() === name.replace(/[^a-z]/gi, "").toLowerCase();
  const how = m && HOW[m] ? HOW[m](a.side) : own ? own.how(a.side as "right" | "left" | "both" | "alternating" | null) : null;
  const secs = a.holdMs ? Math.round(a.holdMs / 1000) : 0;
  const count = (NUM[a.repTarget] ?? String(a.repTarget)).replace(/^./, (c) => c.toUpperCase());
  // The dose in one sentence (one fewer for the voice to start): "Six times, holding for 3 seconds."
  const dose = a.repTarget > 0
    ? ` ${count} ${a.repTarget === 1 ? "time" : "times"}${secs >= 1 ? `, holding for ${secs} ${secs === 1 ? "second" : "seconds"}` : ""}.`
    : secs >= 1 ? ` Hold for ${secs} ${secs === 1 ? "second" : "seconds"}.` : "";
  return `${where}: ${name}${proper && !sameName ? `, that's ${proper}` : ""}.${how ? ` ${how}` : ""}${dose}`;
}
