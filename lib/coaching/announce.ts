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
// e.g. "Let's start with exercise 1 of 12: Left Arm Out, that's left shoulder abduction. Lift your left arm straight
// out to the side, up to shoulder height. Hold it 3 seconds, then lower it slowly. 6 times."
// The physio's note and today's aim may follow (introText.ts introLine). Coach Lab `announceOn` (on) can hand the
// intro back to the AI. Pure; tested by announce.test.ts.
// ============================================================

import { movementOf } from "@/lib/exercises/rulebook";

type Side = "right" | "left" | "both" | "alternating" | (string & {}) | null | undefined;

/** What the physio calls each movement. */
const PROPER: Record<string, (side: Side) => string> = {
  shoulder_flexion: (s) => s === "both" ? "shoulder flexion, both arms" : `${s ? `${s} ` : ""}shoulder flexion`,
  shoulder_abduction: (s) => s === "both" ? "shoulder abduction, both arms" : `${s ? `${s} ` : ""}shoulder abduction`,
  knee_extension: (s) => s === "both" ? "knee extension, both legs" : `${s ? `${s} ` : ""}knee extension`,
  standing_side_bend: (s) => s === "alternating" ? "standing lateral flexion, side to side" : `standing lateral flexion${s && s !== "both" ? ` to the ${s}` : ""}`,
  sit_to_stand: () => "sit-to-stand",
};

/** One plain sentence: how to do it. */
const HOW: Record<string, (side: Side) => string> = {
  shoulder_flexion: (s) => s === "both"
    ? "Lift both arms straight up in front of you, as high as is comfortable."
    : `Lift your ${s ?? ""} arm straight up in front of you, as high as is comfortable.`.replace("  ", " "),
  shoulder_abduction: (s) => s === "both"
    ? "Lift both arms straight out to the sides, up to shoulder height."
    : `Lift your ${s ?? ""} arm straight out to the side, up to shoulder height.`.replace("  ", " "),
  knee_extension: (s) => s === "both"
    ? "Sitting, straighten both knees until your legs are straight out in front of you."
    : `Sitting, straighten your ${s ?? ""} knee until your leg is straight out in front of you.`.replace("  ", " "),
  standing_side_bend: (s) => s === "alternating"
    ? "Standing tall, slide one hand down the side of your leg and bend sideways, then the other side."
    : `Standing tall, slide your ${s === "left" ? "left" : "right"} hand down the side of your leg and bend to the ${s === "left" ? "left" : "right"}.`,
  sit_to_stand: () => "Lean forward and stand up from the chair, then sit back down slowly.",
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
};

/** The proper name, or null for an exercise the rule doesn't know. */
export function properName(slug: string, side: Side): string | null {
  const m = movementOf(slug);
  return m && PROPER[m] ? PROPER[m](side) : null;
}

export function announceLine(a: Announce): string {
  // Only a real side is named ("center" and the like are not).
  a = { ...a, side: a.side === "right" || a.side === "left" || a.side === "both" || a.side === "alternating" ? a.side : null };
  const n = a.index + 1;
  const where = a.total <= 1 ? "Here's our exercise" : n === 1 ? `Let's start with exercise 1 of ${a.total}`
    : n === a.total ? `Last one, exercise ${n} of ${a.total}` : `Now exercise ${n} of ${a.total}`;
  const name = a.name.trim();
  const proper = properName(a.slug, a.side);
  // Only when it adds something: "Sit to Stand" is already its proper name.
  const sameName = proper && proper.replace(/[^a-z]/gi, "").toLowerCase() === name.replace(/[^a-z]/gi, "").toLowerCase();
  const m = movementOf(a.slug);
  const how = m && HOW[m] ? HOW[m](a.side) : null;
  const secs = a.holdMs ? Math.round(a.holdMs / 1000) : 0;
  const hold = secs >= 1 ? ` Hold it ${secs} ${secs === 1 ? "second" : "seconds"}, then come back slowly.` : "";
  const times = a.repTarget > 0 ? ` ${(NUM[a.repTarget] ?? String(a.repTarget)).replace(/^./, (c) => c.toUpperCase())} ${a.repTarget === 1 ? "time" : "times"}.` : "";
  return `${where}: ${name}${proper && !sameName ? `, that's ${proper}` : ""}.${how ? ` ${how}` : ""}${hold}${times}`;
}
