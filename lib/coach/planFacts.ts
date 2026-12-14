import { dropGreeting } from "@/lib/coaching/introText";
// ============================================================
// lib/coach/planFacts.ts
// ============================================================
// Today's plan for an exercise (docs/COACH_PLAN.md C2): its shape and how the AI is told about it. Kept apart from
// exercisePlan.ts (the request and checks) so the Brief can use it without importing the request code. Pure.
// ============================================================

export const EASE_STEPS = ["demonstrate", "hold", "reps", "target"] as const;
export type EaseStep = (typeof EASE_STEPS)[number];
export const EASE_WORDS: Record<EaseStep, string> = {
  demonstrate: "show it again", hold: "a shorter hold", reps: "fewer repetitions", target: "a slightly lower target (within the physio's floor)",
};

export type PlanFocus = { faultId: string; label: string; cue: string };

export type ExercisePlan = {
  /** One short sentence for the patient: what today is about (said after the intro). */
  aim: string;
  /** The faults to work on first (1-2), most important first, each with the cue to start with. */
  focus: PlanFocus[];
  /** What to try first if they struggle (the brain's guardrails still decide). */
  ease: EaseStep[];
  /** What success looks like today, for the review after the exercise (C4) and the physio. */
  success: string;
  /** Why this plan, for the physio (never said). */
  why: string;
};

/** For the AI's session record (every coaching prompt and the brain for this exercise). */
export function planFacts(plan: ExercisePlan | null | undefined): string[] {
  if (!plan) return [];
  return [
    `TODAY'S PLAN for this exercise (prepared before the session from the spec, the physio's settings and the patient's history; work to it): ` +
      `aim "${plan.aim}"; work on ${plan.focus.map((f, i) => `${i ? "then " : "first "}${f.label.toLowerCase()} (start with "${f.cue}")`).join(", ")}.` +
      ` If they struggle, in this order: ${plan.ease.map((e) => EASE_WORDS[e]).join(", then ")}.` +
      (plan.success ? ` Success today: ${plan.success}` : ""),
  ];
}


/** What Leena says after the exercise's intro, in place of "I'll keep an eye on…". */
export function aimLine(plan: ExercisePlan): string {
  // v0.104.2: said after the intro, mid-session: never a greeting ("Welcome back!" in run A-84145236).
  return dropGreeting(plan.aim) || plan.aim;
}
