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
export const COUNT_BEAT_MS = 1000;
export function countdownBeats(text: string): string[] | null {
  const m = text.trim().match(/^(Hold… )?((?:\d… )*\d)\.$/);
  if (!m) return null;
  return m[2].split("… ");
}
/** When beat k starts, in ms after the line is handed to the voice. */
export const beatAt = (k: number) => k * COUNT_BEAT_MS;
