// ============================================================
// lib/goals/load.ts — reading a patient's goals and runs (v0.66.0)
// ============================================================
// Works with any Supabase client: the service role on the server (results route, portal) or the physio's own client
// in the admin (RLS keeps it to their clinic).
// ============================================================

import type { SupabaseClient } from "@supabase/supabase-js";
import type { GoalRow, GoalRun } from "@/lib/goals/goals";

export const GOAL_SELECT = "id, kind, title, why, exercise_slug, target_deg, baseline_deg, days_per_week, weeks, stage, status, due_date, achieved_at, achieved_by, created_at";

export function toGoal(r: any): GoalRow {
  return {
    ...r,
    target_deg: r.target_deg === null || r.target_deg === undefined ? null : Number(r.target_deg),
    baseline_deg: r.baseline_deg === null || r.baseline_deg === undefined ? null : Number(r.baseline_deg),
  };
}

/** A patient's runs for the goals (each with its exercises' slug, average counted rep and reps). */
export async function goalRuns(db: SupabaseClient, patientId: string, limit = 300): Promise<GoalRun[]> {
  const { data } = await db.from("session_results")
    .select("started_at, exercise_results(reps_successful, avg_metric_degrees, exercise_templates(slug))")
    .eq("patient_id", patientId).order("started_at", { ascending: false }).limit(limit);
  return ((data ?? []) as any[]).map((r) => ({
    at: r.started_at,
    exercises: (r.exercise_results ?? []).map((e: any) => ({
      slug: e.exercise_templates?.slug ?? null, avg: e.avg_metric_degrees ?? null, reps: e.reps_successful ?? 0,
    })),
  }));
}
