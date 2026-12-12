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
// Under them the physio says whether they agree with how Leena coached it (v0.87.0, C5: lib/coach/agreement.ts), saved
// on the run with their own client and counted by the coaching scoreboard.
// ============================================================

import { useState } from "react";
import { Badge, Btn, C } from "@/components/admin/ui";
import { getSupabaseClient } from "@/lib/supabase/client";
import { AGREE_WORDS, MAX_AGREE_NOTE, readAgreement, withMark, type AgreeChoice, type AgreeMark, type Agreement } from "@/lib/coach/agreement";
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

const AGREE_COLOR: Record<AgreeChoice, string> = { agree: C.green, partly: C.orange, disagree: C.red };

function Agree({ mark, onSave }: { mark: AgreeMark | null; onSave: (choice: AgreeChoice | null, note: string) => Promise<string | null> }) {
  const [note, setNote] = useState(mark?.note ?? "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const save = async (choice: AgreeChoice | null) => {
    setBusy(true); setErr(null);
    setErr(await onSave(choice, choice ? note : ""));
    if (!choice) setNote("");
    setBusy(false);
  };
  return (
    <div style={{ marginTop: 8, display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", fontSize: 13 }}>
      <span style={{ color: C.textMuted }}>Do you agree with how Leena coached this?</span>
      {(Object.keys(AGREE_WORDS) as AgreeChoice[]).map((c) => {
        const on = mark?.choice === c;
        return (
          <button key={c} disabled={busy} onClick={() => save(on ? null : c)}
            style={{ padding: "4px 10px", borderRadius: 999, border: `1px solid ${on ? AGREE_COLOR[c] : C.border}`, background: on ? AGREE_COLOR[c] : C.surface,
              color: on ? "#fff" : C.text, fontSize: 12, fontWeight: on ? 700 : 500, cursor: busy ? "wait" : "pointer", fontFamily: "inherit" }}>
            {AGREE_WORDS[c]}
          </button>
        );
      })}
      <input value={note} maxLength={MAX_AGREE_NOTE} placeholder="Why (optional)" onChange={(e) => setNote(e.target.value)}
        onBlur={() => { if (mark && note.trim() !== mark.note) save(mark.choice); }}
        style={{ flex: "1 1 200px", minWidth: 160, padding: "5px 8px", border: `1px solid ${C.border}`, borderRadius: 6, fontSize: 12, fontFamily: "inherit", color: C.text, background: C.surface }} />
      {mark?.at && <span style={{ fontSize: 11, color: C.textDim }}>saved {new Date(mark.at).toLocaleDateString()}</span>}
      {err && <span style={{ fontSize: 12, color: C.red }}>{err}</span>}
    </div>
  );
}

export default function CoachPlans({ raw, cycleRaw, agreementRaw, resultId }: { raw: unknown; cycleRaw?: unknown; agreementRaw?: unknown; resultId?: string }) {
  const plans = cleanSavedPlans(raw);
  const [cycle, setCycle] = useState<PlanCycle | null>(() => readCycle(cycleRaw));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [agreement, setAgreement] = useState<Agreement>(() => readAgreement(agreementRaw));
  if (!plans) return null;

  const saveMark = async (index: number, choice: AgreeChoice | null, note: string): Promise<string | null> => {
    if (!resultId) return "Not saved: no run.";
    const supabase = getSupabaseClient();
    const { data: u } = await supabase.auth.getUser();
    const next = withMark(agreement, index, choice ? { choice, note, by: u.user?.id ?? null, at: new Date().toISOString() } : null);
    const { error } = await supabase.from("session_results").update({ coach_agreement: next }).eq("id", resultId);
    if (error) return error.message;
    setAgreement(next);
    return null;
  };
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
            {resultId && <Agree mark={agreement.exercises[String(p.index ?? i)] ?? null} onSave={(c, n) => saveMark(p.index ?? i, c, n)} />}
          </div>
        );
      })}
    </div>
  );
}
