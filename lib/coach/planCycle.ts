// ============================================================
// lib/coach/planCycle.ts
// ============================================================
// The plan's full cycle for one run (v0.86.0, the owner: "see how Leena built the plan, how she assesses it as she
// delivers it, and how she evaluated it after the session"): saved as session_results.plan_cycle.
//   built:  when the plans were made, by which model, how long it took, and what they were built from (planBasis);
//   track:  how each exercise's plan went live (planTrack.ts);
//   review: the review after the session (planReview.ts), written by the server, never sent by the browser.
// The plans themselves stay in session_results.coach_plans (v0.85.0). Pure.
// ============================================================

import { cleanTracks, type ExerciseTrack } from "@/lib/coach/planTrack";
import { readReview, type PlanReview } from "@/lib/coach/planReview";
import type { PlanBasis } from "@/lib/coach/exercisePlan";

export type PlanBuilt = { at: string; model: string | null; ms: number | null; error: string | null; basis: PlanBasis | null };
export type PlanCycle = { built: PlanBuilt | null; track: ExerciseTrack[]; review: PlanReview | null };

const strs = (v: unknown, n: number, max: number) =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, n).map((x) => x.slice(0, max)) : [];

function cleanBuilt(raw: any): PlanBuilt | null {
  if (!raw || typeof raw !== "object" || typeof raw.at !== "string") return null;
  const b = raw.basis;
  return {
    at: raw.at.slice(0, 40),
    model: typeof raw.model === "string" ? raw.model.slice(0, 80) : null,
    ms: typeof raw.ms === "number" && Number.isFinite(raw.ms) ? Math.round(raw.ms) : null,
    error: typeof raw.error === "string" ? raw.error.slice(0, 200) : null,
    basis: b && typeof b === "object" ? {
      session: strs(b.session, 40, 300),
      exercises: (Array.isArray(b.exercises) ? b.exercises : []).slice(0, 30)
        .filter((e: any) => typeof e?.index === "number").map((e: any) => ({ index: Math.round(e.index), lines: strs(e.lines, 20, 400) })),
    } : null,
  };
}

/** From the browser: built and track only (the review is the server's). Null when there is nothing. */
export function cleanCycle(raw: unknown): PlanCycle | null {
  const r = (raw && typeof raw === "object" ? raw : null) as any;
  if (!r) return null;
  const built = cleanBuilt(r.built), track = cleanTracks(r.track) ?? [];
  if (!built && !track.length) return null;
  return { built, track, review: null };
}

/** As stored (the admin and the review route read it). */
export function readCycle(raw: unknown): PlanCycle | null {
  const r = (raw && typeof raw === "object" ? raw : null) as any;
  if (!r) return null;
  const c = cleanCycle(r);
  const review = readReview(r.review);
  if (!c && !review) return null;
  return { built: c?.built ?? null, track: c?.track ?? [], review };
}
