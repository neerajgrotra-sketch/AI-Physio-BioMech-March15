// ============================================================
// lib/brain/view.ts
// ============================================================
// Leena's brain, L0 (v0.44.0): the one snapshot the brain decides from. The
// session record (SessionLedger.summary: the exercise, every rep in plain
// words, history, what was just said), the situations that just started, the
// plan (exercise i of n, reps left, what comes next), the patient's profile
// line, and the limits the guardrails will hold it to, so it is told up
// front what it may do. Pure.
// ============================================================

import type { Situation } from "@/lib/brain/situations";
import { easeFloor, type ExerciseLimits, type GuardState } from "@/lib/brain/guardrails";
import { explainFailure } from "@/lib/coaching/sessionLedger";

export type BrainView = {
  moment: "between_reps" | "after_miss" | "long_pause" | "back";
  slug: string;
  record: string;            // SessionLedger.summary(now)
  situations: Situation[];
  limits: ExerciseLimits;
  guard: GuardState;
  next: string | null;       // the next exercise's name
  profile: string | null;    // mobilitySummary, clinical notes
  /** v0.86.0 (C3): today's plan for this exercise and how it is going (PlanTracker.brainLines); empty without one. */
  plan?: string[];
};

const SITUATION_WORDS: Record<Situation["kind"], string> = {
  tiring: "they may be tiring",
  struggling: "they are struggling",
  recurring_fault: "the same fault keeps coming back",
  stopped_short: "the last rep stopped well short of what they did earlier",
  hesitating: "they have not tried for a while",
  doing_well: "they are doing very well",
  back_after_away: "they have just come back",
};

export function viewText(v: BrainView): string {
  const f = easeFloor(v.limits);
  const left = Math.max(0, v.limits.repTarget - v.limits.counted);
  const lines = [
    "SESSION RECORD",
    v.record,
    "",
    `MOMENT: ${v.moment.replace(/_/g, " ")}. ${left} counted repetition${left === 1 ? "" : "s"} still to go.` +
      (v.next ? ` Next exercise: ${v.next}.` : " This is the last exercise."),
    "WHAT JUST STARTED:",
    ...(v.situations.length
      ? v.situations.map((s) => `  - ${SITUATION_WORDS[s.kind]} (${s.detail}${s.reason ? `; ${explainFailure(s.reason, v.slug)}` : ""})`)
      : ["  - nothing in particular"]),
  ];
  if (v.plan?.length) lines.push("", "TODAY'S PLAN AND HOW IT IS GOING (work to it: correct in its order, ease in its order, use its cues first):", ...v.plan);
  if (v.profile) lines.push("", "PATIENT PROFILE (from the physio):", v.profile);
  lines.push("", "WHAT YOU MAY DO NOW:");
  lines.push(v.guard.eased ? "  - ease: already used this exercise" :
    `  - ease: target ${f.target === null ? "n/a (no target to ease)" : v.limits.target !== null && f.target >= v.limits.target ? "may NOT be lowered (the clinic's setting)" : `no lower than ${f.target}`}, reps no fewer than ${f.reps}` +
    (v.limits.holdMs > 0 ? `, hold no shorter than ${(f.holdMs / 1000).toFixed(1)} s` : ""));
  lines.push(v.limits.tried * 2 < v.limits.repTarget ? "  - move_on: not yet (fewer than half the reps tried)" : "  - move_on: allowed if carrying on would not help");
  if (v.guard.demos >= 2) lines.push("  - demonstrate_again: shown enough");
  if (v.limits.ceiling != null) lines.push("  - encourage_more: only if the target is well under the physio's precaution ceiling; never ask for higher than the target (the patient has a precaution)");
  return lines.join("\n");
}
