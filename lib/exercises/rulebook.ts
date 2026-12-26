// ============================================================
// lib/exercises/rulebook.ts
// ============================================================
// The rulebook (v0.122.0, step R1; the owner, run A-22AEC991: "Shouldn't all the exercise checks be part of the coaching
// engine for each exercise… so that Leena always makes sure the exercise is delivered correctly?"). One entry per
// movement says how it is done and enforced: the angle measured on each side, the way the limb must go, what the
// calibration asks for, every fault (how it is detected, whether it stops the rep counting, what Leena says), and the
// words for every miss the movement can produce.
//
// Until R1 these rules lived in about 105 checks over 25 files, each working out the exercise from its name
// (`startsWith("shoulder_abduction")`), and they disagreed: the re-check took the session's first movement (forward)
// in Arm Out, and v0.121.0 fixed the counting of forward raises in Arm Out. R1 writes down today's rules exactly, as
// the code has them; nothing reads the rulebook yet. R2 moves Leena's words onto it, R3 the counting and the
// calibration, R4 SessionRunner. Each of those must replay every recording with the same reps and misses.
//
// The split (the owner, 19 Dec): what is measured and what counts is code, here. The words a physio may edit (cues,
// miss lines) stay in the coaching spec and the exercise's coaching strings; `words` says where each comes from.
// Pure: rulebook.test.ts checks that every exercise has a whole entry and agrees with the code it describes.
// ============================================================

import type { MetricSource } from "@/lib/types/exercise";
import { MISS_REASONS, REGISTRY } from "@/lib/exercises/movements";
import type { MissReason, Movement, Rule, Side } from "@/lib/exercises/movements";

// Streamlining step 1 (docs/NEW_EXERCISE.md): the entries now live one file per movement in lib/exercises/movements/,
// and the rulebook is built from that registry. Everything below reads as before.
export * from "@/lib/exercises/movements/types";

export const MOVEMENTS = REGISTRY.map((d) => d.movement) as readonly Movement[];

export const RULEBOOK = Object.fromEntries(REGISTRY.map((d) => [d.movement, d])) as Record<Movement, Rule>;

/** The movement an exercise name belongs to (today's slugs), or null. */
export function movementOf(slug: string | null | undefined): Movement | null {
  const s = slug ?? "";
  for (const m of MOVEMENTS) if (s === m || s.startsWith(`${m}_`)) return m;
  return null;
}

/** The rule for an exercise name, or null. */
export function ruleFor(slug: string | null | undefined): Rule | null {
  const m = movementOf(slug);
  return m ? RULEBOOK[m] : null;
}

/** The side an exercise name is for. */
export function sideOf(slug: string): Side | "alternating" | null {
  const r = ruleFor(slug);
  if (!r) return null;
  for (const [k, v] of Object.entries(r.slugs)) if (v === slug) return k as Side | "alternating";
  return null;
}

/** The misses a movement can produce on a side: from its faults, plus the height every exercise has. */
export function missesFor(rule: Rule, side: Side): MissReason[] {
  const out = new Set<MissReason>(["failed_height"]);
  for (const f of rule.faults) if (f.miss && f.sides.includes(side)) out.add(f.miss);
  return MISS_REASONS.filter((m) => out.has(m));
}

/** The rule for the rep coach's movement ("forward", "side", "knee", "stand", "bend"), or null. */
export function ruleForCoach(movement: string | null | undefined): Rule | null {
  return MOVEMENTS.map((m) => RULEBOOK[m]).find((r) => r.coach === movement) ?? null;
}

/** The side a metric is for in this rule (a side bend's metric says which way it leans). */
export function sideForMetric(rule: Rule, metric: string): Side | null {
  for (const s of ["right", "left", "both"] as const) if (rule.metric[s] === metric) return s;
  return null;
}

/** A miss's words for an exercise: the rule's `code` line, the coaching strings' line or the app's fallback; null
 *  when the rule has none (or says nothing). */
export function missWords(rule: Rule, miss: string, side: Side, coaching: Partial<Record<"failedHeight" | "failedHold" | "failedBalance" | "failedIsolation", string | undefined>>): string | null {
  const w = rule.misses[miss as MissReason];
  if (!w || w.from === "none") return null;
  if (w.from === "code") return w.text[side] ?? null;
  return coaching[w.key] ?? w.fallback;
}

/** v0.123.0 (R3): the rule an angle belongs to (the counting works from the exercise's metric), or null. */
export function ruleForMetric(metric: string | null | undefined): Rule | null {
  if (!metric) return null;
  return MOVEMENTS.map((m) => RULEBOOK[m]).find((r) => Object.values(r.metric).includes(metric as MetricSource)) ?? null;
}

/** v0.123.0 (R4): the lift an arm exercise's range check asks for ("forward" / "side"), or null (no arm calibration). */
export function reachOf(slug: string | null | undefined): "forward" | "side" | null {
  const c = ruleFor(slug)?.calibration;
  return c && c.kind === "arm" ? c.reach : null;
}
