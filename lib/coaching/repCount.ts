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
};

/** The line after a counted rep: at most three words. */
export function repCountLine({ n, target, good = false }: RepCount): string {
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
