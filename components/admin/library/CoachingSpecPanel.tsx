"use client";

// components/admin/library/CoachingSpecPanel.tsx
// A template's Coaching tab in the Library (docs/COACH_PLAN.md C1, v0.84.0): the exercise's coaching spec, one for all
// its sides (lib/coach/coachingSpec.ts specKeyOf), in the clinic's coaching_specs row (migration
// 20261225000000_coaching_specs.sql). Start from Leena's draft (lib/coach/starterSpecs.ts) or Draft with Claude
// (app/api/library/spec/draft), edit, Save draft, then Approve: only an approved spec reaches sessions, and any change
// after approval makes a new version that must be approved again (the database's trigger). Checked as it is typed
// (cleanSpec): degrees in a cue, cues too long, missing parts block approval.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getSupabaseClient } from "@/lib/supabase/client";
import { C, Btn, Field, Input, SectionHeader, Textarea, Badge, Select } from "@/components/admin/ui";
import {
  cleanSpec, emptySpec, measuredFault, PHASES, PHASE_LABEL, specKeyOf, SPEC_KEY_NAME,
  type CoachingSpec, type Phase, type SpecFault,
} from "@/lib/coach/coachingSpec";
import { starterFor } from "@/lib/coach/starterSpecs";
import { WATCH, watchFor } from "@/lib/brief/watchFor";
import type { TemplateRow } from "@/components/admin/library/TemplatesView";
import { PositioningSpecPanel } from "@/components/admin/library/PositioningSpecPanel";

type Row = {
  id: string; spec: unknown; status: "draft" | "approved"; version: number; drafted_by: string; draft_model: string | null;
  approved_at: string | null; updated_at: string;
};

const date = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });

export function CoachingSpecPanel({ template, templates, showToast }: {
  template: TemplateRow; templates: TemplateRow[]; showToast: (msg: string, ok?: boolean) => void;
}) {
  const supabase = useMemo(() => getSupabaseClient(), []);
  const key = specKeyOf(template.slug);
  // The toast function may be a new one on every render of the page (it was, v0.87.1): keep it out of load's
  // dependencies, or showing a toast reloads the saved row over a fresh draft ("Draft with Claude" flashed and reverted).
  const toastRef = useRef(showToast);
  toastRef.current = showToast;
  const [row, setRow] = useState<Row | null>(null);
  const [spec, setSpec] = useState<CoachingSpec | null>(null);
  const [draftedBy, setDraftedBy] = useState<{ by: string; model: string | null }>({ by: "physio", model: null });
  const [dirty, setDirty] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [adding, setAdding] = useState("");

  const sides = templates.filter((t) => specKeyOf(t.slug) === key);
  const slugs = sides.map((t) => t.slug);
  const fitting = WATCH.filter((w) => slugs.some((s) => watchFor(s).some((x) => x.id === w.id)));

  const load = useCallback(async () => {
    if (!key) { setLoaded(true); return; }
    const { data, error } = await supabase.from("coaching_specs").select("id, spec, status, version, drafted_by, draft_model, approved_at, updated_at").eq("exercise_key", key).maybeSingle();
    if (error) toastRef.current(`Couldn't load the coaching spec: ${error.message}`, false);
    const r = (data as Row | null) ?? null;
    setRow(r);
    setSpec(r ? cleanSpec(r.spec).spec : null);
    setDraftedBy({ by: r?.drafted_by ?? "physio", model: r?.draft_model ?? null });
    setDirty(false);
    setLoaded(true);
  }, [key, supabase]);
  useEffect(() => { load(); }, [load]);

  if (!key) return <p style={{ color: C.textMuted, fontSize: 13 }}>This template has no coaching spec yet (it isn&apos;t one of the exercises Leena measures).</p>;
  if (!loaded) return <p style={{ color: C.textMuted, fontSize: 13 }}>Loading…</p>;

  const check = spec ? cleanSpec(spec) : null;
  const edit = (s: CoachingSpec) => { setSpec(s); setDirty(true); };
  const setFault = (i: number, f: Partial<SpecFault>) => spec && edit({ ...spec, faults: spec.faults.map((x, j) => (j === i ? { ...x, ...f } : x)) });
  const moveFault = (i: number, d: -1 | 1) => {
    if (!spec) return;
    const f = [...spec.faults]; const j = i + d;
    if (j < 0 || j >= f.length) return;
    [f[i], f[j]] = [f[j], f[i]]; edit({ ...spec, faults: f });
  };
  const phaseText = (p: Phase) => spec?.phases.find((x) => x.phase === p)?.focus ?? "";
  const setPhase = (p: Phase, focus: string) => spec && edit({
    ...spec, phases: PHASES.map((k) => ({ phase: k, focus: k === p ? focus : phaseText(k) })).filter((x) => x.focus.trim()),
  });

  const replaceWith = (s: CoachingSpec, by: string, model: string | null = null) => {
    if (spec && dirty && !window.confirm("Replace what you've typed with the new draft?")) return;
    setSpec(s); setDraftedBy({ by, model }); setDirty(true);
  };

  const draftWithClaude = async () => {
    setBusy("draft");
    try {
      const res = await fetch("/api/library/spec/draft", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key }) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok || !j.spec) { showToast(j.error ?? "Claude couldn't draft it; try again.", false); return; }
      replaceWith(j.spec, "claude", j.model ?? null);
      showToast(`Claude drafted it in ${Math.round((j.ms ?? 0) / 1000)} s. Check it, then save and approve.`);
    } finally { setBusy(null); }
  };

  const save = async (approve: boolean) => {
    if (!spec || !check) return;
    if (approve && !check.ok) { showToast("Fix the problems listed before approving.", false); return; }
    setBusy(approve ? "approve" : "save");
    const { data: me } = await supabase.auth.getUser();
    const fields = { spec: check.spec, status: approve ? "approved" : "draft", drafted_by: draftedBy.by, draft_model: draftedBy.model, updated_by: me.user?.id ?? null };
    const { error } = row
      ? await supabase.from("coaching_specs").update(fields).eq("id", row.id)
      : await supabase.from("coaching_specs").insert({ exercise_key: key, ...fields });
    setBusy(null);
    if (error) { showToast(`Couldn't save: ${error.message}`, false); return; }
    showToast(approve ? "Approved. Sessions from now on are coached to it." : "Saved as a draft. Sessions don't use it until it's approved.");
    load();
  };

  const status = !row ? { label: "No spec yet", color: C.textMuted }
    : row.status === "approved" && !dirty ? { label: `Approved · version ${row.version}${row.approved_at ? ` · ${date(row.approved_at)}` : ""}`, color: C.green }
    : { label: `Draft${row ? ` · version ${row.version}` : ""}${dirty ? " · unsaved changes" : ""} · not used in sessions until approved`, color: C.orange };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 10, padding: "14px 18px", display: "flex", flexDirection: "column", gap: 8 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <strong style={{ fontSize: 15 }}>{SPEC_KEY_NAME[key]}</strong>
          <Badge label={status.label} color={status.color} />
        </div>
        <span style={{ fontSize: 12, color: C.textMuted }}>
          One spec for {sides.map((t) => t.display_name.trim()).join(", ")}. It tells Leena&apos;s AI what this exercise is for, what a
          good repetition looks like, which faults to correct first and how. It never changes what counts or goes past the
          physio&apos;s target, stretch or precautions.
          {draftedBy.by === "claude" && <> Drafted by Claude{draftedBy.model ? ` (${draftedBy.model})` : ""}.</>}
          {draftedBy.by === "starter" && <> Started from Leena&apos;s draft.</>}
        </span>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {starterFor(key) && <Btn small onClick={() => replaceWith(structuredClone(starterFor(key)!), "starter")}>Start from Leena&apos;s draft</Btn>}
          <Btn small onClick={draftWithClaude} disabled={!!busy}>{busy === "draft" ? "Claude is drafting… (up to a minute)" : "✨ Draft with Claude"}</Btn>
          {!spec && <Btn small onClick={() => replaceWith(emptySpec(), "physio")}>Write from scratch</Btn>}
          {dirty && row && <Btn small onClick={load}>Undo changes</Btn>}
        </div>
      </div>

      {spec && check && (<>
        <section>
          <SectionHeader title="Objectives" />
          <div style={{ display: "grid", gap: 12 }}>
            <Field label="Clinical objective"><Textarea rows={2} value={spec.objectives.clinical} onChange={(v) => edit({ ...spec, objectives: { ...spec.objectives, clinical: v } })} /></Field>
            <Field label="In the patient's words" hint="Leena may use this to motivate."><Textarea rows={2} value={spec.objectives.patient} onChange={(v) => edit({ ...spec, objectives: { ...spec.objectives, patient: v } })} /></Field>
            <Field label="Why it matters" hint="One sentence Leena can say to the patient."><Input value={spec.why} onChange={(v) => edit({ ...spec, why: v })} /></Field>
          </div>
        </section>

        <section>
          <SectionHeader title="A good repetition" />
          <div style={{ display: "grid", gap: 10 }}>
            {PHASES.map((p) => (
              <Field key={p} label={PHASE_LABEL[p]}><Input value={phaseText(p)} onChange={(v) => setPhase(p, v)} placeholder="What matters here (leave empty if nothing)" /></Field>
            ))}
          </div>
        </section>

        <section>
          <SectionHeader title={`Faults, most important first (${spec.faults.length})`} />
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {spec.faults.map((f, i) => (
              <div key={f.id + i} style={{ border: `1px solid ${C.border}`, borderRadius: 8, padding: 12, display: "grid", gap: 8 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <strong style={{ fontSize: 13, minWidth: 18 }}>{i + 1}.</strong>
                  <div style={{ flex: 1, minWidth: 180 }}><Input value={f.label} onChange={(v) => setFault(i, { label: v })} /></div>
                  <Badge label={measuredFault(f.id) ? "camera checks it" : "not measured: the AI watches"} color={measuredFault(f.id) ? C.green : C.textMuted} />
                  <Btn small onClick={() => moveFault(i, -1)} disabled={i === 0}>↑</Btn>
                  <Btn small onClick={() => moveFault(i, 1)} disabled={i === spec.faults.length - 1}>↓</Btn>
                  <Btn small variant="danger" onClick={() => edit({ ...spec, faults: spec.faults.filter((_, j) => j !== i) })}>Remove</Btn>
                </div>
                <Field label="Why it matters"><Textarea rows={2} value={f.why} onChange={(v) => setFault(i, { why: v })} /></Field>
                <Field label="Cues, in turn (one per line: first time, second, third)" hint="Short and plain, at most 16 words, never degrees.">
                  <Textarea rows={3} value={f.cues.join("\n")} onChange={(v) => setFault(i, { cues: v.split("\n") })} />
                </Field>
              </div>
            ))}
            <div style={{ display: "flex", gap: 8, alignItems: "center", maxWidth: 520 }}>
              <Select value={adding} onChange={setAdding}>
                <option value="">Add a fault…</option>
                {fitting.filter((w) => !spec.faults.some((f) => f.id === w.id)).map((w) => <option key={w.id} value={w.id}>{w.label}{w.detect.length ? " (camera checks it)" : ""}</option>)}
                <option value="custom">Another fault (the AI watches it in words)</option>
              </Select>
              <Btn small disabled={!adding} onClick={() => {
                const w = WATCH.find((x) => x.id === adding);
                const f: SpecFault = w ? { id: w.id, label: w.label, why: "", cues: [] } : { id: `custom_${Date.now().toString(36)}`, label: "New fault", why: "", cues: [] };
                edit({ ...spec, faults: [...spec.faults, f] }); setAdding("");
              }}>Add</Btn>
            </div>
          </div>
        </section>

        <section>
          <SectionHeader title="Adjusting it" />
          <div style={{ display: "grid", gap: 12 }}>
            <Field label="Easier (one per line)" hint="Always within the physio's target and precautions."><Textarea rows={3} value={spec.easier.join("\n")} onChange={(v) => edit({ ...spec, easier: v.split("\n") })} /></Field>
            <Field label="Harder (one per line)" hint="Never past the physio's target, stretch or ceiling."><Textarea rows={3} value={spec.harder.join("\n")} onChange={(v) => edit({ ...spec, harder: v.split("\n") })} /></Field>
            <Field label="Stop, ease off and flag it for the physio if (one per line)"><Textarea rows={3} value={spec.stopIf.join("\n")} onChange={(v) => edit({ ...spec, stopIf: v.split("\n") })} /></Field>
            <Field label="Notes for the physio (not given to Leena)"><Textarea rows={2} value={spec.notes ?? ""} onChange={(v) => edit({ ...spec, notes: v })} /></Field>
          </div>
        </section>

        {check.problems.length > 0 && (
          <div style={{ border: `1px solid ${C.orange}60`, borderRadius: 8, padding: "10px 14px", fontSize: 13 }}>
            <strong style={{ color: C.orange }}>Before it can be approved:</strong>
            <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>{check.problems.map((p, i) => <li key={i}>{p}</li>)}</ul>
          </div>
        )}

        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <Btn onClick={() => save(false)} disabled={!!busy || (!dirty && !!row)}>{busy === "save" ? "Saving…" : "Save draft"}</Btn>
          <Btn variant="success" onClick={() => save(true)} disabled={!!busy || !check.ok || (row?.status === "approved" && !dirty)}>
            {busy === "approve" ? "Approving…" : row?.status === "approved" && !dirty ? "✓ Approved" : "Approve for sessions"}
          </Btn>
        </div>
        <p style={{ fontSize: 12, color: C.textMuted, margin: 0 }}>Approving it means a physio has checked the words Leena will use. Empty lines
          are dropped when it is saved; a change after approval makes a new version that needs approving again.</p>
      </>)}

      <PositioningSpecPanel exerciseKey={key} showToast={showToast} />
    </div>
  );
}
