// ============================================================
// lib/library/notReady.ts
// ============================================================
// v0.167.2: exercises kept out of the protocol builder until the coach can check them properly. Each has the reason.
// They stay in the database (old protocols and sessions still name them); they just can't be picked for a new one.
// Engine step 1: also any exercise missing one of the owner's MUST_HAVES. Pure: notReady.test.ts.
// ============================================================

import type { BehaviourKey } from "@/lib/exercises/movements/types";
import { allExercises, declared, BEHAVIOUR_NAMES } from "@/lib/exercises/behaviours";

export const NOT_READY: Readonly<Record<string, string>> = {
  // The owner's Test 002 (30 Dec): six one-arm curls counted as full. Filmed side on, the far arm hides behind the body
  // (seen in 1-2% of frames, v0.160.0), so one arm curling alone is only caught while the other is seen hanging.
  elbow_flexion_bilateral: "The far arm can't be seen side on, so one arm curling alone isn't caught.",
};

/** Engine step 1: the behaviours an exercise must have working (its movement file's `behaviours`, held to the code by
 *  lib/exercises/behaviours.test.ts) before the builder offers it. The owner's choice; empty until they make it. */
export const MUST_HAVES: readonly BehaviourKey[] = ["demo", "wrongSide", "graded", "gesture"];
// v0.170.0 (the owner, 2 Jan: "have we standardized how each exercise gets delivered"): on, in steps. Demonstrates and
// wrong side caught first. v0.171.0: reps graded (side bends, Sit to Stand and the alternating raise now are) and the
// head shake (Both Legs Straight now catches one leg). Not yet "bothTogether": Sit to Stand doesn't judge standing up
// mostly on one leg.

/** Why the builder won't offer an exercise, or null when it will. `must` is for tests. */
export function whyNotReady(slug: string | null | undefined, must: readonly BehaviourKey[] = MUST_HAVES): string | null {
  if (!slug) return null;
  if (slug in NOT_READY) return NOT_READY[slug];
  const e = allExercises().find((x) => x.slug === slug);
  if (!e) return null;
  for (const k of must) {
    const d = declared(e, k);
    // v0.170.0: "doesn't apply" (no wrong side on a both-arms raise) isn't missing.
    if (d && d.s !== "works" && d.s !== "n/a") return `${BEHAVIOUR_NAMES[k]}: ${d.why}`;
  }
  return null;
}

export const isReady = (slug: string | null | undefined, must: readonly BehaviourKey[] = MUST_HAVES): boolean => whyNotReady(slug, must) === null;
