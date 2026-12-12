"use client";
// ============================================================
// components/admin/CoachScoreboard.tsx — the coaching scoreboard (v0.87.0, docs/COACH_PLAN.md C5)
// ============================================================
// Tools -> Coaching scoreboard. Per exercise, for the clinic, over the last `DAYS` days: cue to fix, clean reps,
// completion, how the patient said it felt and the physios' agreement, with Leena's plan and without one; by coaching
// spec version (did a change to the spec help?), per fault (which cues work) and by week. The numbers come from the runs
// (session_results: coach_plans, plan_cycle, coach_agreement, patient_feedback; exercise_results), read with the
// physio's own client (RLS: their clinic). The rules are lib/coach/scoreboard.ts.
// ============================================================

import { useEffect, useState } from "react";
import { getSupabaseClient } from "@/lib/supabase/client";
import { C } from "@/components/admin/ui";
import { Card, Page } from "@/components/admin/ClinicSettings";
import { SPEC_KEY_NAME } from "@/lib/coach/coachingSpec";
import { cleanSavedPlans } from "@/lib/coach/exercisePlan";
import { readCycle } from "@/lib/coach/planCycle";
import { readAgreement } from "@/lib/coach/agreement";
import { FIX_WITHIN } from "@/lib/coach/planTrack";
import { feelingWords, pct, scoreboard, share, type ExerciseBoard, type Ratio, type Score, type ScoreRun } from "@/lib/coach/scoreboard";

const DAYS = 120;
const th = { textAlign: "left" as const, fontSize: 11, color: C.textMuted, fontWeight: 600, padding: "6px 8px", borderBottom: `1px solid ${C.border}`, textTransform: "uppercase" as const, letterSpacing: "0.04em" };
const td = { fontSize: 13, color: C.text, padding: "6px 8px", borderBottom: `1px solid ${C.border}`, verticalAlign: "top" as const };
const small = { fontSize: 11, color: C.textMuted, textTransform: "uppercase" as const, letterSpacing: "0.06em", fontWeight: 700, margin: "16px 0 6px" };

const METRICS: { key: keyof Omit<Score, "runs" | "feeling">; label: string; help: string }[] = [
  { key: "cueFix", label: "Cue to fix", help: `A plan's focus fault gone within ${FIX_WITHIN} reps of Leena's cue` },
  { key: "clean", label: "Clean reps", help: "Reps counted of reps tried" },
  { key: "completion", label: "Completion", help: "Reps counted of reps prescribed" },
  { key: "physio", label: "Physio agrees", help: "Agree 1, partly ½, disagree 0, from the run's full cycle" },
];

function Cell({ r }: { r: Ratio }) {
  const s = share(r);
  const color = s === null ? C.textDim : s >= 0.75 ? C.green : s >= 0.5 ? C.orange : C.red;
  return <span style={{ color, fontWeight: s === null ? 400 : 600 }}>{pct(r)}</span>;
}

function Compare({ b }: { b: ExerciseBoard }) {
  return (
    <table style={{ width: "100%", borderCollapse: "collapse" }}>
      <thead><tr><th style={th}></th><th style={th}>With Leena's plan</th><th style={th}>Without a plan</th></tr></thead>
      <tbody>
        <tr><td style={td}>Runs</td><td style={td}>{b.withPlan.runs}</td><td style={td}>{b.noPlan.runs}</td></tr>
        {METRICS.map((m) => (
          <tr key={m.key}>
            <td style={td} title={m.help}>{m.label}<div style={{ fontSize: 11, color: C.textDim }}>{m.help}</div></td>
            <td style={td}><Cell r={b.withPlan[m.key]} /></td>
            <td style={td}>{m.key === "cueFix" || m.key === "physio" ? <span style={{ color: C.textDim }}>no plan to judge</span> : <Cell r={b.noPlan[m.key]} />}</td>
          </tr>
        ))}
        <tr><td style={td}>How it felt<div style={{ fontSize: 11, color: C.textDim }}>The patient's answer at the end</div></td><td style={td}>{feelingWords(b.withPlan.feeling)}</td><td style={td}>{feelingWords(b.noPlan.feeling)}</td></tr>
      </tbody>
    </table>
  );
}

function Board({ b }: { b: ExerciseBoard }) {
  const weeks = b.weeks.filter((w) => w.withPlan.runs + w.noPlan.runs > 0);
  return (
    <Card>
      <div style={{ fontSize: 16, fontWeight: 700 }}>{SPEC_KEY_NAME[b.key] ?? b.key}</div>
      <div style={{ fontSize: 12, color: C.textMuted, marginBottom: 8 }}>Every side and posture of this exercise together.</div>
      <Compare b={b} />

      {b.faults.length > 0 && (
        <>
          <div style={small}>Which cues work (faults in Leena's plans)</div>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead><tr><th style={th}>Fault</th><th style={th}>Seen in reps</th><th style={th}>Cued</th><th style={th}>Cue to fix</th></tr></thead>
            <tbody>{b.faults.map((f) => (
              <tr key={f.faultId}><td style={td}>{f.label || f.faultId}</td><td style={td}>{f.seen}</td><td style={td}>{f.cued}</td><td style={td}><Cell r={f.cueFix} /></td></tr>
            ))}</tbody>
          </table>
        </>
      )}

      {b.versions.length > 0 && (
        <>
          <div style={small}>By coaching spec version (did a change help?)</div>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead><tr><th style={th}>Spec</th><th style={th}>Runs</th>{METRICS.map((m) => <th key={m.key} style={th}>{m.label}</th>)}</tr></thead>
            <tbody>{b.versions.map((v) => (
              <tr key={v.version}><td style={td}>v{v.version}</td><td style={td}>{v.score.runs}</td>{METRICS.map((m) => <td key={m.key} style={td}><Cell r={v.score[m.key]} /></td>)}</tr>
            ))}</tbody>
          </table>
        </>
      )}

      {weeks.length > 0 && (
        <>
          <div style={small}>Week by week (weeks starting Monday)</div>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead><tr><th style={th}>Week of</th><th style={th}>Runs (plan / none)</th>{METRICS.map((m) => <th key={m.key} style={th}>{m.label} (plan)</th>)}</tr></thead>
            <tbody>{weeks.map((w) => (
              <tr key={w.week}>
                <td style={td}>{new Date(`${w.week}T00:00:00Z`).toLocaleDateString([], { month: "short", day: "numeric", timeZone: "UTC" })}</td>
                <td style={td}>{w.withPlan.runs} / {w.noPlan.runs}</td>
                {METRICS.map((m) => <td key={m.key} style={td}><Cell r={w.withPlan[m.key]} /></td>)}
              </tr>
            ))}</tbody>
          </table>
        </>
      )}
    </Card>
  );
}

export default function CoachScoreboard() {
  const [boards, setBoards] = useState<ExerciseBoard[] | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    const db = getSupabaseClient();
    (async () => {
      const since = new Date(Date.now() - DAYS * 86400000).toISOString();
      const [r, t] = await Promise.all([
        db.from("session_results").select("id, started_at, created_at, patient_feedback, coach_plans, plan_cycle, coach_agreement, exercise_results(template_id, reps_prescribed, reps_attempted, reps_successful)")
          .gte("created_at", since).order("created_at", { ascending: false }).limit(1000),
        db.from("exercise_templates").select("id, slug"),
      ]);
      if (r.error) { setErr(r.error.message); return; }
      const slugOf = new Map((t.data ?? []).map((x: any) => [x.id as string, x.slug as string]));
      const runs: ScoreRun[] = (r.data ?? []).map((x: any) => ({
        id: x.id,
        at: x.started_at ?? x.created_at,
        feedback: x.patient_feedback === "great" || x.patient_feedback === "okay" || x.patient_feedback === "hard" ? x.patient_feedback : null,
        plans: cleanSavedPlans(x.coach_plans) ?? [],
        track: readCycle(x.plan_cycle)?.track ?? [],
        agreement: readAgreement(x.coach_agreement),
        exercises: (x.exercise_results ?? []).map((e: any) => ({ slug: slugOf.get(e.template_id) ?? "", prescribed: e.reps_prescribed ?? 0, attempted: e.reps_attempted ?? 0, successful: e.reps_successful ?? 0 }))
          .filter((e: any) => e.slug),
      }));
      setBoards(scoreboard(runs));
    })().catch((e) => setErr(e instanceof Error ? e.message : String(e)));
  }, []);

  return (
    <Page title="Coaching scoreboard" sub={`How well Leena coaches each exercise, from your clinic's sessions in the last ${DAYS} days. Use it to see whether her plans help, and whether a change to a coaching spec helped.`}>
      {err && <div style={{ color: C.red, fontSize: 13, marginBottom: 12 }}>Couldn't load the sessions: {err}</div>}
      {!err && boards === null && <div style={{ fontSize: 13, color: C.textDim }}>Loading…</div>}
      {boards && boards.length === 0 && <Card><div style={{ fontSize: 13, color: C.textMuted }}>No sessions in the last {DAYS} days yet.</div></Card>}
      {boards && boards.length > 0 && !boards.some((b) => b.withPlan.runs > 0) && (
        <Card style={{ background: C.blueDim }}>
          <div style={{ fontSize: 13, color: C.text }}>No session has run with Leena's plan yet: a plan is made only for exercises with an approved coaching spec (Movement Library → a template → Coaching). Until then only the "without a plan" column fills in.</div>
        </Card>
      )}
      {boards?.map((b) => <Board key={b.key} b={b} />)}
    </Page>
  );
}
