"use client";

// components/admin/library/PeopleView.tsx
// Library -> People: volunteers and patients in the library, by code, with their consent records and profiles.
// Volunteers' names live in subject_identities and are shown only here (the owner's decision 1a). Consent is taken on
// paper and recorded here (given_via "paper" by default); a consent can only be withdrawn, never changed. Withdrawing
// the recordings consent deletes the person's capture recordings (file first, then the row, as Storage RLS needs) and
// takes their therapy recordings out of the Library (the owner's decision 2).

import { useMemo, useState } from "react";
import { getSupabaseClient } from "@/lib/supabase/client";
import { C, Badge, Btn, Field, Input, Select, SectionHeader } from "@/components/admin/ui";
import { assignmentCode } from "@/lib/app/assignment";
import { cleanMobility, mobilitySummary } from "@/lib/patient/mobility";
import {
  AGE_BANDS, CONSENT_KINDS, CONSENT_LABEL, HANDS, SEXES, SIDES, SOURCE_LABEL, STAGE_LABEL,
  cleanProfile, consentState, currentText, profileLine, recordingLine, withdrawalPlan,
  type ConsentKind, type Profile, type Subject,
} from "@/lib/library/library";
import { RECORDINGS_BUCKET } from "@/lib/library/recordingContext";
import { VIDEO_BUCKET } from "@/lib/library/captureVideo";
import { templateLine } from "@/lib/library/clinicalNames";
import type { LibraryData } from "@/components/admin/library/LibraryTab";

type Toast = (msg: string, ok?: boolean) => void;

const STATE_COLOR = { active: C.green, withdrawn: C.red, none: C.textDim } as const;
const STATE_WORD = { active: "Given", withdrawn: "Withdrawn", none: "Not given" } as const;
const date = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });

/** The name the clinic knows a person by: a volunteer's identity, or the patient's name. Shown on People pages only. */
function nameOf(data: LibraryData, s: Subject): string | null {
  if (s.kind === "volunteer") return data.identities.find((i) => i.subject_id === s.id)?.full_name ?? null;
  return data.patients.find((p) => p.id === s.patient_id)?.full_name ?? null;
}

function profileOf(data: LibraryData, s: Subject): string {
  const line = profileLine(s.profile);
  if (s.kind !== "patient") return line;
  const p = data.patients.find((x) => x.id === s.patient_id);
  const mob = p ? mobilitySummary(cleanMobility(p.mobility)) : null;
  return [line === "No profile yet" ? null : line, mob].filter(Boolean).join(" · ") || "No profile yet";
}

function ConsentChips({ data, subjectId }: { data: LibraryData; subjectId: string }) {
  return (
    <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
      {CONSENT_KINDS.map((k) => {
        const st = consentState(data.consents, subjectId, k).state;
        return <Badge key={k} label={`${k}: ${STATE_WORD[st].toLowerCase()}`} color={STATE_COLOR[st]} />;
      })}
    </div>
  );
}

// ── The list ───────────────────────────────────────────────

export function PeopleView({ data, onOpen, onChanged, showToast }: {
  data: LibraryData; onOpen: (subjectId: string) => void; onChanged: () => Promise<void>; showToast: Toast;
}) {
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState<"none" | "volunteer" | "patient">("none");
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of data.recordings) if (r.subject_id) m.set(r.subject_id, (m.get(r.subject_id) ?? 0) + 1);
    return m;
  }, [data.recordings]);
  const q = query.trim().toLowerCase();
  const shown = data.subjects.filter((s) => !q || s.code.toLowerCase().includes(q) || (nameOf(data, s) ?? "").toLowerCase().includes(q));

  return (
    <div>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", marginBottom: 14 }}>
        <div style={{ flex: "1 1 220px", maxWidth: 360 }}><Input value={query} onChange={setQuery} placeholder="Search by code or name…" /></div>
        <Btn variant="primary" onClick={() => setAdding("volunteer")}>+ Add volunteer</Btn>
        <Btn onClick={() => setAdding("patient")}>+ Add a patient</Btn>
      </div>

      {adding === "volunteer" && <AddVolunteer data={data} onDone={async (id) => { setAdding("none"); await onChanged(); if (id) onOpen(id); }} showToast={showToast} />}
      {adding === "patient" && <AddPatient data={data} onDone={async (id) => { setAdding("none"); await onChanged(); if (id) onOpen(id); }} showToast={showToast} />}

      {shown.length === 0 ? <p style={{ color: C.textMuted, fontSize: 13 }}>{data.subjects.length ? "Nobody matches." : "Nobody in the library yet."}</p> : (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {shown.map((s) => (
            <button key={s.id} onClick={() => onOpen(s.id)}
              style={{ textAlign: "left", background: C.surface, border: `1px solid ${C.border}`, borderRadius: 10, padding: "12px 14px", cursor: "pointer", fontFamily: "inherit", color: C.text, display: "flex", gap: 14, alignItems: "center", flexWrap: "wrap" }}>
              <span style={{ fontFamily: "ui-monospace, monospace", fontWeight: 700, fontSize: 14, minWidth: 82 }}>{s.code}</span>
              <Badge label={s.kind} color={s.kind === "patient" ? C.blue : C.purple} />
              <span style={{ flex: "1 1 220px", minWidth: 0 }}>
                <span style={{ fontWeight: 600 }}>{nameOf(data, s) ?? <span style={{ color: C.textDim }}>no name on file</span>}</span>
                <span style={{ display: "block", fontSize: 12, color: C.textMuted }}>{profileOf(data, s)}</span>
              </span>
              <ConsentChips data={data} subjectId={s.id} />
              <span style={{ fontSize: 12, color: C.textMuted, whiteSpace: "nowrap" }}>{counts.get(s.id) ?? 0} in library</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// ── Adding people ──────────────────────────────────────────

function ProfileFields({ value, onChange }: { value: Record<string, string>; onChange: (v: Record<string, string>) => void }) {
  const set = (k: string) => (v: string) => onChange({ ...value, [k]: v });
  const opt = (list: readonly string[], blank: string) => [<option key="" value="">{blank}</option>, ...list.map((o) => <option key={o} value={o}>{o}</option>)];
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 12 }}>
      <Field label="Age band"><Select value={value.age_band ?? ""} onChange={set("age_band")}>{opt(AGE_BANDS, "Not given")}</Select></Field>
      <Field label="Sex (optional)"><Select value={value.sex ?? ""} onChange={set("sex")}>{opt(SEXES, "Not given")}</Select></Field>
      <Field label="Affected side"><Select value={value.affected_side ?? ""} onChange={set("affected_side")}>{opt(SIDES, "Not given")}</Select></Field>
      <Field label="Dominant hand"><Select value={value.dominant_hand ?? ""} onChange={set("dominant_hand")}>{opt(HANDS, "Not given")}</Select></Field>
      <div style={{ gridColumn: "1 / -1" }}>
        <Field label="Condition" hint="A short description, e.g. “frozen shoulder” or “none”. No names, dates or numbers that identify anyone.">
          <Input value={value.condition ?? ""} onChange={set("condition")} placeholder="e.g. rotator cuff repair, 8 weeks" />
        </Field>
      </div>
    </div>
  );
}

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div style={{ background: C.surface, border: `1px solid ${C.blue}40`, borderRadius: 10, padding: 16, marginBottom: 16 }}>
      <SectionHeader title={title} />
      {children}
    </div>
  );
}

async function recordConsents(subjectId: string, kinds: ConsentKind[], data: LibraryData, coversEarlier = false) {
  const rows = kinds.map((k) => {
    const text = currentText(data.texts, k);
    if (!text) throw new Error(`No wording on file for ${CONSENT_LABEL[k]}.`);
    return { subject_id: subjectId, kind: k, version: text.version, given_via: "paper", covers_earlier: k === "recordings" && coversEarlier };
  });
  if (!rows.length) return;
  const { error } = await getSupabaseClient().from("consents").insert(rows);
  if (error) throw error;
}

function AddVolunteer({ data, onDone, showToast }: { data: LibraryData; onDone: (id?: string) => Promise<void>; showToast: Toast }) {
  const [name, setName] = useState("");
  const [contact, setContact] = useState("");
  const [profile, setProfile] = useState<Record<string, string>>({});
  const [kinds, setKinds] = useState<ConsentKind[]>(["coached", "recordings"]);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    if (!name.trim()) { showToast("Add the volunteer's name for the clinic's records.", false); return; }
    if (!kinds.includes("coached")) { showToast("A volunteer needs the coached consent to take part.", false); return; }
    setSaving(true);
    try {
      const supabase = getSupabaseClient();
      const { data: s, error } = await supabase.from("subjects").insert({ kind: "volunteer", profile: cleanProfile(profile) }).select("id, code").single();
      if (error || !s) throw error ?? new Error("Not saved");
      const { error: iErr } = await supabase.from("subject_identities").insert({ subject_id: s.id, full_name: name.trim(), contact: contact.trim() || null });
      if (iErr) throw iErr;
      await recordConsents(s.id, kinds, data);
      showToast(`Added ${s.code}.`);
      await onDone(s.id);
    } catch (e) {
      showToast(e instanceof Error ? e.message : "Couldn't add the volunteer.", false);
    } finally { setSaving(false); }
  };

  return (
    <Panel title="Add a volunteer">
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 12, marginBottom: 14 }}>
        <Field label="Name" hint="Kept only in the clinic's records; the library shows the code."><Input value={name} onChange={setName} /></Field>
        <Field label="Contact (optional)"><Input value={contact} onChange={setContact} placeholder="Phone or email" /></Field>
      </div>
      <ProfileFields value={profile} onChange={setProfile} />
      <div style={{ marginTop: 14 }}>
        <Field label="Consent signed on paper today">
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {CONSENT_KINDS.map((k) => {
              const text = currentText(data.texts, k);
              return (
                <label key={k} style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13 }}>
                  <input type="checkbox" checked={kinds.includes(k)} disabled={!text}
                    onChange={(e) => setKinds(e.target.checked ? [...kinds, k] : kinds.filter((x) => x !== k))} />
                  {CONSENT_LABEL[k]} <span style={{ color: C.textDim, fontSize: 11 }}>{text ? `${text.version}${text.status === "draft" ? " (draft wording)" : ""}` : "no wording on file"}</span>
                </label>
              );
            })}
          </div>
        </Field>
      </div>
      <div style={{ display: "flex", gap: 8, marginTop: 16 }}>
        <Btn variant="primary" onClick={save} disabled={saving}>{saving ? "Saving…" : "Add volunteer"}</Btn>
        <Btn onClick={() => onDone()}>Cancel</Btn>
      </div>
    </Panel>
  );
}

function AddPatient({ data, onDone, showToast }: { data: LibraryData; onDone: (id?: string) => Promise<void>; showToast: Toast }) {
  const inLibrary = new Set(data.subjects.map((s) => s.patient_id).filter(Boolean));
  const free = data.patients.filter((p) => !inLibrary.has(p.id));
  const [patientId, setPatientId] = useState(free[0]?.id ?? "");
  const [saving, setSaving] = useState(false);
  const save = async () => {
    const p = free.find((x) => x.id === patientId);
    if (!p) return;
    setSaving(true);
    const { data: s, error } = await getSupabaseClient().from("subjects")
      .insert({ kind: "patient", patient_id: p.id, profile: { mobility: p.mobility ?? {} } }).select("id, code").single();
    setSaving(false);
    if (error || !s) { showToast(error?.message ?? "Couldn't add the patient.", false); return; }
    showToast(`Added ${s.code}.`);
    await onDone(s.id);
  };
  return (
    <Panel title="Add a patient to the library">
      {free.length === 0 ? <p style={{ fontSize: 13, color: C.textMuted, margin: 0 }}>Every patient is already in the library.</p> : (
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-end" }}>
          <div style={{ flex: "1 1 240px", maxWidth: 360 }}>
            <Field label="Patient"><Select value={patientId} onChange={setPatientId}>{free.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}</Select></Field>
          </div>
          <Btn variant="primary" onClick={save} disabled={saving || !patientId}>{saving ? "Adding…" : "Add"}</Btn>
          <Btn onClick={() => onDone()}>Cancel</Btn>
        </div>
      )}
      <p style={{ fontSize: 12, color: C.textMuted, margin: "10px 0 0" }}>Their therapy recordings enter the library once their recordings consent is recorded.</p>
    </Panel>
  );
}

// ── A person ───────────────────────────────────────────────

export function PersonPage({ data, subjectId, onBack, onTemplate, onChanged, showToast }: {
  data: LibraryData; subjectId: string; onBack: () => void; onTemplate: (templateId: string) => void;
  onChanged: () => Promise<void>; showToast: Toast;
}) {
  const s = data.subjects.find((x) => x.id === subjectId);
  const [editing, setEditing] = useState(false);
  const [profile, setProfile] = useState<Record<string, string>>({});
  const [recording, setRecording] = useState<ConsentKind | null>(null);
  const [coversEarlier, setCoversEarlier] = useState(false);
  const [showText, setShowText] = useState<ConsentKind | null>(null);
  const [busy, setBusy] = useState(false);

  if (!s) return <div><Btn small onClick={onBack}>← People</Btn><p style={{ color: C.textMuted }}>That person is no longer in the library.</p></div>;
  const identity = data.identities.find((i) => i.subject_id === s.id);
  const recs = data.recordings.filter((r) => r.subject_id === s.id);
  const outside = data.all.filter((r) => r.subject_id === s.id).length - recs.length;
  const templateName = (id: string | null) => { const t = data.templates.find((x) => x.id === id); return t ? templateLine(t) : "No template"; };

  const startEdit = () => {
    const p = s.profile ?? {};
    setProfile(Object.fromEntries(Object.entries(p).filter(([k, v]) => k !== "mobility" && typeof v === "string")) as Record<string, string>);
    setEditing(true);
  };
  const saveProfile = async () => {
    const next: Profile = { ...cleanProfile(profile), ...(s.profile?.mobility ? { mobility: s.profile.mobility } : {}) };
    setBusy(true);
    const { error } = await getSupabaseClient().from("subjects").update({ profile: next }).eq("id", s.id);
    setBusy(false);
    if (error) { showToast(error.message, false); return; }
    setEditing(false); showToast("Profile saved."); await onChanged();
  };

  const record = async (k: ConsentKind) => {
    setBusy(true);
    try { await recordConsents(s.id, [k], data, coversEarlier); showToast(`${CONSENT_LABEL[k]}: recorded.`); setRecording(null); setCoversEarlier(false); await onChanged(); }
    catch (e) { showToast(e instanceof Error ? e.message : "Not recorded.", false); }
    finally { setBusy(false); }
  };

  const withdraw = async (k: ConsentKind) => {
    const st = consentState(data.consents, s.id, k);
    if (!st.latest || st.state !== "active") return;
    const plan = withdrawalPlan(k, recs, s.id);
    if (!window.confirm(`Withdraw ${s.code}'s consent: ${CONSENT_LABEL[k]}?\n\n${plan.summary}\n\nThis can't be undone (a new consent can be recorded later).`)) return;
    setBusy(true);
    const supabase = getSupabaseClient();
    try {
      const { error } = await supabase.from("consents").update({ withdrawn_at: new Date().toISOString() }).eq("id", st.latest.id);
      if (error) throw error;
      // Videos first (v0.43.0): the files, then the row's video details (a capture row deleted below goes anyway).
      let videos = 0;
      for (const v of plan.deleteVideos) {
        const { error: vErr } = await supabase.storage.from(VIDEO_BUCKET).remove([v.video_path]);
        if (vErr) throw new Error(`Consent withdrawn, but a video couldn't be deleted: ${vErr.message}`);
        const { error: uErr } = await supabase.from("session_recordings")
          .update({ video_path: null, video_meta: null, video_bytes: null, video_expires_at: null }).eq("id", v.id);
        if (uErr) throw new Error(`Consent withdrawn and the video deleted, but its recording couldn't be updated: ${uErr.message}`);
        videos++;
      }
      let deleted = 0;
      for (const r of plan.deleteCaptures) {
        if (r.storage_path) {
          const { error: fErr } = await supabase.storage.from(RECORDINGS_BUCKET).remove([r.storage_path]);
          if (fErr) throw new Error(`Consent withdrawn, but a file couldn't be deleted: ${fErr.message}`);
        }
        const { error: rErr } = await supabase.from("session_recordings").delete().eq("id", r.id);
        if (rErr) throw new Error(`Consent withdrawn, but a recording couldn't be deleted: ${rErr.message}`);
        deleted++;
      }
      showToast(`Withdrawn.${deleted ? ` ${deleted} recording${deleted === 1 ? "" : "s"} deleted.` : ""}${videos ? ` ${videos} video${videos === 1 ? "" : "s"} deleted.` : ""}`);
    } catch (e) {
      showToast(e instanceof Error ? e.message : "Not withdrawn.", false);
    } finally { setBusy(false); await onChanged(); }
  };

  return (
    <div>
      <Btn small onClick={onBack}>← People</Btn>
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", margin: "14px 0 4px" }}>
        <h3 style={{ margin: 0, fontSize: 20, fontFamily: "ui-monospace, monospace" }}>{s.code}</h3>
        <Badge label={s.kind} color={s.kind === "patient" ? C.blue : C.purple} />
        <span style={{ fontSize: 14, fontWeight: 600 }}>{nameOf(data, s) ?? ""}</span>
        {identity?.contact && <span style={{ fontSize: 12, color: C.textMuted }}>{identity.contact}</span>}
      </div>
      <p style={{ fontSize: 12, color: C.textMuted, margin: "0 0 18px" }}>In the library since {date(s.created_at)}. The name is for the clinic only; recordings and files carry the code.</p>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: 16, alignItems: "start" }}>
        <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 10, padding: 16 }}>
          <SectionHeader title="Profile" action={!editing && <Btn small onClick={startEdit}>Edit</Btn>} />
          {editing ? (
            <>
              <ProfileFields value={profile} onChange={setProfile} />
              <div style={{ display: "flex", gap: 8, marginTop: 14 }}>
                <Btn variant="primary" onClick={saveProfile} disabled={busy}>Save</Btn>
                <Btn onClick={() => setEditing(false)}>Cancel</Btn>
              </div>
            </>
          ) : <p style={{ fontSize: 13, margin: 0 }}>{profileOf(data, s)}</p>}
          {s.kind === "patient" && !editing && <p style={{ fontSize: 11, color: C.textDim, margin: "8px 0 0" }}>Mobility comes from the patient&apos;s record.</p>}
        </div>

        <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 10, padding: 16 }}>
          <SectionHeader title="Consent" />
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {CONSENT_KINDS.map((k) => {
              const st = consentState(data.consents, s.id, k);
              const text = currentText(data.texts, k);
              return (
                <div key={k} style={{ borderBottom: `1px solid ${C.border}`, paddingBottom: 12 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                    <span style={{ fontWeight: 600, fontSize: 13 }}>{CONSENT_LABEL[k]}</span>
                    <Badge label={STATE_WORD[st.state]} color={STATE_COLOR[st.state]} />
                  </div>
                  {st.latest && (
                    <p style={{ fontSize: 12, color: C.textMuted, margin: "4px 0 0" }}>
                      {st.latest.version} · {st.latest.given_via} · given {date(st.latest.given_at)}
                      {st.latest.covers_earlier ? " · covers earlier recordings" : ""}
                      {st.latest.withdrawn_at ? ` · withdrawn ${date(st.latest.withdrawn_at)}` : ""}
                    </p>
                  )}
                  <div style={{ display: "flex", gap: 6, marginTop: 8, flexWrap: "wrap" }}>
                    {st.state !== "active" && <Btn small onClick={() => setRecording(recording === k ? null : k)} disabled={!text || busy}>Record signed consent</Btn>}
                    {st.state === "active" && <Btn small variant="danger" onClick={() => withdraw(k)} disabled={busy}>Withdraw</Btn>}
                    {text && <Btn small onClick={() => setShowText(showText === k ? null : k)}>{showText === k ? "Hide wording" : "Wording"}</Btn>}
                  </div>
                  {showText === k && text && (
                    <div style={{ marginTop: 8, fontSize: 12, lineHeight: 1.6, color: C.textMuted, whiteSpace: "pre-wrap", background: C.bg, border: `1px solid ${C.border}`, borderRadius: 6, padding: 10 }}>
                      <strong>{text.version}{text.status === "draft" ? " (draft, awaiting legal review)" : ""}</strong>{"\n\n"}{text.body}
                    </div>
                  )}
                  {recording === k && text && (
                    <div style={{ marginTop: 8, background: C.blueDim, borderRadius: 6, padding: 10, fontSize: 12 }}>
                      <p style={{ margin: "0 0 8px" }}>Record that {s.code} signed <strong>{text.version}</strong> on paper today.</p>
                      {k === "recordings" && (
                        <label style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 8 }}>
                          <input type="checkbox" checked={coversEarlier} onChange={(e) => setCoversEarlier(e.target.checked)} />
                          Also covers recordings made before today{outside > 0 ? ` (${outside} waiting)` : ""}
                        </label>
                      )}
                      <Btn small variant="primary" onClick={() => record(k)} disabled={busy}>Record</Btn>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <div style={{ marginTop: 18 }}>
        <SectionHeader title={`Recordings in the library (${recs.length})`} />
        {outside > 0 && <p style={{ fontSize: 12, color: C.textMuted, margin: "-6px 0 10px" }}>{outside} more therapy recording{outside === 1 ? " is" : "s are"} kept with the session record but not in the library (no recordings consent covers {outside === 1 ? "it" : "them"}).</p>}
        {recs.length === 0 ? <p style={{ fontSize: 13, color: C.textMuted }}>None yet.</p> : (
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {recs.map((r) => (
              <div key={r.id} style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap", background: C.surface, border: `1px solid ${C.border}`, borderRadius: 8, padding: "8px 12px", fontSize: 13 }}>
                <span style={{ whiteSpace: "nowrap", color: C.textMuted, fontSize: 12 }}>{date(r.created_at)}</span>
                <button onClick={() => r.template_id && onTemplate(r.template_id)} style={{ background: "none", border: "none", padding: 0, color: C.blue, fontFamily: "inherit", fontSize: 13, cursor: "pointer", fontWeight: 600 }}>{templateName(r.template_id)}</button>
                <span style={{ fontFamily: "ui-monospace, monospace", fontSize: 12 }}>{assignmentCode(r.session_id)}</span>
                <span style={{ fontSize: 12 }}>{SOURCE_LABEL[r.source]} · {STAGE_LABEL[r.stage]}</span>
                <span style={{ fontSize: 12, color: C.textMuted, flex: "1 1 200px" }}>{recordingLine(r)}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
