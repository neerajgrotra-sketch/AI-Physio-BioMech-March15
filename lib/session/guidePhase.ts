// ============================================================
// lib/session/guidePhase.ts
// ============================================================
// v0.55.1 (run A-80B599BE, the owner: "sit to stand: no demo by Leena on how to do it, she was just following the
// person"). In sit to stand the rep machine sits in "lifting" the whole time the patient is seated, ready to rise
// (the knee angle starts below the start line). The guide reads "lifting" as a rep under way, so it mirrored the
// seated patient and never demonstrated, and the narration ("Watch me first…") only runs in "ready". For the guide,
// seated and not yet rising is "ready". Pure. Tested by guidePhase.test.ts.
// ============================================================

import { ruleFor } from "@/lib/exercises/rulebook";

// Streamlining step 2f: any movement that rises from a seat (lib/exercises/movements, `camera.reach` "stand_up").
export function guidePhase(slug: string | null | undefined, phase: string, metric: number | null, startThreshold: number | null | undefined): string {
  if (ruleFor(slug)?.camera.reach === "stand_up" && phase === "lifting" && (metric === null || startThreshold == null || metric < startThreshold)) return "ready";
  return phase;
}
