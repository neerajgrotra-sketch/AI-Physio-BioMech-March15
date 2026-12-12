"use client";
// ============================================================
// components/admin/CoachPlans.tsx — "Leena's plan: the full cycle" on a run's result (v0.85.0 C2, v0.86.0 C3/C4)
// ============================================================
// The owner: "see how Leena built the plan, how she assesses it as she delivers it, and how she evaluated it after the
// session completed or was ended". For the run: when the plans were built, by which model and from what (the session's
// facts); the review after the session (overall outcome, summary, next time; "Review now" when there is none, or
// again); then per exercise three columns:
//   Before: the plan (aim said, faults to correct first and their cues, the ease order, success, why) and what it was
//           built from (the physio's settings and the spec's version);
//   During: the live verdict, each focus fault seen / cued / fixed after a cue, the eases against the plan's order and
//           the timeline (lib/coach/planTrack.ts);
//   After:  the review's outcome, what worked, what to change and the next plan's first focus (lib/coach/planReview.ts).
// ============================================================

import { useState } from "react";
import { Badge, Btn, C } from "@/components/admin/ui";
import { EASE_WORDS, cleanSavedPlans, type SavedPlan } from "@/lib/coach/exercisePlan";
import { readCycle, type PlanCycle } from "@/lib/coach/planCycle";
import { VERDICT_WORDS, type ExerciseTrack, type Verdict } from "@/lib/coach/planTrack";
import { OUTCOME_WORDS, type ExerciseReview, type Outcome, type PlanReview } from "@/lib/coach/planReview";
import { clinicalName } from "@/lib/library/clinicalNames";

const small = { fontSize: 11, color: C.textMuted, textTransform: "uppercase" as const, letterSpacing: "0.06em" };
const VERDICT_COLOR: Record<Verdict, string> = { on_track: C.green, working: C.orange, off_track: C.red };
const OUTCOME_COLOR: Record<Outcome, string> = { met: C.green, partly: C.orange, not_met: C.red, not_reached: C.textDim };
const mmss = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, "0")}`;
const time = (iso: string) => { const d = new Date(iso); return isNaN(d.getTime()) ? "" : d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }); };

function Row({ k, children }: { k: string; children: React.ReactNode }) {
  return <div style={{ marginTop: 4, fontSize: 13, color: C.text, lineHeight: 1.45 }}><span style={{ color: C.textMuted }}>{k}: </span>{children}</div>;
}

function Lines({ title, lines }: { title: string; lines: string[] }) {
  const [open, setOpen] = useState(false);
  if (!lines.length) return null;
  return (
    <div style={{ marginTop: 6 }}>
      <button onClick={() => setOpen(!open)} style={{ background: "none", border: "none", padding: 0, color: C.blue, fontSize: 12, cursor: "pointer", fontFamily: "inherit" }}>
        {open ? "▾" : "▸"} {title}
      </button>
      {open && <ul style={{ margin: "4px 0 0", paddingLeft: 18, fontSize: 12, color: C.textMuted, lineHeight: 1.5 }}>{lines.map((l, i) => <li key={i}>{l}</li>)}</ul>}
    </div>
  );
}

function Column({ title, color, children }: { title: string; color: string; children: React.ReactNode }) {
  return (
    <div style={{ flex: "1 1 260px", minWidth: 0, background: C.surface, border: `1px solid ${C.border}`, borderTop: `3px solid ${color}`, borderRadius: 8, padding: "10px 12px" }}>
      <div style={{ ...small, color, fontWeight: 700, marginBottom: 4 }}>{title}</div>
      {children}
    </div>
  );
}

function Before({ plan, basis }: { plan: SavedPlan; basis: string[] }) {
  return (
    <Column title="1 · Before: the plan" color={C.blue}>
      <Row k="Aim (said to the patient)">"{plan.aim}"</Row>
      {plan.focus.length > 0 && <Row k="Correct first">{plan.focus.map((f, j) => <span key={j}>{j ? "; then " : ""}{f.label || f.faultId} ("{f.cue}")</span>)}</Row>}
      {plan.ease.length > 0 && <Row k="If they struggle">{plan.ease.map((e) => EASE_WORDS[e]).join(", then ")}</Row>}
      {plan.success && <Row k="Success today">{plan.success}</Row>}
      {plan.why && <Row k="Why">{plan.why}</Row>}
      <Lines title="Built from (the physio's settings, the spec)" lines={basis} />
    </Column>
  );
}

function During({ track }: { track: ExerciseTrack | null }) {
  if (!track) return <Column title="2 · During: delivering it" color={C.orange}><div style={{ fontSize: 13, color: C.textMuted, marginTop: 4 }}>Not started in this run.</div></Column>;
  return (
    <Column title="2 · During: delivering it" color={C.orange}>
      <div style={{ marginTop: 2 }}><Badge label={VERDICT_WORDS[track.verdict]} color={VERDICT_COLOR[track.verdict]} /> <span style={{ fontSize: 12, color: C.textMuted }}>{track.why}</span></div>
      <Row k="Reps">{track.counted} counted of {track.reps} tried{track.ended ? ` · ${track.ended === "done" ? "finished" : track.ended === "moved_on" ? "Leena moved on" : "session stopped"}` : ""}</Row>
      {track.focus.map((f, i) => (
        <Row key={i} k={f.label || f.faultId}>
          {f.measured ? `seen in ${f.seen} rep${f.seen === 1 ? "" : "s"}, ` : "not measured by the camera, "}cued {f.cued}{f.planCue ? ` (the plan's cue ${f.planCue})` : ""}{f.measured ? `, fixed after a cue ${f.fixed}` : ""}
        </Row>
      ))}
      {track.eases.length > 0 && <Row k="Eased">{track.eases.map((e, i) => <span key={i} style={{ color: e.asPlanned ? C.text : C.orange }}>{i ? "; " : ""}{e.detail}{e.asPlanned ? "" : " (out of the plan's order)"}</span>)}</Row>}
      <Lines title={`Timeline (${track.events.length})`} lines={track.events.map((e) => `${mmss(e.t)} ${e.text}`)} />
    </Column>
  );
}

function After({ review, pending }: { review: ExerciseReview | null; pending: boolean }) {
  return (
    <Column title="3 · After: the review" color={C.green}>
      {!review ? <div style={{ fontSize: 13, color: C.textMuted, marginTop: 4 }}>{pending ? "Not reviewed yet." : "Not in the review."}</div> : (
        <>
          <div style={{ marginTop: 2 }}><Badge label={OUTCOME_WORDS[review.outcome]} color={OUTCOME_COLOR[review.outcome]} /></div>
          {review.worked && <Row k="What worked">{review.worked}</Row>}
          {review.change && <Row k="Change next time">{review.change}</Row>}
          {review.nextFocus && <Row k="Next plan starts with">{review.nextFocus}</Row>}
        </>
      )}
    </Column>
  );
}

export default function CoachPlans({ raw, cycleRaw, resultId }: { raw: unknown; cycleRaw?: unknown; resultId?: string }) {
  const plans = cleanSavedPlans(raw);
  const [cycle, setCycle] = useState<PlanCycle | null>(() => readCycle(cycleRaw));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  if (!plans) return null;
  const review: PlanReview | null = cycle?.review ?? null;
  const built = cycle?.built ?? null;

  const runReview = async () => {
    if (!resultId) return;
    setBusy(true); setErr(null);
    try {
      const r = await fetch("/api/coach/plan/review", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ resultId, force: true }) });
      const j = await r.json().catch(() => ({}));
      if (j.review) setCycle((c) => ({ built: c?.built ?? null, track: c?.track ?? [], review: j.review }));
      else setErr(j.error ?? `HTTP ${r.status}`);
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    setBusy(false);
  };

  return (
    <div style={{ background: C.bg, border: `1px solid ${C.border}`, borderRadius: 12, padding: "16px 20px", marginTop: 14 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <div style={{ ...small, flex: 1 }}>Leena's plan: the full cycle · {plans.length} exercise{plans.length === 1 ? "" : "s"}</div>
        {resultId && <Btn small onClick={runReview} disabled={busy}>{busy ? "Reviewing…" : review ? "Review again" : "Review now"}</Btn>}
      </div>
      {err && <div style={{ fontSize: 12, color: C.red, marginTop: 4 }}>{err}</div>}

      <div style={{ fontSize: 13, color: C.textMuted, marginTop: 6 }}>
        {built ? <>Built before Begin{built.at ? ` at ${time(built.at)}` : ""}{built.model ? ` by ${built.model}` : ""}{built.ms ? ` in ${(built.ms / 1000).toFixed(1)} s` : ""}, from each exercise's approved coaching spec, the physio's settings and the patient's history.</>
          : "Built before Begin from each exercise's approved coaching spec, the physio's settings and the patient's history."}
      </div>
      <Lines title="What Leena knew about the patient (history, goal, last session's review)" lines={built?.basis?.session ?? []} />

      {review && (
        <div style={{ marginTop: 10, background: C.surface, border: `1px solid ${C.border}`, borderRadius: 8, padding: "10px 12px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <span style={{ ...small, fontWeight: 700 }}>Overall</span>
            <Badge label={OUTCOME_WORDS[review.outcome]} color={OUTCOME_COLOR[review.outcome]} />
            <span style={{ fontSize: 11, color: C.textDim }}>{review.by === "claude" ? `reviewed by ${review.model ?? "Claude"}` : "from the numbers (no AI review)"}{review.at ? ` · ${time(review.at)}` : ""}</span>
          </div>
          <div style={{ fontSize: 13, color: C.text, marginTop: 6, lineHeight: 1.5 }}>{review.summary}</div>
          {review.nextTime && <Row k="Next session">{review.nextTime}</Row>}
        </div>
      )}

      {plans.map((p, i) => {
        const track = cycle?.track.find((t) => (p.index != null && t.index === p.index) || t.slug === p.slug) ?? null;
        const basis = built?.basis?.exercises.find((e) => e.index === p.index)?.lines ?? [];
        const rev = review?.exercises.find((e) => e.slug === p.slug) ?? null;
        return (
          <div key={i} style={{ marginTop: 14 }}>
            <div style={{ fontSize: 14, fontWeight: 700, color: C.text }}>
              {clinicalName(p.slug) ?? p.name}
              {p.specVersion != null && <span style={{ fontWeight: 400, fontSize: 12, color: C.textDim }}> · coaching spec v{p.specVersion}</span>}
            </div>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 6 }}>
              <Before plan={p} basis={basis} />
              <During track={track} />
              <After review={rev} pending={!review} />
            </div>
          </div>
        );
      })}
    </div>
  );
}
