// ============================================================
// lib/server/goals.ts — reading a patient's goals and runs with the service role (v0.66.0)
// ============================================================
// Server only (the service role). Used by the results route (goals reached by the numbers are marked achieved, which
// notifies the patient through the database trigger) and by the portal and the session page.
// ============================================================

import type { SupabaseClient } from "@supabase/supabase-js";
import { newlyReached } from "@/lib/goals/goals";
import { GOAL_SELECT, goalRuns, toGoal } from "@/lib/goals/load";

/** Marks the patient's goals reached by the numbers as achieved; returns their titles. Never throws. */
export async function autoAchieve(db: SupabaseClient, patientId: string): Promise<string[]> {
  try {
    const { data } = await db.from("patient_goals").select(GOAL_SELECT).eq("patient_id", patientId).eq("status", "active").neq("kind", "personal");
    const goals = ((data ?? []) as any[]).map(toGoal);
    if (!goals.length) return [];
    const reached = newlyReached(goals, await goalRuns(db, patientId));
    if (!reached.length) return [];
    const { data: done } = await db.from("patient_goals").update({ status: "achieved", achieved_by: "auto" })
      .in("id", reached.map((g) => g.id)).eq("status", "active").select("title");
    return ((done ?? []) as any[]).map((g) => g.title);
  } catch {
    return [];
  }
}
