"use client";

// components/admin/library/RecordNew.tsx
// "Record new" (docs/ARCHITECTURE.md D4, step 0b PR 3), from a template's Library page: choose the person (only those
// with active coached and recordings consent), the script, the target, posture and reps; this creates a one-exercise
// capture session (sessions.capture_*, migration 20261204000000_capture_mode.sql; no patient, so it never counts as
// therapy) and opens it. The session runs with Leena as usual, with the script on screen (CaptureOverlay).

import { useMemo, useState } from "react";
import { getSupabaseClient } from "@/lib/supabase/client";
import { C, Btn, Field, Input, Select } from "@/components/admin/ui";
import { canRecord, consentState } from "@/lib/library/library";
import { attemptTag, scriptAttempts, scriptsFor, suggestedTarget, type ScriptChoice } from "@/lib/library/captureScripts";
import { templateLine } from "@/lib/library/clinicalNames";
import { choosesPosture } from "@/lib/patient/mobility";
import type { LibraryData } from "@/components/admin/library/LibraryTab";
import type { TemplateRow } from "@/components/admin/library/TemplatesView";

// v0.41.0 (the owner): a capture is seated or standing, never "either", so every recording is filed under one posture.
const POSTURES = [["seated", "Seated"], ["standing", "Standing"]] as const;

export function RecordNew({ data, template, onClose, onPeople, showToast }: {
  data: LibraryData; template: TemplateRow; onClose: () => void; onPeople: () => void;
  showToast: (msg: string, ok?: boolean) => void;
}) {
  const nameOf = (id: string) => {
    const s = data.subjects.find((x) => x.id === id);
    if (!s) return "";
    if (s.kind === "patient") return data.patients.find((p) => p.id === s.patient_id)?.full_name ?? "";
    return data.identities.find((i) => i.subject_id === id)?.full_name ?? "";
  };
  const people = useMemo(() => data.subjects.map((s) => ({ s, ready: canRecord(data.consents, s.id) }))
    .sort((a, b) => Number(b.ready.ok) - Number(a.ready.ok) || a.s.code.localeCompare(b.s.code)), [data.subjects, data.consents]);
  const scripts = scriptsFor(template.slug);
  const [subjectId, setSubjectId] = useState(people.find((p) => p.ready.ok)?.s.id ?? "");
  const [script, setScript] = useState<ScriptChoice>(scripts.find((s) => s.id === "abduction")?.id ?? "clean");
  const [target, setTarget] = useState<string>(String(suggestedTarget(script, template.rom_acceptable_min) ?? ""));
  const [posture, setPosture] = useState<string>(template.patient_position === "seated" || template.patient_position === "standing" ? template.patient_position : "seated");
  const [reps, setReps] = useState<string>(String(template.default_reps ?? 6));
  const [saving, setSaving] = useState(false);
  const [link, setLink] = useState<string | null>(null);

  const chosen = people.find((p) => p.s.id === subjectId);
  const attempts = scriptAttempts(script, template.slug, Number(reps) || 1);
  const isArm = choosesPosture(template.slug); // v0.58.0: side bends too
  const pickScript = (id: ScriptChoice) => {
    setScript(id);
    setTarget(String(suggestedTarget(id, template.rom_acceptable_min) ?? ""));
  };

  const start = async () => {
    if (!chosen?.ready.ok) { showToast("Choose someone who has given both consents.", false); return; }
    const t = Number(target);
    if (target !== "" && (!Number.isFinite(t) || t < 1 || t > 180)) { showToast("The target is in degrees, 1 to 180.", false); return; }
    const n = script === "free" ? Math.max(1, Math.min(30, Number(reps) || 1)) : attempts.length;
    // Open the tab now (a tab opened after the save would be blocked as a pop-up), then point it at the session.
    const tab = window.open("about:blank", "_blank");
    setSaving(true);
    try {
      const supabase = getSupabaseClient();
      const { data: session, error } = await supabase.from("sessions").insert({
        title: `Recording: ${template.display_name}`, objective: scripts.find((s) => s.id === script)?.name ?? null,
        patient_id: null, physio_id: null, estimated_duration_mins: 5, status: "pending",
        capture_subject_id: subjectId, capture_script: script === "free" ? null : script, capture_posture: isArm ? posture : null,
      }).select("id").single();
      if (error || !session) throw error ?? new Error("Not saved");
      const { data: block, error: bErr } = await supabase.from("session_blocks")
        .insert({ session_id: session.id, protocol_id: null, sequence_order: 0, rest_before_ms: 0 }).select("id").single();
      if (bErr || !block) throw bErr ?? new Error("Not saved");
      const { error: eErr } = await supabase.from("session_block_exercises").insert({
        session_block_id: block.id, exercise_template_id: template.id, sequence_order: 0, reps_override: n,
        rom_target_degrees: target === "" ? null : Math.round(t),
      });
      if (eErr) throw eErr;
      const url = `${window.location.origin}/session?prescription=${session.id}`;
      setLink(url);
      if (tab) tab.location.href = url;
      showToast(`Recording session ready for ${chosen.s.code}.`);
    } catch (e) {
      tab?.close();
      showToast(e instanceof Error ? e.message : "Couldn't set up the recording.", false);
    } finally { setSaving(false); }
  };

  return (
    <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 10, padding: 18, margin: "0 0 18px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
        <span style={{ fontWeight: 700, fontSize: 15 }}>● Record new: {templateLine(template)}</span>
        <button onClick={onClose} aria-label="Close" style={{ background: "none", border: "none", color: C.textMuted, fontSize: 18, cursor: "pointer" }}>✕</button>
      </div>

      {link ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 10, fontSize: 13 }}>
          <span>The recording session opened in a new tab. To record on another computer, open this link there:</span>
          <code style={{ background: C.bg, border: `1px solid ${C.border}`, borderRadius: 6, padding: "8px 10px", wordBreak: "break-all" }}>{link}</code>
          <div style={{ display: "flex", gap: 8 }}>
            <Btn small onClick={() => { void navigator.clipboard?.writeText(link); showToast("Link copied."); }}>Copy link</Btn>
            <Btn small onClick={() => window.open(link, "_blank")}>Open again</Btn>
            <Btn small onClick={onClose}>Done</Btn>
          </div>
          <span style={{ color: C.textMuted }}>At the end, check each attempt on the session screen and save; the recording then shows here as Labelled.</span>
        </div>
      ) : (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 12 }}>
            <Field label="Person" hint={chosen && !chosen.ready.ok ? `${chosen.s.code} ${chosen.ready.why}.` : chosen ? (consentState(data.consents, chosen.s.id, "video").state === "active" ? "🎥 Video too (they consented; the attempts only, per the Coach Lab settings)." : "Body points only: no video consent.") : "Only people with both consents can be recorded."}>
              <Select value={subjectId} onChange={setSubjectId}>
                {!people.length && <option value="">No one in the library yet</option>}
                {people.map(({ s, ready }) => (
                  <option key={s.id} value={s.id} disabled={!ready.ok}>{s.code}{nameOf(s.id) ? ` · ${nameOf(s.id)}` : ""}{ready.ok ? "" : ` (${ready.why})`}</option>
                ))}
              </Select>
            </Field>
            <Field label="Target (degrees)" hint={script === "abduction_limited" ? "The limited script simulates a stiff shoulder: about 65°." : "The template's own unless you change it."}>
              <Input type="number" value={target} onChange={setTarget} min={1} max={180} />
            </Field>
            {isArm && (
              <Field label="Posture" hint="Leena checks it before the first attempt. The whole body, head to feet, must be in the picture either way.">
                <Select value={posture} onChange={setPosture}>{POSTURES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>
              </Field>
            )}
            {(script === "clean" || script === "free") && (
              <Field label={script === "free" ? "Reps" : "Attempts"}><Input type="number" value={reps} onChange={setReps} min={1} max={30} /></Field>
            )}
          </div>

          <div style={{ marginTop: 14 }}>
            <Field label="Script">
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                {scripts.map((s) => (
                  <label key={s.id} style={{ display: "flex", gap: 8, alignItems: "flex-start", fontSize: 13, cursor: "pointer" }}>
                    <input type="radio" name="script" checked={script === s.id} onChange={() => pickScript(s.id)} style={{ marginTop: 3 }} />
                    <span><b>{s.name}</b> <span style={{ color: C.textMuted }}>· {s.about}</span></span>
                  </label>
                ))}
              </div>
            </Field>
          </div>

          {attempts.length > 0 && (
            <ol style={{ margin: "10px 0 0", paddingLeft: 22, fontSize: 12, color: C.textMuted, columns: "2 240px" }}>
              {attempts.map((a, i) => <li key={i}>{attemptTag(a)}{a.note ? ` (${a.note})` : ""}</li>)}
            </ol>
          )}

          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginTop: 16 }}>
            <Btn variant="primary" onClick={start} disabled={saving || !chosen?.ready.ok}>{saving ? "Setting up…" : "Start recording session"}</Btn>
            <Btn onClick={onClose}>Cancel</Btn>
            <button onClick={onPeople} style={{ background: "none", border: "none", color: C.blue, fontSize: 13, cursor: "pointer", padding: 0 }}>Add a volunteer or record consent in People →</button>
          </div>
        </>
      )}
    </div>
  );
}
