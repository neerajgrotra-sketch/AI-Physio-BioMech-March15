// The hold's countdown as one spoken line, paced by the voice itself: "Hold… 3… 2… 1." (v0.23.3, run A-1B0CD2D1:
// separate numbers each took ~1.2 s to play and queued, so in a 2 s hold only "1" was heard, or nothing).
export function countdownLine(secs: number, withHold: boolean): string {
  const n = Math.max(1, Math.min(secs, 5));
  const nums = Array.from({ length: n }, (_, i) => String(n - i)).join("… ");
  return `${withHold ? "Hold… " : ""}${nums}.`;
}
