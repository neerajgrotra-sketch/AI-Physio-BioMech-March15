// ============================================================
// lib/brain/situations.ts
// ============================================================
// Leena's brain, L0 (v0.44.0, the owner: "an AI driven coach that is
// intelligent and can act like a real coach and physio"). What is going on
// with the patient right now, read from the session record (SessionLedger):
// the moments where a real physio would step in. The brain (app/api/coach/
// decide) is asked what to do only when one of these starts. Pure.
// ============================================================

import type { ExerciseRecord } from "@/lib/coaching/sessionLedger";

export type SituationKind =
  | "tiring"           // peaks falling, or reps slowing, over the last three
  | "struggling"       // two misses in a row for the same reason
  | "recurring_fault"  // the same fault three times in the exercise
  | "stopped_short"    // the last rep well under this exercise's best
  | "hesitating"       // no attempt a while after "your turn"
  | "doing_well"       // every rep well above the target
  | "back_after_away"; // just came back into view mid-exercise

export type Situation = { kind: SituationKind; detail: string; reason?: string | null };

export const TIRING_DROP_DEG = 12;       // first to last of three falling peaks
export const SLOWING_RATIO = 1.6;        // the last gap this much longer than the first ones
export const SHORT_OF_BEST_DEG = 15;     // a rep this far under the exercise's best
export const HESITATE_MS = 8000;         // no attempt this long after the exercise opened or the last rep
export const WELL_ABOVE_DEG = 10;        // every counted rep this far past the target
export const RECURRING = 3;              // the same fault this many times

export type SituationInput = {
  now: number;
  /** When the patient was last asked to go ("your turn", the intro's end), or null. */
  askedAt?: number | null;
  /** When they came back into view after being away, or null. */
  backAt?: number | null;
  /** The last moment the patient was moving or Leena was speaking: hesitation counts from the later of this and the last rep. */
  activeAt?: number | null;
  /** True while a rep is in progress (no situation is read then). */
  midRep?: boolean;
};

const peaksOf = (reps: ExerciseRecord["reps"]) => reps.map((r) => r.peak).filter((p): p is number => p !== null);

export function situationsOf(ex: ExerciseRecord | null, inp: SituationInput): Situation[] {
  if (!ex || ex.doneAt || inp.midRep) return [];
  const out: Situation[] = [];
  const reps = ex.reps;
  const passes = reps.filter((r) => r.ok);
  const last = reps[reps.length - 1];

  if (inp.backAt != null && inp.now - inp.backAt < 15000) out.push({ kind: "back_after_away", detail: "just came back into view" });

  // Hesitating: nothing since they were asked (or since the last rep).
  const base = last ? last.at : inp.askedAt ?? null;
  const since = base === null ? null : Math.max(base, inp.activeAt ?? -Infinity);
  if (since != null && passes.length < ex.repTarget && inp.now - since >= HESITATE_MS) {
    out.push({ kind: "hesitating", detail: `no attempt for ${Math.round((inp.now - since) / 1000)} s` });
  }
  if (!reps.length) return out;

  // Struggling: two misses in a row for the same reason.
  const tail2 = reps.slice(-2);
  if (tail2.length === 2 && tail2.every((r) => !r.ok) && tail2[0].reason === tail2[1].reason) {
    out.push({ kind: "struggling", detail: `the last two reps missed for the same reason`, reason: tail2[1].reason });
  }

  // Recurring fault: the same reason three times in this exercise (the last rep one of them).
  if (last && !last.ok) {
    const same = reps.filter((r) => !r.ok && r.reason === last.reason).length;
    if (same >= RECURRING) out.push({ kind: "recurring_fault", detail: `missed ${same} times for the same reason`, reason: last.reason });
  }

  // Tiring: three falling peaks, or the gaps between reps growing.
  const p3 = peaksOf(reps.slice(-3));
  if (p3.length === 3 && p3[0] > p3[1] && p3[1] > p3[2] && p3[0] - p3[2] >= TIRING_DROP_DEG) {
    out.push({ kind: "tiring", detail: `peaks falling: ${p3.map(Math.round).join(", ")}` });
  } else if (reps.length >= 4) {
    const gaps = reps.slice(1).map((r, i) => r.at - reps[i].at);
    const lastGap = gaps[gaps.length - 1];
    const before = gaps.slice(0, -1);
    const avg = before.reduce((a, b) => a + b, 0) / before.length;
    if (avg > 0 && lastGap >= SLOWING_RATIO * avg && lastGap - avg >= 3000) out.push({ kind: "tiring", detail: "reps slowing down" });
  }

  // Stopped short: the last rep well under the best of this exercise.
  const all = peaksOf(reps);
  if (last && last.peak !== null && all.length >= 3) {
    const best = Math.max(...all.slice(0, -1));
    if (best - last.peak >= SHORT_OF_BEST_DEG) out.push({ kind: "stopped_short", detail: `last rep ${Math.round(last.peak)}, best ${Math.round(best)}` });
  }

  // Doing well: at least three counted, every rep counted and well past the target.
  if (ex.target !== null && passes.length >= 3 && passes.length === reps.length) {
    const pp = peaksOf(passes);
    if (pp.length === passes.length && pp.every((p) => p - ex.target! >= WELL_ABOVE_DEG)) out.push({ kind: "doing_well", detail: "every rep well past the target" });
  }
  return out;
}

/**
 * Which situations are new since the last look: the brain is asked when a
 * situation STARTS, not every time it is still true. `seen` is updated.
 */
export function newSituations(now: Situation[], seen: Set<string>): Situation[] {
  const keys = new Set(now.map(keyOf));
  for (const k of [...seen]) if (!keys.has(k)) seen.delete(k);
  const fresh = now.filter((s) => !seen.has(keyOf(s)));
  for (const s of fresh) seen.add(keyOf(s));
  return fresh;
}

const keyOf = (s: Situation) => `${s.kind}:${s.reason ?? ""}`;
