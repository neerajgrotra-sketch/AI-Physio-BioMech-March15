"use client";

// components/admin/library/TemplatesView.tsx
// Library -> Templates: every exercise template with how many recordings, from how many people, at which stage; and a
// template's page listing its recordings with filters (source, stage, person, search). People appear by code only.

import { useMemo, useState } from "react";
import { getSupabaseClient } from "@/lib/supabase/client";
import { C, Badge, Btn, Select, Input, SectionHeader } from "@/components/admin/ui";
import { assignmentCode } from "@/lib/app/assignment";
import {
  filterRecordings, recordingLine, summarise, SOURCE_LABEL, STAGE_LABEL, STAGES,
  type LibraryRecording, type RecordingFilter, type Source, type Stage,
} from "@/lib/library/library";
import { RECORDINGS_BUCKET } from "@/lib/library/recordingContext";
import type { LibraryData } from "@/components/admin/library/LibraryTab";
import { templateLine, templateNames } from "@/lib/library/clinicalNames";
import { TemplateOverview } from "@/components/admin/library/TemplateOverview";
import { CoachingSpecPanel } from "@/components/admin/library/CoachingSpecPanel";
import { RecordNew } from "@/components/admin/library/RecordNew";

export type TemplateRow = {
  id: string; slug: string; display_name: string; exercise_type: string; version: number; is_vanilla: boolean; clinic_id: string | null;
  default_reps: number | null; rom_acceptable_min: number | null; patient_position: string | null;
};

const STAGE_COLOR: Record<Stage, string> = {
  captured: C.textMuted, labelled: C.blue, reviewed: C.green, second_review: C.purple, in_dataset: C.orange,
};

const date = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
const time = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });

function Stat({ value, label }: { value: number | string; label: string }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
      <span style={{ fontSize: 22, fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>{value}</span>
      <span style={{ fontSize: 11, color: C.textMuted, textTransform: "uppercase", letterSpacing: "0.05em" }}>{label}</span>
    </div>
  );
}

export function TemplatesView({ data, onOpen }: { data: LibraryData; onOpen: (templateId: string) => void }) {
  const byTemplate = useMemo(() => {
    const m = new Map<string, LibraryRecording[]>();
    for (const r of data.recordings) if (r.template_id) m.set(r.template_id, [...(m.get(r.template_id) ?? []), r]);
    return m;
  }, [data.recordings]);
  const unlinked = data.recordings.filter((r) => !r.template_id).length;
  const sorted = [...data.templates].sort((a, b) =>
    (byTemplate.get(b.id)?.length ?? 0) - (byTemplate.get(a.id)?.length ?? 0) || templateLine(a).localeCompare(templateLine(b)));
  const total = summarise(data.recordings);

  return (
    <div>
      <div style={{ display: "flex", gap: 28, flexWrap: "wrap", background: C.surface, border: `1px solid ${C.border}`, borderRadius: 10, padding: "14px 18px", marginBottom: 18 }}>
        <Stat value={total.recordings} label="recordings" />
        <Stat value={total.people} label="people" />
        <Stat value={total.bySource.capture} label="recorded" />
        <Stat value={total.bySource.therapy} label="from therapy" />
        <Stat value={total.byStage.reviewed + total.byStage.second_review + total.byStage.in_dataset} label="physio reviewed" />
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))", gap: 12 }}>
        {sorted.map((t) => {
          const rows = byTemplate.get(t.id) ?? [];
          const s = summarise(rows);
          return (
            <button key={t.id} onClick={() => onOpen(t.id)}
              style={{ textAlign: "left", background: C.surface, border: `1px solid ${C.border}`, borderRadius: 10, padding: 14, cursor: "pointer", fontFamily: "inherit", color: C.text, display: "flex", flexDirection: "column", gap: 8, opacity: rows.length ? 1 : 0.7 }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "baseline" }}>
                <span style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                  <span style={{ fontWeight: 600, fontSize: 14 }}>{templateNames(t).title}</span>
                  {templateNames(t).simple && <span style={{ fontSize: 12, color: C.textMuted }}>{templateNames(t).simple}</span>}
                </span>
                <span style={{ fontSize: 11, color: C.textDim, fontFamily: "ui-monospace, monospace" }}>v{t.version}</span>
              </div>
              <span style={{ fontSize: 12, color: C.textMuted }}>
                {rows.length ? `${s.recordings} recording${s.recordings === 1 ? "" : "s"} · ${s.people} ${s.people === 1 ? "person" : "people"}` : "No recordings yet"}
              </span>
              {rows.length > 0 && (
                <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
                  {STAGES.filter((st) => s.byStage[st]).map((st) => <Badge key={st} label={`${s.byStage[st]} ${STAGE_LABEL[st]}`} color={STAGE_COLOR[st]} />)}
                </div>
              )}
            </button>
          );
        })}
      </div>
      {unlinked > 0 && <p style={{ fontSize: 12, color: C.textMuted, marginTop: 14 }}>{unlinked} recording{unlinked === 1 ? " has" : "s have"} no template (the template was deleted).</p>}
    </div>
  );
}

export function TemplatePage({ data, templateId, onBack, onPerson, onPeople, onReview, showToast }: {
  data: LibraryData; templateId: string; onBack: () => void; onPerson: (subjectId: string) => void; onPeople: () => void;
  onReview: (recordingId: string) => void;
  showToast: (msg: string, ok?: boolean) => void;
}) {
  const [recording, setRecording] = useState(false);
  const [tab, setTab] = useState<"overview" | "coaching" | "recordings">("overview");
  const t = data.templates.find((x) => x.id === templateId);
  const rows = useMemo(() => data.recordings.filter((r) => r.template_id === templateId), [data.recordings, templateId]);
  const outside = data.all.filter((r) => r.template_id === templateId).length - rows.length;
  const s = summarise(rows);
  const [filter, setFilter] = useState<RecordingFilter>({ source: "all", stage: "all", subject: "all", query: "" });
  const shown = filterRecordings(rows, filter, assignmentCode);
  const codeOf = (id: string | null) => data.subjects.find((x) => x.id === id)?.code ?? "—";
  const people = Array.from(new Set(rows.map((r) => r.subject_id).filter((x): x is string => !!x)));

  const download = async (r: LibraryRecording) => {
    if (!r.storage_path) { showToast("This recording isn't in Storage yet.", false); return; }
    const { data: signed, error } = await getSupabaseClient().storage.from(RECORDINGS_BUCKET).createSignedUrl(r.storage_path, 60);
    if (error || !signed) { showToast(error?.message ?? "Couldn't make a download link.", false); return; }
    window.open(signed.signedUrl, "_blank", "noopener");
  };

  if (!t) return <div><Btn small onClick={onBack}>← Templates</Btn><p style={{ color: C.textMuted }}>That template is no longer available.</p></div>;

  return (
    <div>
      <Btn small onClick={onBack}>← Templates</Btn>
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", margin: "14px 0 4px" }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
          <h3 style={{ margin: 0, fontSize: 20 }}>{templateNames(t).title}</h3>
          <span style={{ fontSize: 13, color: C.textMuted }}>
            {templateNames(t).simple ? <>{templateNames(t).simple} · </> : null}
            <span style={{ fontFamily: "ui-monospace, monospace", fontSize: 12 }}>{t.slug} · version {t.version}</span>
          </span>
        </div>
        <span style={{ flex: 1 }} />
        {!recording && <Btn variant="danger" onClick={() => setRecording(true)}>● Record new</Btn>}
      </div>
      {recording && <div style={{ marginTop: 12 }}><RecordNew data={data} template={t} onClose={() => setRecording(false)} onPeople={onPeople} showToast={showToast} /></div>}

      <div style={{ display: "flex", gap: 28, flexWrap: "wrap", background: C.surface, border: `1px solid ${C.border}`, borderRadius: 10, padding: "14px 18px", margin: "12px 0 18px" }}>
        <Stat value={s.recordings} label="recordings" />
        <Stat value={s.people} label={s.people === 1 ? "person" : "people"} />
        {STAGES.map((st) => <Stat key={st} value={s.byStage[st]} label={STAGE_LABEL[st]} />)}
      </div>
      {outside > 0 && (
        <p style={{ fontSize: 12, color: C.textMuted, margin: "-8px 0 16px" }}>
          {outside} more therapy recording{outside === 1 ? " isn't" : "s aren't"} in the library: the person hasn&apos;t consented to recordings being used.
        </p>
      )}

      <div style={{ display: "flex", gap: 8, marginBottom: 14 }}>
        {(["overview", "coaching", "recordings"] as const).map((k) => (
          <button key={k} onClick={() => setTab(k)}
            style={{ background: tab === k ? C.blueDim : "transparent", color: tab === k ? C.blue : C.textMuted, border: `1px solid ${tab === k ? C.blue + "40" : C.border}`, borderRadius: 6, padding: "6px 14px", fontSize: 13, fontWeight: tab === k ? 600 : 500, fontFamily: "inherit", cursor: "pointer" }}>
            {k === "overview" ? "Overview" : k === "coaching" ? "Coaching" : `Recordings (${rows.length})`}
          </button>
        ))}
      </div>
      {tab === "overview" ? <TemplateOverview data={data} template={t} rows={rows} showToast={showToast} /> : tab === "coaching" ? <CoachingSpecPanel template={t} templates={data.templates} showToast={showToast} /> : (<>
      <SectionHeader title="Recordings" />
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 10, marginBottom: 12 }}>
        <Select value={filter.source ?? "all"} onChange={(v) => setFilter({ ...filter, source: v as Source | "all" })}>
          <option value="all">Any source</option>
          {(Object.keys(SOURCE_LABEL) as Source[]).map((k) => <option key={k} value={k}>{SOURCE_LABEL[k]}</option>)}
        </Select>
        <Select value={filter.stage ?? "all"} onChange={(v) => setFilter({ ...filter, stage: v as Stage | "all" })}>
          <option value="all">Any stage</option>
          {STAGES.map((k) => <option key={k} value={k}>{STAGE_LABEL[k]}</option>)}
        </Select>
        <Select value={filter.subject ?? "all"} onChange={(v) => setFilter({ ...filter, subject: v })}>
          <option value="all">Anyone</option>
          {people.map((id) => <option key={id} value={id}>{codeOf(id)}</option>)}
        </Select>
        <Input value={filter.query ?? ""} onChange={(v) => setFilter({ ...filter, query: v })} placeholder="Search A-code, script…" />
      </div>

      {shown.length === 0 ? (
        <p style={{ color: C.textMuted, fontSize: 13 }}>{rows.length ? "No recordings match." : "No recordings of this exercise in the library yet."}</p>
      ) : (
        <div style={{ overflowX: "auto", border: `1px solid ${C.border}`, borderRadius: 10, background: C.surface }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
            <thead>
              <tr style={{ textAlign: "left", color: C.textMuted, fontSize: 11, textTransform: "uppercase", letterSpacing: "0.05em" }}>
                {["When", "Assignment", "Person", "Source", "Stage", "What happened", "Version", ""].map((h) => (
                  <th key={h} style={{ padding: "10px 12px", borderBottom: `1px solid ${C.border}`, fontWeight: 600, whiteSpace: "nowrap" }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.id} style={{ borderBottom: `1px solid ${C.border}` }}>
                  <td style={{ padding: "10px 12px", whiteSpace: "nowrap" }}>{date(r.created_at)}<div style={{ fontSize: 11, color: C.textDim }}>{time(r.created_at)}</div></td>
                  <td style={{ padding: "10px 12px", fontFamily: "ui-monospace, monospace", fontSize: 12, whiteSpace: "nowrap" }}>{assignmentCode(r.session_id)} #{r.exercise_index + 1}</td>
                  <td style={{ padding: "10px 12px" }}>
                    {r.subject_id ? <button onClick={() => onPerson(r.subject_id!)} style={{ background: "none", border: "none", padding: 0, color: C.blue, fontFamily: "ui-monospace, monospace", fontSize: 12, cursor: "pointer", whiteSpace: "nowrap" }}>{codeOf(r.subject_id)}</button> : "—"}
                  </td>
                  <td style={{ padding: "10px 12px", whiteSpace: "nowrap" }}>{SOURCE_LABEL[r.source]}{r.script && <div style={{ fontSize: 11, color: C.textDim }}>script: {r.script}</div>}</td>
                  <td style={{ padding: "10px 12px" }}><Badge label={STAGE_LABEL[r.stage]} color={STAGE_COLOR[r.stage]} /></td>
                  <td style={{ padding: "10px 12px", color: C.textMuted }}>{recordingLine(r)}{r.video_path ? <span title="Has video" style={{ marginLeft: 6 }}>🎥</span> : null}</td>
                  <td style={{ padding: "10px 12px", whiteSpace: "nowrap", fontSize: 12 }}>
                    <span title="Template version it ran">v{r.template_version ?? "?"}</span>
                    {r.template_version != null && r.template_version < t.version && <span style={{ color: C.orange }} title="The template's rules have changed since"> · older</span>}
                    <div style={{ fontSize: 11, color: C.textDim }}>{r.app_version ?? ""}</div>
                  </td>
                  <td style={{ padding: "10px 12px", textAlign: "right", whiteSpace: "nowrap" }}>
                    <Btn small variant="primary" onClick={() => onReview(r.id)}>Review</Btn>{" "}
                    <Btn small onClick={() => download(r)}>Download</Btn>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      </>)}
    </div>
  );
}
