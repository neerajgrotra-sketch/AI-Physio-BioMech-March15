"use client";
// ============================================================
// components/admin/SessionRuns.tsx — the physio's list of session runs (v0.65.0, docs/SESSION_REVIEW.md step 2)
// ============================================================
// Every `session_results` row is a run. `loadRuns` reads them with the physio's own client (RLS keeps it to their
// clinic) for one patient, or every unreviewed run in the clinic; `RunsList` shows one row each with the numbers from
// lib/review/runs.ts. A click opens the run's result (SessionResultsPanel in app/admin/page.tsx), where it can be
// marked reviewed.
// ============================================================

import type { SupabaseClient } from "@supabase/supabase-js";
import { C } from "@/components/admin/ui";
import { assignmentCode } from "@/lib/app/assignment";
import { endedWords, runSummary, type RunRow, type RunSummary } from "@/lib/review/runs";

export type RunItem = RunSummary & { title: string; patientId: string | null; patientName: string | null };

const SELECT = "id, prescription_id, patient_id, started_at, duration_ms, mobility_score, patient_feedback, physio_reviewed, reviewed_at, " +
  "exercise_results(sequence_order, reps_prescribed, reps_successful, avg_metric_degrees, target_metric_degrees, failed_hold_count, failed_height_count, failed_balance_count, failed_isolation_count, movement_timeline, exercise_templates(slug))";

/** One patient's runs, or (no patient) the clinic's unreviewed runs; newest first. */
export async function loadRuns(supabase: SupabaseClient, opts: { patientId?: string; unreviewed?: boolean; limit?: number }): Promise<RunItem[]> {
  let q = supabase.from("session_results").select(SELECT).order("started_at", { ascending: false }).limit(opts.limit ?? 100);
  if (opts.patientId) q = q.eq("patient_id", opts.patientId);
  if (opts.unreviewed) q = q.eq("physio_reviewed", false);
  const { data, error } = await q;
  if (error || !data) return [];
  const rows = data as any[];
  const sessionIds = Array.from(new Set(rows.map((r) => r.prescription_id).filter(Boolean)));
  const patientIds = Array.from(new Set(rows.map((r) => r.patient_id).filter(Boolean)));
  const [sessQ, patQ] = await Promise.all([
    sessionIds.length ? supabase.from("sessions").select("id, title, progress, capture_subject_id").in("id", sessionIds) : Promise.resolve({ data: [] as any[] }),
    !opts.patientId && patientIds.length ? supabase.from("patients").select("id, first_name, last_name, full_name").in("id", patientIds) : Promise.resolve({ data: [] as any[] }),
  ]);
  const sessions = new Map<string, any>((sessQ.data ?? []).map((s: any) => [s.id, s]));
  const patients = new Map<string, string>((patQ.data ?? []).map((p: any) => [p.id, `${p.first_name ?? ""} ${p.last_name ?? ""}`.trim() || p.full_name || "Patient"]));
  return rows
    .filter((r) => !sessions.get(r.prescription_id)?.capture_subject_id) // Library captures aren't therapy
    .map((r) => {
      const s = sessions.get(r.prescription_id);
      const run: RunRow = {
        ...r,
        exercises: [...(r.exercise_results ?? [])].sort((a: any, b: any) => (a.sequence_order ?? 0) - (b.sequence_order ?? 0))
          .map((e: any) => ({ ...e, slug: e.exercise_templates?.slug ?? null })),
      };
      const total = typeof s?.progress?.total === "number" ? s.progress.total : null;
      return { ...runSummary(run, total), title: s?.title ?? "Session", patientId: r.patient_id, patientName: patients.get(r.patient_id) ?? null };
    });
}

const when = (iso: string) => new Date(iso).toLocaleString("en-CA", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const feel = (f: string | null) => (f === "great" ? "😊 felt good" : f === "hard" ? "😞 felt hard" : f === "okay" ? "😐 okay" : null);

export function RunsList({ runs, onOpen, showPatient, empty }: { runs: RunItem[]; onOpen: (r: RunItem) => void; showPatient?: boolean; empty?: string }) {
  if (!runs.length) return <div style={{ fontSize: 13, color: C.textDim, padding: "18px 0", textAlign: "center" }}>{empty ?? "No session runs yet."}</div>;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      {runs.map((r) => {
        const tone = r.ended === "complete" ? C.green : r.ended === "part" ? C.orange : C.textMuted;
        const scoreTone = r.score === null ? C.textMuted : r.score >= 80 ? C.green : r.score >= 60 ? C.orange : C.red;
        return (
          <button key={r.id} onClick={() => onOpen(r)} style={{ textAlign: "left", background: C.bg, border: `1px solid ${r.reviewed ? C.border : C.blue + "55"}`, borderRadius: 8, padding: "12px 14px", cursor: "pointer", display: "flex", gap: 14, alignItems: "center", fontFamily: "inherit", color: C.text }}>
            <div style={{ width: 52, flexShrink: 0, textAlign: "center" }}>
              <div style={{ fontSize: 22, fontWeight: 800, color: scoreTone, lineHeight: 1 }}>{r.score ?? "–"}</div>
              <div style={{ fontSize: 10, color: C.textDim, marginTop: 2 }}>score</div>
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ display: "flex", gap: 8, alignItems: "baseline", flexWrap: "wrap" as const }}>
                {showPatient && r.patientName && <span style={{ fontSize: 13, fontWeight: 700 }}>{r.patientName}</span>}
                <span style={{ fontSize: 13, fontWeight: showPatient ? 500 : 700, color: showPatient ? C.textMuted : C.text }}>{r.title}</span>
                {r.sessionId && <span style={{ fontSize: 11, fontFamily: "ui-monospace, monospace", color: C.textDim }}>{assignmentCode(r.sessionId)}</span>}
              </div>
              <div style={{ fontSize: 12, color: C.textMuted, marginTop: 3 }}>
                {when(r.at)}{r.minutes ? ` · ${r.minutes} min` : ""} · <span style={{ color: tone, fontWeight: 600 }}>{endedWords(r)}</span> · {r.reps}/{r.repsPlanned} reps
                {r.reach !== null ? ` · reach ${r.reach}% of target` : ""}{feel(r.feeling) ? ` · ${feel(r.feeling)}` : ""}
              </div>
              {r.faults.length > 0 && (
                <div style={{ display: "flex", gap: 4, flexWrap: "wrap" as const, marginTop: 6 }}>
                  {r.faults.map((f) => <span key={f.reason} style={{ fontSize: 11, padding: "1px 8px", borderRadius: 10, background: C.surface, border: `1px solid ${C.border}`, color: C.textMuted }}>{f.words} ×{f.n}</span>)}
                </div>
              )}
            </div>
            <span style={{ flexShrink: 0, fontSize: 11, fontWeight: 700, padding: "3px 9px", borderRadius: 10, background: r.reviewed ? "rgba(34,197,94,0.1)" : C.blue + "18", color: r.reviewed ? C.green : C.blue }}>
              {r.reviewed ? "✓ Reviewed" : "To review"}
            </span>
          </button>
        );
      })}
    </div>
  );
}
