// lib/debug/logKeep.ts
// What the session's debug log keeps (v0.87.2). It kept the newest 1,500 entries of any kind, and the once-a-second
// TRACE and the framing lines filled them: run A-25DE63B1 (about 25 minutes) lost its greeting, the plan request and the
// first exercise's early reps. Now the noisy kinds keep their newest `NOISY_MAX` and every other entry its newest
// `OTHER_MAX`, so a whole session's decisions survive within the log route's 4 MB. Pure: logKeep.test.ts.

export const NOISY = new Set(["TRACE", "FRAMING"]);
export const NOISY_MAX = 2000;
export const OTHER_MAX = 3000;

/** `entries` newest first (the page's order). Returns the entries kept, still newest first. */
export function keepLog<T extends { category: string }>(entries: T[], noisyMax = NOISY_MAX, otherMax = OTHER_MAX): T[] {
  if (entries.length <= Math.min(noisyMax, otherMax)) return entries;
  let noisy = 0, other = 0;
  const out: T[] = [];
  for (const e of entries) {
    if (NOISY.has(e.category)) { if (noisy++ < noisyMax) out.push(e); }
    else if (other++ < otherMax) out.push(e);
  }
  return out;
}
