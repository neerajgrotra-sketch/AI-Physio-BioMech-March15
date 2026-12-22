// ============================================================
// lib/coaching/repCount.ts — what Leena says after each counted rep (v0.144.0)
// ============================================================
// docs/SESSION_SPEC.md, decisions: "Rep count: the number every rep; praise with it every 2 or 3 reps or after a really
// good one; "Two more" and "Last one" near the end; never more than 3 words." So the patient always knows where they
// are in the set (principle 3), and the words stay short while they work (principle 4).
//
// For six reps: "One." "Good, two." "Three." "Four, two more." "Five, last one." "Six, well done."
// Praise falls on reps 2, 4, 7, 9, 12, 14… (every 2 or 3), and on a really good rep (`good`: the caller's judgement,
// a rep clearly higher than any before it in the set). Near the end the count's "two more" / "last one" take the place
// of praise, so a line is never more than three words. Pure; tested by repCount.test.ts.
// ============================================================

const WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve",
  "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen", "twenty"];
const PRAISE = ["Good", "Lovely", "Nice"];
const GREAT = "Great";

/** The number as a word (up to twenty), else digits. */
export const numberWord = (n: number) => WORDS[n] ?? String(n);
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Praise on this rep by rhythm alone: every 2 or 3 reps (2, 4, 7, 9, 12, 14…). */
export const praiseDue = (n: number) => n % 5 === 2 || n % 5 === 4;

export type RepCount = {
  /** The rep just counted, from 1. */
  n: number;
  /** Reps in the set. */
  target: number;
  /** A really good rep (clearly higher than any before it in the set). */
  good?: boolean;
  /** v0.147.0: say the rep's number (Coach Lab repCountOn); off (the default), words only (`repWordsLine`). */
  numbers?: boolean;
  /** v0.147.0: the rep ended with a hold (the line then starts "And down."). */
  held?: boolean;
};

/** v0.147.0: what is said when a hold ends: one word, as the browser voice takes about 2 s over any line and the next
 *  lift starts about 2 s after the hold (the run on 2026-12-22: "One." still being said as the arm rose again). */
export const DOWN = "Down.";
export const DONE = "Well done.";
/** The hold's own words may carry more (it has 3 s of quiet) from this long. */
export const HOLD_WORDS_MS = 3000;

/** v0.147.0 (the owner, after the run on 2026-12-22: "it says hold, then instead of 3, 2, 1 just says 1… and sometimes
 *  you hear 1 while the next rep has started"): the rep's number straight after "Hold." sounded like a countdown missing
 *  3 and 2. Without numbers, a rep that ends with a hold gets "Down." (the last one "Down. Well done."); one without a
 *  hold gets praise every 2 or 3 reps, "Last one." and "Well done.", else nothing (empty string). The count is on screen. */
export function repWordsLine({ n, target, good = false, held = false }: RepCount): string {
  if (held) return n >= target ? `${DOWN} ${DONE}` : DOWN;
  if (n >= target) return DONE;
  if (n === target - 1) return "Last one.";
  if (good) return `${GREAT}.`;
  if (praiseDue(n)) return `${PRAISE[(Math.floor(n / 5) * 2 + (n % 5 === 4 ? 1 : 0)) % PRAISE.length]}.`;
  return "";
}

/** v0.147.0: the words at the start of a hold (rep `n` of `target`), when the rep isn't numbered: "Hold.", and in a hold
 *  of HOLD_WORDS_MS or more, "Last one, hold." on the last rep and "Good, hold." every 2 or 3 reps. */
export function holdWords(n: number, target: number, holdMs: number): string {
  if (holdMs < HOLD_WORDS_MS) return "Hold.";
  if (n >= target && target > 1) return "Last one, hold.";
  if (praiseDue(n)) return `${PRAISE[(Math.floor(n / 5) * 2 + (n % 5 === 4 ? 1 : 0)) % PRAISE.length]}, hold.`;
  return "Hold.";
}

/** The line after a counted rep: at most three words. */
export function repCountLine(c: RepCount): string {
  if (c.numbers === false) return repWordsLine(c);
  const { n, target, good = false } = c;
  const num = numberWord(n);
  if (n >= target) return `${cap(num)}, well done.`;
  if (n === target - 1) return `${cap(num)}, last one.`;
  if (n === target - 2 && target >= 4) return `${cap(num)}, two more.`;
  if (good) return `${GREAT}, ${num}.`;
  // The words take turns: Good, Lovely, Nice, Good… (the k-th praise by rhythm).
  if (praiseDue(n)) return `${PRAISE[(Math.floor(n / 5) * 2 + (n % 5 === 4 ? 1 : 0)) % PRAISE.length]}, ${num}.`;
  return `${cap(num)}.`;
}

/** A rep clearly higher than any before it in the set (from the second rep), in the exercise's own direction. */
export const GOOD_MARGIN_DEG = 5;
export function isGoodRep(peak: number | null | undefined, before: (number | null | undefined)[], higherIsBetter: boolean): boolean {
  const prev = before.filter((x): x is number => typeof x === "number" && Number.isFinite(x));
  if (typeof peak !== "number" || !Number.isFinite(peak) || !prev.length) return false;
  return higherIsBetter ? peak >= Math.max(...prev) + GOOD_MARGIN_DEG : peak <= Math.min(...prev) - GOOD_MARGIN_DEG;
}
