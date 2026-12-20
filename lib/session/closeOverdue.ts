// ============================================================
// lib/session/closeOverdue.ts — close protocols not finished in time (v0.137.0)
// ============================================================
// The rule is lib/session/outcome.ts `isOverdue` (the clinic's Coach Lab "Close unfinished protocols after"). This
// writes it: the overdue rows become status completed, pause_reason "closed_unfinished", and the rows passed in are
// updated in place so the page shows them closed at once. Run where sessions are loaded: the patient portal and the
// session link (service role, server side) and the admin (as clinic staff). A write that fails changes nothing shown.
// ============================================================

import { CLOSED_UNFINISHED, isOverdue, type OutcomeInput } from "@/lib/session/outcome";

type Row = OutcomeInput & { id: string; status: string; pause_reason?: string | null };
// The one call used: update(...).in("id", ids).in("status", [...]) (any Supabase client).
type Db = { from: (t: string) => any };

/** The rows overdue now (pure). */
export const overdueRows = <T extends Row>(rows: T[], now: Date, days: number): T[] => rows.filter((r) => isOverdue(r, now, days));

/** Closes the overdue rows; returns their ids. */
export async function closeOverdue<T extends Row>(db: Db, rows: T[], days: number, now: Date = new Date()): Promise<string[]> {
  const due = overdueRows(rows, now, days);
  if (!due.length) return [];
  const ids = due.map((r) => r.id);
  try {
    const { error } = await db.from("sessions").update({ ...CLOSED_UNFINISHED, updated_at: now.toISOString() })
      .in("id", ids).in("status", ["in_progress", "paused", "completed"]);
    if (error) return [];
  } catch { return []; }
  for (const r of due) { r.status = CLOSED_UNFINISHED.status; r.pause_reason = CLOSED_UNFINISHED.pause_reason; }
  return ids;
}
