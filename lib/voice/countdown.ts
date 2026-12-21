// The hold's countdown as one spoken line, paced by the voice itself: "Hold… 3… 2… 1." (v0.23.3, run A-1B0CD2D1:
// separate numbers each took ~1.2 s to play and queued, so in a 2 s hold only "1" was heard, or nothing).
export function countdownLine(secs: number, withHold: boolean): string {
  const n = Math.max(1, Math.min(secs, 5));
  const nums = Array.from({ length: n }, (_, i) => String(n - i)).join("… ");
  return `${withHold ? "Hold… " : ""}${nums}.`;
}

/** v0.121.0 (run A-22AEC991, the fifth: the browser's voice took 4.4-4.7 s over "Hold… 3… 2… 1." in a 3 s hold, and
 *  the count was cut at the rep's end after "Hold… 3…", every rep): a countdown line said as its beats; null for any
 *  other line.
 *  v0.123.1 (run A-C6F01AAD, the owner: "all it says 3, or 2"): the numbers alone ("3", "2", "1"), each started on its
 *  own second from when the line was handed over (`beatAt`), not after the browser says the last one ended (it says so
 *  about half a second late, so "1" fell at 3 s and the rep's end cut it). */
/** v0.134.0 (run A-A80A615E, the owner: "hold is still not good"): "Hold" first, then the numbers, so the last number
 *  falls on the hold's END. Before, "2" came as the hold started and "1" a second later, in a 2 s hold: the patient
 *  lowered on "1", as anyone would, and the hold broke at 0.9 s three times in a row. Now, for a 2 s hold, "Hold" at
 *  0 s, "2" at 1 s, "1" at 2 s, as the rep counts. The lead "Hold" is said even when the line leaves it out (they know
 *  the rhythm): it is the beat that keeps the numbers on time. */
export const COUNT_BEAT_MS = 1000;
export function countdownBeats(text: string): string[] | null {
  const m = text.trim().match(/^(Hold… )?((?:\d… )*\d)\.$/);
  if (!m) return null;
  return ["Hold", ...m[2].split("… ")];
}
/** v0.140.0 (run A-C6F01AAD, the owner: "the rep is already done and she is still counting 3 2 1"): the browser
 *  voice starts each word about a third of a second after it is asked (115-575 ms in that run), so "1", asked at 3 s,
 *  was heard at about 3.4 s, after the rep had counted, and the count ran on to 4.4 s. Each beat after the first is
 *  asked that much early (`lagMs`, the voice's own measured delay, at most LAG_MAX_MS), so it is HEARD on its second
 *  and "1" falls on the hold's end. */
export const LAG_MAX_MS = 600;
/** v0.141.0 (the whole-start replay: "1" aimed at the hold's very end was heard after it in 11 of 96 starts, the
 *  voice's delay varying by ±0.2 s around the average): with the count's length `n`, the numbers are spaced a little
 *  closer so the last is heard END_LEAD_MS before the hold ends, never after it. */
export const END_LEAD_MS = 300;
/** When beat k is asked for, in ms after the line is handed to the voice (`n`: how many numbers the count has). */
export const beatAt = (k: number, lagMs = 0, n?: number) => {
  if (k === 0) return 0;
  const step = n ? COUNT_BEAT_MS - END_LEAD_MS / n : COUNT_BEAT_MS;
  return Math.max(0, Math.round(k * step) - Math.min(LAG_MAX_MS, Math.max(0, lagMs)));
};
/** The voice's start delay, kept as a running average of the last few words (`seen` a new measurement). */
export function nextLag(lag: number | null, seen: number): number {
  const s = Math.min(1500, Math.max(0, seen));
  return lag === null ? s : Math.round(lag * 0.7 + s * 0.3);
}
