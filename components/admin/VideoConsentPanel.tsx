"use client";
// ============================================================
// components/admin/VideoConsentPanel.tsx — the patient's session video consent, on their page (v0.69.0, step 4)
// ============================================================
// Whether their exercises may be filmed (consent kind session_video, docs/consent/session-video-v1.md). The physio
// records a consent given on paper or said aloud with a witness, or withdraws it (their session videos are deleted);
// the patient can do either in their portal. Filming also needs the clinic's Coach Lab "Film therapy sessions".
// ============================================================

import { useCallback, useEffect, useState } from "react";
import { getSupabaseClient } from "@/lib/supabase/client";
import { C, Btn } from "@/components/admin/ui";
import { postJson } from "@/components/admin/clinicContext";
import { VIA_WORDS, consentOf, type ConsentState } from "@/lib/video/therapyVideo";

export default function VideoConsentPanel({ patientId }: { patientId: string }) {
  const db = getSupabaseClient();
  const [state, setState] = useState<ConsentState | null>(null);
  const [clinicFilms, setClinicFilms] = useState<boolean | null>(null);
  const [text, setText] = useState<string | null>(null);
  const [showText, setShowText] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data: subj } = await db.from("subjects").select("id").eq("patient_id", patientId).maybeSingle();
    const [{ data: rows }, { data: cs }, { data: t }] = await Promise.all([
      subj ? db.from("consents").select("kind, given_at, given_via, withdrawn_at").eq("subject_id", subj.id).eq("kind", "session_video") : Promise.resolve({ data: [] as any[] }),
      db.from("coach_settings").select("settings").maybeSingle(),
      db.from("consent_texts").select("body").eq("kind", "session_video").order("published_at", { ascending: false }).limit(1).maybeSingle(),
    ]);
    setState(consentOf((rows ?? []) as any[]));
    setClinicFilms(!!(cs as { settings?: { therapyVideo?: boolean } } | null)?.settings?.therapyVideo);
    setText((t as { body?: string } | null)?.body ?? null);
  }, [db, patientId]);
  useEffect(() => { load(); }, [load]);

  const act = async (body: Record<string, unknown>, done: string) => {
    setBusy(true); setMsg(null);
    try { const r = await postJson("/api/patient/video-consent", { patientId, ...body }); setMsg(r.deleted ? `${done} ${r.deleted} video${r.deleted === 1 ? "" : "s"} deleted.` : done); await load(); }
    catch (e) { setMsg(e instanceof Error ? e.message : "Failed."); }
    finally { setBusy(false); }
  };

  if (!state) return null;
  const on = state.state === "active";
  return (
    <div style={{ marginBottom: 16, background: C.bg, border: `1px solid ${C.border}`, borderRadius: 8, padding: "12px 16px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8, flexWrap: "wrap" as const }}>
        <div style={{ fontSize: 11, color: C.textDim, textTransform: "uppercase" as const, letterSpacing: "0.04em" }}>Session video</div>
        <span style={{ fontSize: 12, fontWeight: 700, color: on ? C.green : C.textMuted }}>{on ? "🎥 Consented" : state.state === "withdrawn" ? "Withdrawn" : "Not asked yet"}</span>
      </div>
      <div style={{ fontSize: 13, color: C.text, lineHeight: 1.6, marginTop: 4 }}>
        {on
          ? <>Their exercises are filmed for you to watch{state.via ? ` (${VIA_WORDS[state.via] ?? state.via}` : ""}{state.since ? `, ${new Date(state.since).toLocaleDateString()})` : state.via ? ")" : ""}.{clinicFilms === false && <span style={{ color: C.orange }}> Your clinic hasn't turned on "Film therapy sessions" (Coach Lab, Session video) yet, so nothing is filmed.</span>}</>
          : <>With the patient's consent, a video of each exercise (only the exercises, no sound) is saved with their session results for you to watch. They can also agree or withdraw in their portal.</>}
      </div>
      <div style={{ display: "flex", gap: 8, marginTop: 8, flexWrap: "wrap" as const, alignItems: "center" }}>
        {on
          ? <Btn small variant="danger" disabled={busy} onClick={() => { if (confirm("Withdraw this patient's session video consent? Their session videos will be deleted.")) act({ action: "withdraw" }, "Withdrawn."); }}>Withdraw consent</Btn>
          : <>
              <Btn small variant="primary" disabled={busy} onClick={() => act({ action: "give", via: "paper" }, "Recorded: signed on paper.")}>They signed the paper form</Btn>
              <Btn small disabled={busy} onClick={() => act({ action: "give", via: "verbal_witnessed" }, "Recorded: said yes, with a witness.")}>They said yes (witnessed)</Btn>
            </>}
        {text && <button onClick={() => setShowText((v) => !v)} style={{ fontSize: 12, color: C.blue, background: "none", border: "none", cursor: "pointer", fontFamily: "inherit" }}>{showText ? "Hide the wording" : "Read the wording"}</button>}
      </div>
      {showText && text && <div style={{ fontSize: 12, color: C.textMuted, whiteSpace: "pre-wrap" as const, lineHeight: 1.55, marginTop: 8, background: C.surface, border: `1px solid ${C.border}`, borderRadius: 6, padding: "10px 12px" }}>{text}<div style={{ marginTop: 6, color: C.orange }}>Draft wording, awaiting legal review.</div></div>}
      {msg && <div style={{ fontSize: 12, color: C.textMuted, marginTop: 6 }}>{msg}</div>}
    </div>
  );
}
