"use client";

// components/admin/library/LibraryTab.tsx
// The admin's Movement Library (docs/ARCHITECTURE.md D4, step 0b PR 2): Templates (each exercise template with its
// recordings) and People (volunteers and patients with their consent records). Loads everything the two views need
// with the signed-in physio's client, so row level security limits it to their clinic. The rules are in
// lib/library/library.ts.

import { useCallback, useEffect, useMemo, useState } from "react";
import { getSupabaseClient } from "@/lib/supabase/client";
import { C, Btn } from "@/components/admin/ui";
import type { Consent, ConsentText, LibraryRecording, Subject } from "@/lib/library/library";
import { TemplatesView, TemplatePage, type TemplateRow } from "@/components/admin/library/TemplatesView";
import { PeopleView, PersonPage } from "@/components/admin/library/PeopleView";
import { ReviewPage } from "@/components/admin/library/ReviewPage";

export type Identity = { subject_id: string; full_name: string; contact: string | null };
export type PatientRow = { id: string; full_name: string; mobility: Record<string, unknown> | null };
export type OutsideRow = { id: string; template_id: string | null; source: string; subject_id: string | null };

export type LibraryData = {
  templates: TemplateRow[];
  recordings: LibraryRecording[];
  /** Every recording the clinic has (ids only), to say how many are outside the Library for want of consent. */
  all: OutsideRow[];
  subjects: Subject[];
  consents: Consent[];
  texts: ConsentText[];
  identities: Identity[];
  patients: PatientRow[];
};

type View = { kind: "templates" } | { kind: "template"; id: string } | { kind: "people" } | { kind: "person"; id: string }
  | { kind: "review"; id: string; back: View };

const EMPTY: LibraryData = { templates: [], recordings: [], all: [], subjects: [], consents: [], texts: [], identities: [], patients: [] };

export function LibraryTab({ showToast }: { showToast: (msg: string, ok?: boolean) => void }) {
  const supabase = useMemo(() => getSupabaseClient(), []);
  const [data, setData] = useState<LibraryData>(EMPTY);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<View>({ kind: "templates" });

  const load = useCallback(async () => {
    // v0.43.0: videos past the clinic's retention are deleted whenever the Library opens (no scheduled job).
    void fetch("/api/library/videos/sweep", { method: "POST" }).catch(() => {});
    setError(null);
    const [t, r, a, s, c, x, i, p] = await Promise.all([
      supabase.from("exercise_templates").select("id, slug, display_name, exercise_type, version, is_vanilla, clinic_id, default_reps, rom_acceptable_min, patient_position").order("display_name"),
      supabase.from("library_recordings").select("*").order("created_at", { ascending: false }).limit(5000),
      supabase.from("session_recordings").select("id, template_id, source, subject_id").limit(20000),
      supabase.from("subjects").select("id, code, kind, patient_id, profile, created_at").order("created_at"),
      supabase.from("consents").select("id, subject_id, kind, version, given_at, given_via, covers_earlier, withdrawn_at").order("given_at"),
      supabase.from("consent_texts").select("kind, version, body, status"),
      supabase.from("subject_identities").select("subject_id, full_name, contact"),
      supabase.from("patients").select("id, full_name, mobility").order("full_name"),
    ]);
    const firstError = [t, r, a, s, c, x, i, p].find((q) => q.error)?.error;
    if (firstError) setError(firstError.message);
    setData({
      templates: (t.data ?? []) as TemplateRow[],
      recordings: (r.data ?? []) as LibraryRecording[],
      all: (a.data ?? []) as OutsideRow[],
      subjects: (s.data ?? []) as Subject[],
      consents: (c.data ?? []) as Consent[],
      texts: (x.data ?? []) as ConsentText[],
      identities: (i.data ?? []) as Identity[],
      patients: (p.data ?? []) as PatientRow[],
    });
    setLoading(false);
  }, [supabase]);

  useEffect(() => { load(); }, [load]);

  const section = view.kind === "people" || view.kind === "person" || (view.kind === "review" && view.back.kind === "person") ? "people" : "templates";
  const tabBtn = (key: "templates" | "people", label: string) => (
    <button key={key} onClick={() => setView({ kind: key })}
      style={{ background: section === key ? C.blueDim : "transparent", color: section === key ? C.blue : C.textMuted, border: `1px solid ${section === key ? C.blue + "40" : C.border}`, borderRadius: 6, padding: "6px 14px", fontSize: 13, fontWeight: section === key ? 600 : 500, fontFamily: "inherit", cursor: "pointer" }}>
      {label}
    </button>
  );

  return (
    <div style={{ color: C.text }}>
      <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 12, flexWrap: "wrap", marginBottom: 18 }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 22, fontWeight: 700 }}>Movement Library</h2>
          <p style={{ margin: "4px 0 0", fontSize: 13, color: C.textMuted, maxWidth: 640 }}>
            Recordings of each exercise, by template, and the people they come from. People are shown by code; names stay on the People page.
          </p>
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          {tabBtn("templates", "Templates")}
          {tabBtn("people", "People")}
          <Btn small onClick={() => { setLoading(true); load(); }}>↻ Refresh</Btn>
        </div>
      </div>

      {error && <div style={{ background: C.redDim, color: C.red, border: `1px solid ${C.red}40`, borderRadius: 8, padding: "10px 14px", fontSize: 13, marginBottom: 14 }}>Couldn&apos;t load everything: {error}</div>}
      {loading ? <p style={{ color: C.textMuted, fontSize: 13 }}>Loading the library…</p> : (
        <>
          {view.kind === "templates" && <TemplatesView data={data} onOpen={(id) => setView({ kind: "template", id })} />}
          {view.kind === "template" && <TemplatePage data={data} templateId={view.id} onBack={() => setView({ kind: "templates" })}
            onPerson={(id) => setView({ kind: "person", id })} onPeople={() => setView({ kind: "people" })}
            onReview={(id) => setView({ kind: "review", id, back: view })} showToast={showToast} />}
          {view.kind === "review" && <ReviewPage data={data} recordingId={view.id} onBack={() => setView(view.back)} onChanged={load} showToast={showToast} />}
          {view.kind === "people" && <PeopleView data={data} onOpen={(id) => setView({ kind: "person", id })} onChanged={load} showToast={showToast} />}
          {view.kind === "person" && <PersonPage data={data} subjectId={view.id} onBack={() => setView({ kind: "people" })}
            onTemplate={(id) => setView({ kind: "template", id })} onChanged={load} showToast={showToast} />}
        </>
      )}
    </div>
  );
}
