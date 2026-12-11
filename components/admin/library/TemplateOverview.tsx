"use client";

// components/admin/library/TemplateOverview.tsx
// A template's Overview in the Library (docs/ARCHITECTURE.md D4, step 0b PR 5): its readiness (draft -> measured ->
// physio agreed -> ready for patients, moved one step at a time only with its evidence), the coverage grid (what was
// done x profiles, people per cell against the plan's goal, and what to record next), and the scoreboard (every labelled
// recording replayed in the browser through today's rules, scored against its labels, plus physio agreement). The plan
// and readiness are saved in capture_plans (migration 20261206000000_capture_plans.sql); the rules are in
// lib/library/coverage.ts and lib/library/scoreboard.ts.

import { useCallback, useEffect, useMemo, useState } from "react";
import { getSupabaseClient } from "@/lib/supabase/client";
import { C, Btn, SectionHeader } from "@/components/admin/ui";
import type { LibraryRecording } from "@/lib/library/library";
import { postureOf } from "@/lib/library/seenPosture";
import { passCriteria, total, type Score } from "@/lib/testing/labels";
import {
  agreement, allowedMoves, buildGrid, cellKey, coverage, nextToRecord, profilesOf, readinessChecks, rowsFor,
  PROFILE_COLS, PROFILE_LABEL, READINESS, READINESS_LABEL, ROW_LABEL,
  type Evidence, type Item, type ProfileCol, type Readiness,
} from "@/lib/library/coverage";
import { attemptOf, labelsFor, scoreRecording, type StoredLabel } from "@/lib/library/scoreboard";
import { downloadRecording } from "@/components/admin/library/recordingFile";
import type { LibraryData } from "@/components/admin/library/LibraryTab";
import type { TemplateRow } from "@/components/admin/library/TemplatesView";
import { InstrumentChecks } from "@/components/admin/library/InstrumentChecks";

export type Plan = {
  id?: string; goal_people: number; profiles: ProfileCol[]; readiness: Readiness;
  readiness_evidence: Record<string, unknown> | null; readiness_at: string | null;
};
export type LabelRow = StoredLabel & { recording_id: string };
export type Board = {
  total: Score; recordings: number; skipped: number; agreement: { n: number; agree: number; kappa: number | null };
  ranAt: string;
};

const DEFAULT_PLAN: Plan = { goal_people: 3, profiles: [...PROFILE_COLS], readiness: "draft", readiness_evidence: null, readiness_at: null };
const REVIEWED = new Set(["reviewed", "second_review", "in_dataset"]);

export function TemplateOverview({ data, template, rows, showToast, preload }: {
  data: LibraryData; template: TemplateRow; rows: LibraryRecording[]; showToast: (msg: string, ok?: boolean) => void;
  /** Everything already loaded (a preview); nothing is fetched. */
  preload?: { plan?: Partial<Plan>; labels: LabelRow[]; board?: Board };
}) {
  const supabase = useMemo(() => getSupabaseClient(), []);
  const [plan, setPlan] = useState<Plan>(DEFAULT_PLAN);
  const [labels, setLabels] = useState<LabelRow[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [posture, setPosture] = useState<"any" | "seated" | "standing">("any");
  const [board, setBoard] = useState<Board | null>(null);
  const [running, setRunning] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    if (preload) {
      setPlan({ ...DEFAULT_PLAN, ...preload.plan }); setLabels(preload.labels); setBoard(preload.board ?? null); setLoaded(true); return;
    }
    const ids = rows.map((r) => r.id);
    const chunks: string[][] = [];
    for (let i = 0; i < ids.length; i += 150) chunks.push(ids.slice(i, i + 150));
    const [p, ...ls] = await Promise.all([
      supabase.from("capture_plans").select("id, goal_people, profiles, readiness, readiness_evidence, readiness_at").eq("template_id", template.id).maybeSingle(),
      ...chunks.map((c) => supabase.from("recording_labels").select("recording_id, attempt, source, reached, held, faults, grade, labelled_by, created_at").in("recording_id", c)),
    ]);
    if (p.data) setPlan({ ...DEFAULT_PLAN, ...(p.data as Plan) });
    setLabels(ls.flatMap((q) => (q.data ?? []) as LabelRow[]));
    setLoaded(true);
  }, [supabase, rows, template.id, preload]);
  useEffect(() => { load(); }, [load]);

  const byRecording = useMemo(() => {
    const m = new Map<string, LabelRow[]>();
    for (const l of labels) m.set(l.recording_id, [...(m.get(l.recording_id) ?? []), l]);
    return m;
  }, [labels]);

  const items: Item[] = useMemo(() => rows.filter((r) => r.subject_id).map((r) => {
    const subject = data.subjects.find((s) => s.id === r.subject_id);
    const p = postureOf(r.context);
    return {
      recordingId: r.id, subjectId: r.subject_id!,
      posture: p === "seated" || p === "standing" ? p : "unknown",
      profiles: profilesOf({ profile: subject?.profile, script: r.script, target: r.context?.target ?? null, templateTarget: template.rom_acceptable_min }),
      attempts: labelsFor(byRecording.get(r.id) ?? []).labels.map(attemptOf),
    };
  }), [rows, data.subjects, byRecording, template.rom_acceptable_min]);

  const gridRows = rowsFor(template.slug);
  const grid = buildGrid(items, gridRows, plan.profiles, posture, items.filter((i) => !i.attempts.length).length);
  const cov = coverage(grid, plan.goal_people);
  const next = nextToRecord(grid, plan.goal_people);

  const realUsers = new Set(rows.filter((r) => r.source === "therapy" && REVIEWED.has(r.stage)).map((r) => r.subject_id)).size;
  const evidence: Evidence = {
    scored: board ? { attempts: board.total.attempts, pass: passCriteria(board.total).every((c) => c.ok !== false) } : null,
    agreement: board ? { n: board.agreement.n, agree: board.agreement.agree } : null,
    realUsers,
  };
  const checks = readinessChecks(evidence);
  const moves = allowedMoves(plan.readiness, evidence);

  const savePlan = async (patch: Partial<Plan>, msg: string) => {
    setSaving(true);
    const next = { ...plan, ...patch };
    const { error } = await supabase.from("capture_plans").upsert({
      template_id: template.id, goal_people: next.goal_people, profiles: next.profiles, readiness: next.readiness,
      readiness_evidence: next.readiness_evidence, readiness_at: next.readiness_at, updated_at: new Date().toISOString(),
      ...(patch.readiness ? { readiness_by: (await supabase.auth.getUser()).data.user?.id ?? null } : {}),
    }, { onConflict: "clinic_id,template_id" });
    setSaving(false);
    if (error) { showToast(error.message, false); return; }
    setPlan(next);
    showToast(msg);
  };

  const moveTo = (r: Readiness) => {
    const up = READINESS.indexOf(r) > READINESS.indexOf(plan.readiness);
    if (r === "ready" && !window.confirm("Mark this exercise ready for patients? The evidence below will be saved with it.")) return;
    void savePlan({
      readiness: r, readiness_at: new Date().toISOString(),
      readiness_evidence: { ...evidence, board: board ? { recordings: board.recordings, ranAt: board.ranAt, kappa: board.agreement.kappa } : null, direction: up ? "up" : "back" },
    }, `Readiness: ${READINESS_LABEL[r]}.`);
  };

  const runBoard = async () => {
    const todo = rows.filter((r) => r.storage_path && labelsFor(byRecording.get(r.id) ?? []).labels.length);
    const scores: Score[] = []; const pairs: Array<{ physioCounts: boolean | null; engineCounted: boolean | null }> = [];
    let skipped = 0;
    for (const [i, r] of todo.entries()) {
      setRunning(`Replaying ${i + 1} of ${todo.length}…`);
      try {
        const rec = await downloadRecording(supabase, r.storage_path!);
        await new Promise((ok) => setTimeout(ok, 0)); // let the progress line paint
        const s = scoreRecording(rec, byRecording.get(r.id) ?? []);
        scores.push(s.score); pairs.push(...s.pairs);
      } catch { skipped++; }
    }
    setRunning(null);
    setBoard({ total: total(scores), recordings: scores.length, skipped, agreement: agreement(pairs), ranAt: new Date().toISOString() });
  };

  if (!loaded) return <p style={{ color: C.textMuted, fontSize: 13 }}>Loading the plan…</p>;
  const labelledRecs = rows.filter((r) => labelsFor(byRecording.get(r.id) ?? []).labels.length).length;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      {/* Readiness */}
      <div>
        <SectionHeader title="Readiness" />
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: 10 }}>
          {READINESS.map((r, i) => {
            const here = plan.readiness === r;
            const done = READINESS.indexOf(plan.readiness) >= i;
            const check = r === "draft" ? null : checks[r];
            return (
              <div key={r} style={{ background: here ? C.blueDim : C.surface, border: `1px solid ${here ? C.blue : C.border}`, borderRadius: 10, padding: 12, display: "flex", flexDirection: "column", gap: 6 }}>
                <div style={{ display: "flex", gap: 6, alignItems: "center", fontWeight: 600, fontSize: 13 }}>
                  <span style={{ color: done ? C.green : C.textDim }}>{done ? "●" : "○"}</span>{i + 1}. {READINESS_LABEL[r]}
                </div>
                <span style={{ fontSize: 12, color: C.textMuted }}>
                  {r === "draft" ? "Not yet measured." : r === "measured" ? "Scoreboard bars met." : r === "physio_agreed" ? "Physios agree with the count 9 in 10." : "3 real users, sessions reviewed."}
                </span>
                {check && <span style={{ fontSize: 12, color: check.ok ? C.green : C.textMuted }}>{check.ok ? "✓ " : ""}{check.why}</span>}
                {moves.includes(r) && <Btn small variant={READINESS.indexOf(r) > READINESS.indexOf(plan.readiness) ? "primary" : "ghost"} onClick={() => moveTo(r)} disabled={saving}>
                  {READINESS.indexOf(r) > READINESS.indexOf(plan.readiness) ? `Mark ${READINESS_LABEL[r].toLowerCase()}` : "Move back here"}
                </Btn>}
              </div>
            );
          })}
        </div>
        {plan.readiness_at && <p style={{ fontSize: 12, color: C.textMuted, margin: "6px 0 0" }}>Set to {READINESS_LABEL[plan.readiness]} on {new Date(plan.readiness_at).toLocaleString()}.</p>}
      </div>

      {/* Coverage grid */}
      <div>
        <SectionHeader title="Coverage" />
        <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap", fontSize: 13, marginBottom: 10 }}>
          <span><b>{cov.met}</b> of {cov.cells} cells at goal</span>
          <span style={{ color: C.textMuted }}>· {grid.labelled} labelled recording{grid.labelled === 1 ? "" : "s"}{grid.unlabelled ? `, ${grid.unlabelled} not yet labelled` : ""}</span>
          <span style={{ flex: 1 }} />
          <label style={{ display: "flex", gap: 6, alignItems: "center" }}>Goal
            <input type="number" min={1} max={50} value={plan.goal_people}
              onChange={(e) => setPlan({ ...plan, goal_people: Math.max(1, Math.min(50, Number(e.target.value) || 1)) })}
              onBlur={() => savePlan({}, "Goal saved.")}
              style={{ width: 52, background: C.bg, color: C.text, border: `1px solid ${C.border}`, borderRadius: 6, padding: "4px 6px", fontSize: 13 }} />
            people a cell</label>
          {(["any", "seated", "standing"] as const).map((p) => (
            <button key={p} onClick={() => setPosture(p)} style={{ background: posture === p ? C.blueDim : "transparent", color: posture === p ? C.blue : C.textMuted, border: `1px solid ${C.border}`, borderRadius: 6, padding: "3px 10px", fontSize: 12, cursor: "pointer", fontFamily: "inherit" }}>
              {p === "any" ? "Any posture" : p === "seated" ? "Seated" : "Standing"}
            </button>
          ))}
        </div>
        <div style={{ overflowX: "auto", border: `1px solid ${C.border}`, borderRadius: 10, background: C.surface }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
            <thead>
              <tr style={{ textAlign: "left", color: C.textMuted, fontSize: 11, textTransform: "uppercase", letterSpacing: "0.05em" }}>
                <th style={{ padding: "10px 12px", borderBottom: `1px solid ${C.border}` }}>What was done</th>
                {PROFILE_COLS.map((c) => {
                  const on = plan.profiles.includes(c);
                  return (
                    <th key={c} style={{ padding: "10px 12px", borderBottom: `1px solid ${C.border}`, whiteSpace: "nowrap", opacity: on ? 1 : 0.5 }}>
                      <label style={{ cursor: "pointer", display: "flex", gap: 6, alignItems: "center" }} title={on ? "In the plan: click to leave it out" : "Not in the plan: click to add it"}>
                        <input type="checkbox" checked={on} onChange={() => savePlan({ profiles: on ? plan.profiles.filter((x) => x !== c) : PROFILE_COLS.filter((x) => x === c || plan.profiles.includes(x)) }, "Plan saved.")} />
                        {PROFILE_LABEL[c]}
                      </label>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {gridRows.map((row) => (
                <tr key={row} style={{ borderBottom: `1px solid ${C.border}` }}>
                  <td style={{ padding: "8px 12px", fontWeight: row === "clean" ? 600 : 400, whiteSpace: "nowrap" }}>{ROW_LABEL[row]}</td>
                  {PROFILE_COLS.map((col) => {
                    if (!plan.profiles.includes(col)) return <td key={col} style={{ padding: "8px 12px", color: C.textDim }}>—</td>;
                    const cell = grid.cells[cellKey(row, col)];
                    const met = cell.people >= plan.goal_people;
                    const bg = met ? `${C.green}22` : cell.people ? `${C.orange}1c` : "transparent";
                    return (
                      <td key={col} style={{ padding: "8px 12px", background: bg }}>
                        <div style={{ fontWeight: 600, color: met ? C.green : cell.people ? C.text : C.textDim }}>{cell.people} / {plan.goal_people} {plan.goal_people === 1 ? "person" : "people"}</div>
                        <div style={{ fontSize: 11, color: C.textMuted }}>{cell.attempts} attempt{cell.attempts === 1 ? "" : "s"} · {cell.recordings} rec.</div>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {next.length > 0 && (
          <p style={{ fontSize: 13, margin: "10px 0 0" }}>
            <b>Record next:</b> {next.map((n) => `${ROW_LABEL[n.row].toLowerCase()} · ${PROFILE_LABEL[n.col].toLowerCase()} (${n.people} of ${plan.goal_people})`).join("; ")}.
          </p>
        )}
        <p style={{ fontSize: 12, color: C.textMuted, margin: "6px 0 0" }}>
          Attempts come from a physio&apos;s review where there is one, else the script. Profiles come from each person&apos;s profile: older is 70+;
          limited is the limited script, a target at least 20% under the template&apos;s, or a stiff or frozen shoulder; hypermobile from the condition.
        </p>
      </div>

      {/* Scoreboard */}
      <div>
        <SectionHeader title="Scoreboard" />
        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", fontSize: 13 }}>
          <Btn variant="primary" small onClick={runBoard} disabled={!!running || !labelledRecs}>{board ? "Run again" : "Run the scoreboard"}</Btn>
          <span style={{ color: C.textMuted }}>{running ?? (labelledRecs ? `Replays the ${labelledRecs} labelled recording${labelledRecs === 1 ? "" : "s"} in this browser through today's rules.` : "No labelled recordings yet.")}</span>
        </div>
        {board && (
          <div style={{ marginTop: 12, background: C.surface, border: `1px solid ${C.border}`, borderRadius: 10, padding: 14, fontSize: 13, display: "flex", flexDirection: "column", gap: 6 }}>
            <div style={{ display: "flex", gap: 22, flexWrap: "wrap" }}>
              <span><b>{board.total.attempts}</b> labelled attempts in {board.recordings} recordings{board.skipped ? ` (${board.skipped} couldn't be read)` : ""}</span>
              <span>right <b>{board.total.correct}</b></span>
              <span>clean failed <b>{board.total.cleanFailed}</b> / {board.total.cleanAttempts}</span>
              <span>flawed passed <b>{board.total.flawedPassed}</b> / {board.total.flawed}</span>
              {board.total.extras > 0 && <span>extra verdicts {board.total.extras}</span>}
            </div>
            {passCriteria(board.total).map((c) => (
              <div key={c.name} style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <span style={{ width: 42, flex: "none", fontWeight: 700, color: c.ok === null ? C.textMuted : c.ok ? C.green : C.red }}>{c.ok === null ? "INFO" : c.ok ? "PASS" : "FAIL"}</span>
                <span>{c.name}</span><span style={{ color: C.textMuted }}>· {c.detail}</span>
              </div>
            ))}
            <div style={{ borderTop: `1px solid ${C.border}`, paddingTop: 8, marginTop: 4 }}>
              <b>Physio agreement:</b>{" "}
              {board.agreement.n
                ? `${board.agreement.agree} of ${board.agreement.n} graded attempts (${Math.round((100 * board.agreement.agree) / board.agreement.n)}%)${board.agreement.kappa !== null ? `, kappa ${board.agreement.kappa.toFixed(2)}` : ""}. Full and partial count as "would count".`
                : "no physio-graded attempts yet (Review a recording to grade them)."}
            </div>
          </div>
        )}
      </div>

      {/* v0.76.0: the app's angles against a goniometer or inclinometer (angle_checks). */}
      <InstrumentChecks slug={template.slug} showToast={showToast} preload={preload ? [] : undefined} />
    </div>
  );
}
