"use client";
// ============================================================
// components/admin/GoalsPanel.tsx — the patient's goals, set by the physio (v0.66.0)
// ============================================================
// On the patient's page. Goals are written with the physio's own client (RLS: the clinic's staff) into
// `patient_goals`; the database notifies the patient of a new goal and of each one achieved. Movement goals are set in
// degrees here (knees as "within N° of straight"); the patient sees only % of the way and words (lib/goals/goals.ts).
// Movement and consistency goals are marked achieved by the server when a session's results reach them; any goal can be
// marked achieved here.
// ============================================================

import { useCallback, useEffect, useState } from "react";
import { getSupabaseClient } from "@/lib/supabase/client";
import { C, Btn } from "@/components/admin/ui";
import { notifyPatient } from "@/components/admin/PortalPanel";
import { templateLine } from "@/lib/library/clinicalNames";
import {
  STAGE_WORDS, baselineAt, checkGoal, goalSlugOk, isKnee, kneeTargetFromStraight, progressOf, straightFromKneeTarget,
  type GoalKind, type GoalRow, type GoalRun, type GoalStage,
} from "@/lib/goals/goals";
import { GOAL_SELECT, goalRuns, toGoal } from "@/lib/goals/load";

const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
const KIND_WORDS: Record<GoalKind, string> = { movement: "💪 Movement", consistency: "📅 Consistency", personal: "⭐ Personal" };
const input = { background: C.bg, border: `1px solid ${C.border}`, borderRadius: 6, padding: "7px 10px", color: C.text, fontSize: 13, fontFamily: "inherit", outline: "none", width: "100%", boxSizing: "border-box" as const };
const label = { fontSize: 11, color: C.textDim, textTransform: "uppercase" as const, letterSpacing: "0.04em", marginBottom: 4, display: "block" };

type Draft = { kind: GoalKind; title: string; why: string; slug: string; target: string; days: string; weeks: string; due: string };
const EMPTY: Draft = { kind: "movement", title: "", why: "", slug: "", target: "", days: "3", weeks: "2", due: "" };

export default function GoalsPanel({ patientId }: { patientId: string }) {
  const supabase = getSupabaseClient();
  const [goals, setGoals] = useState<GoalRow[] | null>(null);
  const [runs, setRuns] = useState<GoalRun[]>([]);
  const [exercises, setExercises] = useState<{ slug: string; name: string }[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [showOld, setShowOld] = useState(false);

  const load = useCallback(async () => {
    const [g, r] = await Promise.all([
      supabase.from("patient_goals").select(GOAL_SELECT).eq("patient_id", patientId).order("created_at"),
      goalRuns(supabase, patientId),
    ]);
    setGoals(((g.data ?? []) as any[]).map(toGoal));
    setRuns(r);
  }, [supabase, patientId]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    supabase.from("exercise_templates").select("slug, display_name").order("display_name").then(({ data }) => {
      const seen = new Map<string, string>();
      for (const t of (data ?? []) as { slug: string; display_name: string }[]) if (goalSlugOk(t.slug) && !seen.has(t.slug)) seen.set(t.slug, templateLine(t));
      setExercises(Array.from(seen, ([slug, name]) => ({ slug, name })));
    });
  }, [supabase]);

  const save = async () => {
    if (!draft) return;
    const knee = isKnee(draft.slug);
    const target = draft.target.trim() === "" ? NaN : Number(draft.target);
    const checked = checkGoal({
      kind: draft.kind, title: draft.title, why: draft.why, exercise_slug: draft.slug || null,
      target_deg: knee ? (target >= 0 && target <= 90 ? kneeTargetFromStraight(target) : NaN) : target,
      days_per_week: Number(draft.days), weeks: Number(draft.weeks), due_date: draft.due || null,
    });
    if ("error" in checked) { setError(checked.error); return; }
    setBusy(true); setError(null);
    const row = checked.row as Record<string, unknown>;
    const now = new Date().toISOString();
    const baseline = draft.kind === "movement" ? baselineAt(runs, String(row.exercise_slug), now) : null;
    const { data: me } = await supabase.auth.getUser();
    const { error: e } = await supabase.from("patient_goals").insert({ ...row, patient_id: patientId, baseline_deg: baseline, created_by: me.user?.id ?? null });
    setBusy(false);
    if (e) { setError(e.message); return; }
    setDraft(null);
    notifyPatient(patientId);
    load();
  };

  const update = async (g: GoalRow, patch: Record<string, unknown>) => {
    setGoals((gs) => gs?.map((x) => (x.id === g.id ? { ...x, ...patch } as GoalRow : x)) ?? gs);
    const { error: e } = await supabase.from("patient_goals").update(patch).eq("id", g.id);
    if (e) setError(e.message);
    if (patch.status === "achieved") notifyPatient(patientId);
    load();
  };
  const remove = async (g: GoalRow) => {
    if (!window.confirm(`Delete the goal "${g.title}"? Archive keeps it in the record; delete removes it.`)) return;
    await supabase.from("patient_goals").delete().eq("id", g.id);
    load();
  };

  const active = (goals ?? []).filter((g) => g.status === "active");
  const achieved = (goals ?? []).filter((g) => g.status === "achieved").sort((a, b) => Date.parse(b.achieved_at ?? "") - Date.parse(a.achieved_at ?? ""));
  const archived = (goals ?? []).filter((g) => g.status === "archived");
  const nameOf = (slug: string | null | undefined) => exercises.find((x) => x.slug === slug)?.name ?? slug ?? "";

  const degLine = (g: GoalRow) => {
    if (g.kind !== "movement" || g.target_deg == null) return null;
    const knee = isKnee(g.exercise_slug);
    const fmt = (v: number) => (knee ? `${Math.round(straightFromKneeTarget(v))}° from straight` : `${Math.round(v)}°`);
    const after = runs.filter((r) => Date.parse(r.at) >= Date.parse(g.created_at))
      .flatMap((r) => r.exercises.filter((e) => e.slug === g.exercise_slug && e.reps > 0 && e.avg !== null).map((e) => e.avg as number));
    const best = after.length ? Math.max(...after) : null;
    return `${nameOf(g.exercise_slug)} · target ${fmt(g.target_deg)}${g.baseline_deg != null ? ` · started ${fmt(g.baseline_deg)}` : ""}${best !== null ? ` · best since ${fmt(best)}` : ""}`;
  };

  const GoalCard = ({ g }: { g: GoalRow }) => {
    const p = progressOf(g, runs);
    const done = g.status === "achieved";
    return (
      <div style={{ background: C.surface, border: `1px solid ${done ? "rgba(217,119,6,0.4)" : C.border}`, borderRadius: 8, padding: "12px 14px", opacity: g.status === "archived" ? 0.6 : 1 }}>
        <div style={{ display: "flex", gap: 8, alignItems: "baseline", flexWrap: "wrap" as const }}>
          {done && <span aria-hidden>🏆</span>}
          <span style={{ fontSize: 14, fontWeight: 700, color: C.text, flex: 1, minWidth: 160 }}>{g.title}</span>
          <span style={{ fontSize: 11, color: C.textMuted }}>{KIND_WORDS[g.kind]}</span>
        </div>
        {g.why && <div style={{ fontSize: 12, color: C.textMuted, marginTop: 3 }}>{g.why}</div>}
        {degLine(g) && <div style={{ fontSize: 12, color: C.textMuted, marginTop: 3 }}>{degLine(g)}</div>}
        {g.kind === "consistency" && <div style={{ fontSize: 12, color: C.textMuted, marginTop: 3 }}>{g.days_per_week} days a week, {g.weeks} week{g.weeks === 1 ? "" : "s"} in a row</div>}
        {!done && g.status === "active" && (
          <>
            <div style={{ height: 8, borderRadius: 4, background: C.bg, border: `1px solid ${C.border}`, overflow: "hidden", margin: "10px 0 6px" }}>
              <div style={{ width: `${p.pct}%`, height: "100%", background: C.blue }} />
            </div>
            <div style={{ fontSize: 12, color: C.text }}>{p.words}{g.due_date ? <span style={{ color: C.textDim }}> · by {day(g.due_date)}</span> : null}</div>
          </>
        )}
        {done && <div style={{ fontSize: 12, color: C.orange, marginTop: 6, fontWeight: 600 }}>Achieved {g.achieved_at ? day(g.achieved_at) : ""} · {g.achieved_by === "auto" ? "reached in a session" : "marked by the physio"}</div>}
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" as const, marginTop: 10, alignItems: "center" }}>
          {g.status === "active" && g.kind === "personal" && (
            <select value={g.stage ?? "not_started"} onChange={(e) => update(g, { stage: e.target.value as GoalStage })} style={{ ...input, width: "auto", padding: "4px 8px", fontSize: 12 }}>
              {(["not_started", "on_the_way", "nearly"] as GoalStage[]).map((s) => <option key={s} value={s}>{STAGE_WORDS[s]}</option>)}
            </select>
          )}
          {g.status === "active" && <Btn small variant="success" onClick={() => update(g, { status: "achieved", achieved_by: "physio" })}>🏆 Mark achieved</Btn>}
          {g.status === "active" && <Btn small onClick={() => update(g, { status: "archived" })}>Archive</Btn>}
          {g.status !== "active" && <Btn small onClick={() => update(g, { status: "active" })}>Reopen</Btn>}
          <button onClick={() => remove(g)} style={{ border: "none", background: "none", color: C.textDim, fontSize: 12, cursor: "pointer", fontFamily: "inherit" }}>Delete</button>
        </div>
      </div>
    );
  };

  const knee = draft ? isKnee(draft.slug) : false;
  return (
    <div style={{ marginBottom: 20 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
        <div style={{ fontSize: 13, fontWeight: 700, color: C.text }}>Goals {achieved.length > 0 && <span style={{ fontWeight: 500, color: C.orange }}>· 🏆 {achieved.length}</span>}</div>
        {!draft && <Btn small variant="primary" onClick={() => { setDraft({ ...EMPTY }); setError(null); }}>+ Add goal</Btn>}
      </div>
      <div style={{ fontSize: 12, color: C.textMuted, marginBottom: 10 }}>The patient sees these in their portal, with their progress (no degrees), and gets a trophy when each is achieved.</div>

      {draft && (
        <div style={{ background: C.bg, border: `1px solid ${C.blue}55`, borderRadius: 8, padding: 14, marginBottom: 12, display: "grid", gap: 10 }}>
          <div style={{ display: "flex", gap: 6 }}>
            {(Object.keys(KIND_WORDS) as GoalKind[]).map((k) => (
              <button key={k} onClick={() => setDraft({ ...draft, kind: k })} style={{ padding: "5px 12px", borderRadius: 16, fontSize: 12, fontWeight: 600, cursor: "pointer", fontFamily: "inherit", border: `1px solid ${draft.kind === k ? C.blue : C.border}`, background: draft.kind === k ? C.blueDim : C.surface, color: draft.kind === k ? C.blue : C.textMuted }}>{KIND_WORDS[k]}</button>
            ))}
          </div>
          <label><span style={label}>The goal, in the patient's words</span>
            <input style={input} value={draft.title} maxLength={140} onChange={(e) => setDraft({ ...draft, title: e.target.value })}
              placeholder={draft.kind === "movement" ? "Reach the top kitchen shelf" : draft.kind === "consistency" ? "Exercise 3 days a week for 2 weeks" : "Walk to the corner shop"} />
          </label>
          <label><span style={label}>Why it matters (optional, shown to the patient)</span>
            <input style={input} value={draft.why} maxLength={300} onChange={(e) => setDraft({ ...draft, why: e.target.value })} placeholder="So you can put the dishes away yourself" />
          </label>
          {draft.kind === "movement" && (
            <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr", gap: 10 }}>
              <label><span style={label}>Exercise</span>
                <select style={input} value={draft.slug} onChange={(e) => setDraft({ ...draft, slug: e.target.value, target: "" })}>
                  <option value="">Choose…</option>
                  {exercises.map((x) => <option key={x.slug} value={x.slug}>{x.name}</option>)}
                </select>
              </label>
              <label><span style={label}>{knee ? "Within ° of straight" : "Target °"}</span>
                <input style={input} type="number" min={knee ? 0 : 10} max={knee ? 90 : 180} value={draft.target} onChange={(e) => setDraft({ ...draft, target: e.target.value })} placeholder={knee ? "10" : "150"} />
              </label>
              <div style={{ gridColumn: "1 / -1", fontSize: 12, color: C.textDim }}>
                Reached when a session's average counted rep gets there. {draft.slug && (() => {
                  const b = baselineAt(runs, draft.slug, new Date().toISOString());
                  return b !== null ? `Their last session averaged ${knee ? `${straightFromKneeTarget(b)}° from straight` : `${b}°`}: progress counts from there.` : "No sessions of it yet: progress counts from their first.";
                })()}
              </div>
            </div>
          )}
          {draft.kind === "consistency" && (
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              <label><span style={label}>Days a week</span><input style={input} type="number" min={1} max={7} value={draft.days} onChange={(e) => setDraft({ ...draft, days: e.target.value })} /></label>
              <label><span style={label}>Weeks in a row</span><input style={input} type="number" min={1} max={26} value={draft.weeks} onChange={(e) => setDraft({ ...draft, weeks: e.target.value })} /></label>
            </div>
          )}
          {draft.kind === "personal" && <div style={{ fontSize: 12, color: C.textDim }}>You set its stage (just starting, on the way, nearly there) and mark it achieved.</div>}
          <label style={{ maxWidth: 200 }}><span style={label}>By (optional)</span><input style={input} type="date" value={draft.due} onChange={(e) => setDraft({ ...draft, due: e.target.value })} /></label>
          {error && <div style={{ fontSize: 12, color: C.red }}>{error}</div>}
          <div style={{ display: "flex", gap: 8 }}>
            <Btn variant="primary" small disabled={busy} onClick={save}>{busy ? "Saving…" : "Save goal"}</Btn>
            <Btn small onClick={() => setDraft(null)}>Cancel</Btn>
          </div>
        </div>
      )}

      {goals === null ? <div style={{ fontSize: 13, color: C.textDim }}>Loading…</div> : (
        <div style={{ display: "grid", gap: 8 }}>
          {active.length === 0 && achieved.length === 0 && !draft && <div style={{ fontSize: 13, color: C.textDim }}>No goals yet.</div>}
          {active.map((g) => <GoalCard key={g.id} g={g} />)}
          {achieved.map((g) => <GoalCard key={g.id} g={g} />)}
          {archived.length > 0 && (
            <button onClick={() => setShowOld((v) => !v)} style={{ border: "none", background: "none", color: C.blue, fontWeight: 600, cursor: "pointer", fontSize: 12, padding: 0, textAlign: "left" as const }}>
              {showOld ? "Hide" : "Show"} {archived.length} archived
            </button>
          )}
          {showOld && archived.map((g) => <GoalCard key={g.id} g={g} />)}
        </div>
      )}
      {!draft && error && <div style={{ fontSize: 12, color: C.red, marginTop: 8 }}>{error}</div>}
    </div>
  );
}
