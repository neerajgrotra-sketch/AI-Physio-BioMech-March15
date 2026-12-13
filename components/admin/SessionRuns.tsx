"use client";
// ============================================================
// components/admin/SessionRuns.tsx — the physio's list of session runs (v0.65.0, docs/SESSION_REVIEW.md step 2)
// ============================================================
// Every `session_results` row is a run. `loadRuns` reads them with the physio's own client (RLS keeps it to their
// clinic) for one patient, or every unreviewed run in the clinic; `RunsList` shows one row each with the numbers from
// lib/review/runs.ts. A click opens the run's result (SessionResultsPanel in app/admin/page.tsx), where it can be
// reviewed.
// v0.90.0 (the owner: a reference for each run, and alerts so physios see at a glance which runs had issues): each run
// carries its reference (`ref`, copyable), its alerts (lib/review/alerts.ts) as chips with icons, a coloured edge for
// the most serious, the physio's review text, and the list can be filtered by level (`RunFilters`).
// ============================================================

import { useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { C } from "@/components/admin/ui";
import { assignmentCode } from "@/lib/app/assignment";
import { repeatBadge } from "@/lib/session/repeats";
import { endedWords, runRef, runSummary, type RunRow, type RunSummary } from "@/lib/review/runs";
import { LEVEL_WORDS, type Alert, type AlertLevel } from "@/lib/review/alerts";

export type RunItem = RunSummary & { title: string; patientId: string | null; patientName: string | null; ref: string | null; runNo: number; runCount: number; repeatRound: number | null };

const SELECT = "id, prescription_id, patient_id, started_at, duration_ms, mobility_score, patient_feedback, physio_reviewed, reviewed_at, " +
  "physio_notes, repeat_round, adaptations, plan_cycle, calibration_checks, scan_quality, looks, questionnaire, " +
  "exercise_results(sequence_order, reps_prescribed, reps_successful, reps_failed, avg_metric_degrees, target_metric_degrees, failed_hold_count, failed_height_count, failed_balance_count, failed_isolation_count, movement_timeline, exercise_templates(slug))";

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
  const [sessQ, patQ, allQ] = await Promise.all([
    sessionIds.length ? supabase.from("sessions").select("id, title, progress, capture_subject_id").in("id", sessionIds) : Promise.resolve({ data: [] as any[] }),
    !opts.patientId && patientIds.length ? supabase.from("patients").select("id, first_name, last_name, full_name").in("id", patientIds) : Promise.resolve({ data: [] as any[] }),
    // every run of these assignments, to number each run (A-…-2)
    sessionIds.length ? supabase.from("session_results").select("id, prescription_id, started_at").in("prescription_id", sessionIds) : Promise.resolve({ data: [] as any[] }),
  ]);
  const sessions = new Map<string, any>((sessQ.data ?? []).map((s: any) => [s.id, s]));
  const patients = new Map<string, string>((patQ.data ?? []).map((p: any) => [p.id, `${p.first_name ?? ""} ${p.last_name ?? ""}`.trim() || p.full_name || "Patient"]));
  const order = new Map<string, string[]>();
  for (const r of [...(allQ.data ?? [])].sort((a: any, b: any) => Date.parse(a.started_at) - Date.parse(b.started_at))) {
    const list = order.get(r.prescription_id) ?? [];
    list.push(r.id); order.set(r.prescription_id, list);
  }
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
      const list = order.get(r.prescription_id) ?? [r.id];
      const runNo = Math.max(1, list.indexOf(r.id) + 1), runCount = Math.max(1, list.length);
      return {
        ...runSummary(run, total), title: s?.title ?? "Session", patientId: r.patient_id, patientName: patients.get(r.patient_id) ?? null,
        ref: runRef(r.prescription_id ? assignmentCode(r.prescription_id) : null, runNo, runCount), runNo, runCount,
        repeatRound: typeof r.repeat_round === "number" ? r.repeat_round : null,
      };
    });
}

/** Each level's colours and words. */
export const LEVEL_STYLE: Record<AlertLevel | "fine", { color: string; bg: string; icon: string; words: string }> = {
  safety: { color: C.red, bg: C.redDim, icon: "🛑", words: LEVEL_WORDS.safety },
  attention: { color: C.orange, bg: C.orangeDim, icon: "⚠️", words: LEVEL_WORDS.attention },
  setup: { color: C.blue, bg: C.blueDim, icon: "📐", words: LEVEL_WORDS.setup },
  fine: { color: C.green, bg: C.greenDim, icon: "✓", words: "Looks fine" },
};

/** The alerts as chips (hover for what each means). */
export function AlertChips({ alerts, size = 12 }: { alerts: Alert[]; size?: number }) {
  if (!alerts.length) return null;
  return (
    <div style={{ display: "flex", gap: 6, flexWrap: "wrap" as const }}>
      {alerts.map((a) => {
        const st = LEVEL_STYLE[a.level];
        return (
          <span key={a.id} title={a.detail} style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: size, fontWeight: 650, padding: "3px 10px 3px 8px",
            borderRadius: 999, background: st.bg, color: st.color, border: `1px solid ${st.color}33`, whiteSpace: "nowrap" as const }}>
            <span aria-hidden style={{ fontSize: size + 1 }}>{a.icon}</span>{a.label}
          </span>
        );
      })}
    </div>
  );
}

/** A run's reference, copied on click. */
export function RunRef({ value, big }: { value: string | null; big?: boolean }) {
  const [copied, setCopied] = useState(false);
  if (!value) return null;
  return (
    <span role="button" tabIndex={0} title="Session reference: click to copy"
      onClick={(e) => { e.stopPropagation(); navigator.clipboard?.writeText(value).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1200); }); }}
      onKeyDown={(e) => { if (e.key === "Enter") { e.stopPropagation(); navigator.clipboard?.writeText(value); setCopied(true); setTimeout(() => setCopied(false), 1200); } }}
      style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: big ? 12 : 11, fontWeight: 600, fontFamily: "ui-monospace, monospace",
        padding: big ? "3px 9px" : "1px 7px", borderRadius: 6, background: C.surfaceHover, border: `1px solid ${C.border}`, color: copied ? C.green : C.textMuted, cursor: "copy" }}>
      {copied ? "✓ copied" : <>#{value} <span aria-hidden style={{ opacity: 0.6 }}>⧉</span></>}
    </span>
  );
}

const when = (iso: string) => new Date(iso).toLocaleString("en-CA", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const feel = (f: string | null) => (f === "great" ? "😊 felt good" : f === "hard" ? "😞 felt hard" : f === "okay" ? "😐 okay" : null);

export type RunFilter = "all" | AlertLevel | "fine";
const matches = (r: RunItem, f: RunFilter) => f === "all" || (f === "fine" ? r.level === null : r.level === f);

/** The filter bar: how many runs at each level, one tap to see only those. */
export function RunFilters({ runs, value, onChange }: { runs: RunItem[]; value: RunFilter; onChange: (f: RunFilter) => void }) {
  const items: Array<{ id: RunFilter; label: string; color: string; n: number }> = [
    { id: "all" as RunFilter, label: "All", color: C.text as string, n: runs.length },
    ...(["safety", "attention", "setup", "fine"] as const).map((l) => ({ id: l as RunFilter, label: `${LEVEL_STYLE[l].icon} ${LEVEL_STYLE[l].words}`, color: LEVEL_STYLE[l].color, n: runs.filter((r) => matches(r, l)).length })),
  ].filter((i) => i.id === "all" || i.n > 0);
  if (items.length <= 2) return null; // everything at one level: nothing to filter
  return (
    <div style={{ display: "flex", gap: 6, flexWrap: "wrap" as const, marginBottom: 12 }}>
      {items.map((i) => {
        const on = value === i.id;
        return (
          <button key={i.id} onClick={() => onChange(i.id)} style={{ fontFamily: "inherit", fontSize: 12.5, fontWeight: 650, padding: "6px 12px", borderRadius: 999, cursor: "pointer",
            background: on ? i.color : C.surface, color: on ? "#fff" : i.color, border: `1px solid ${on ? i.color : C.border}` }}>
            {i.label} <span style={{ opacity: 0.8, marginLeft: 2 }}>{i.n}</span>
          </button>
        );
      })}
    </div>
  );
}

/** How many need a look, in words ("2 need a look first"). */
export function flaggedWords(runs: RunItem[]): string | null {
  const safety = runs.filter((r) => r.level === "safety").length, attention = runs.filter((r) => r.level === "attention").length;
  const bits = [safety && `${safety} safety`, attention && `${attention} need${attention === 1 ? "s" : ""} attention`].filter(Boolean);
  return bits.length ? bits.join(" · ") : null;
}

export function RunsList({ runs, onOpen, showPatient, empty, filter = true, pageSize }: { runs: RunItem[]; onOpen: (r: RunItem) => void; showPatient?: boolean; empty?: string; filter?: boolean; pageSize?: number }) {
  const [f, setF] = useState<RunFilter>("all");
  const [limit, setLimit] = useState(pageSize ?? Infinity);
  if (!runs.length) return <div style={{ fontSize: 13, color: C.textDim, padding: "18px 0", textAlign: "center" }}>{empty ?? "No session runs yet."}</div>;
  const matching = runs.filter((r) => matches(r, f));
  const shown = matching.slice(0, limit);
  return (
    <div>
      {filter && <RunFilters runs={runs} value={f} onChange={setF} />}
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {shown.map((r) => {
          const lv = r.ended === "none" ? null : LEVEL_STYLE[r.level ?? "fine"];
          const tone = r.ended === "complete" ? C.green : r.ended === "part" ? C.orange : C.textMuted;
          const scoreTone = r.score === null ? C.textMuted : r.score >= 80 ? C.green : r.score >= 60 ? C.orange : C.red;
          const faults = r.faults.filter((x) => x.n > 0);
          return (
            <div key={r.id} role="button" tabIndex={0} onClick={() => onOpen(r)} onKeyDown={(e) => { if (e.key === "Enter") onOpen(r); }}
              style={{ position: "relative", background: C.surface, border: `1px solid ${r.reviewed ? C.border : (lv?.color ?? C.blue) + "55"}`, borderRadius: 12,
                padding: "14px 16px 14px 20px", cursor: "pointer", display: "flex", gap: 16, alignItems: "flex-start", color: C.text, overflow: "hidden",
                boxShadow: r.reviewed ? "none" : "0 1px 3px rgba(15,17,23,0.05)", opacity: r.reviewed ? 0.85 : 1 }}>
              {/* the most serious level, as an edge */}
              <span aria-hidden style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: 5, background: lv?.color ?? C.border }} />
              <div style={{ width: 56, flexShrink: 0, textAlign: "center", paddingTop: 2 }}>
                <div style={{ fontSize: 24, fontWeight: 800, color: scoreTone, lineHeight: 1 }}>{r.score ?? "–"}</div>
                <div style={{ fontSize: 10, color: C.textDim, marginTop: 3 }}>score</div>
              </div>
              <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 7 }}>
                <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" as const }}>
                  {showPatient && r.patientName && <span style={{ fontSize: 14, fontWeight: 750 }}>{r.patientName}</span>}
                  <span style={{ fontSize: 14, fontWeight: showPatient ? 500 : 700, color: showPatient ? C.textMuted : C.text }}>{r.title}</span>
                  <RunRef value={r.ref} />
                  {r.repeatRound ? <span title={repeatBadge(r.repeatRound) ?? ""} style={{ fontSize: 11, fontWeight: 700, padding: "1px 7px", borderRadius: 10, background: "#E8F6EE", color: "#1F7A4A", border: "1px solid #1F7A4A40" }}>🔁 Extra round{r.repeatRound > 1 ? ` ${r.repeatRound}` : ""}</span> : null}
                  {r.runCount > 1 && <span style={{ fontSize: 11, color: C.textDim }}>run {r.runNo} of {r.runCount}</span>}
                </div>
                <div style={{ fontSize: 12.5, color: C.textMuted }}>
                  {when(r.at)}{r.minutes ? ` · ${r.minutes} min` : ""} · <span style={{ color: tone, fontWeight: 600 }}>{endedWords(r)}</span> · {r.reps}/{r.repsPlanned} reps
                  {r.misses > 0 ? ` · ${r.misses} missed` : ""}{r.reach !== null ? ` · reach ${r.reach}% of target` : ""}{feel(r.feeling) ? ` · ${feel(r.feeling)}` : ""}
                </div>
                {r.alerts.length > 0 && <AlertChips alerts={r.alerts} />}
                {faults.length > 0 && (
                  <div style={{ display: "flex", gap: 4, flexWrap: "wrap" as const, alignItems: "center" }}>
                    <span style={{ fontSize: 11, color: C.textDim, marginRight: 2 }}>Missed for:</span>
                    {faults.map((x) => <span key={x.reason} style={{ fontSize: 11, padding: "1px 8px", borderRadius: 10, background: C.bg, border: `1px solid ${C.border}`, color: C.textMuted }}>{x.words} ×{x.n}</span>)}
                  </div>
                )}
                {r.note && (
                  <div style={{ fontSize: 12.5, color: C.text, background: C.bg, borderLeft: `3px solid ${C.blue}`, borderRadius: 6, padding: "6px 10px",
                    whiteSpace: "nowrap" as const, overflow: "hidden", textOverflow: "ellipsis" }} title={r.note}>💬 {r.note}</div>
                )}
              </div>
              <div style={{ flexShrink: 0, display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 6 }}>
                {lv && !r.reviewed && (
                  <span style={{ fontSize: 11, fontWeight: 750, padding: "3px 10px", borderRadius: 999, background: lv.bg, color: lv.color, whiteSpace: "nowrap" as const }}>
                    {lv.icon} {lv.words}
                  </span>
                )}
                <span style={{ fontSize: 11, fontWeight: 700, padding: "3px 10px", borderRadius: 999, background: r.reviewed ? C.greenDim : C.blueDim, color: r.reviewed ? C.green : C.blue, whiteSpace: "nowrap" as const }}>
                  {r.reviewed ? "✓ Reviewed" : "To review"}
                </span>
              </div>
            </div>
          );
        })}
        {!shown.length && <div style={{ fontSize: 13, color: C.textDim, padding: "12px 0", textAlign: "center" }}>No runs at this level.</div>}
        {matching.length > shown.length && pageSize && (
          <button onClick={() => setLimit((n) => n + pageSize)} style={{ border: "none", background: "none", color: C.blue, fontWeight: 600, cursor: "pointer", fontSize: 13, padding: 0, fontFamily: "inherit", textAlign: "left" }}>
            Show {Math.min(pageSize, matching.length - shown.length)} more of {matching.length - shown.length}
          </button>
        )}
      </div>
    </div>
  );
}
