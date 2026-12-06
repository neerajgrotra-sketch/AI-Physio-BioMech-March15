"use client";
// ============================================================
// components/admin/PortalPanel.tsx — the patient's portal, from the physio's side (v0.60.0)
// ============================================================
// On the patient's page: whether the portal is set up (invited, activated),
// "Send portal link" (POST /api/portal/invite: the link to copy, text or email,
// emailed too when an email provider is set up), and notes to the patient
// (patient_notes, written with the physio's own client under RLS; each note
// notifies the patient through a database trigger).
// ============================================================

import { useCallback, useEffect, useState } from "react";
import { getSupabaseClient } from "@/lib/supabase/client";
import { C, Btn, Textarea } from "@/components/admin/ui";

type Status = { email: string | null; user_id: string | null; portal_invited_at: string | null; portal_activated_at: string | null };
type Note = { id: string; body: string; author_name: string | null; created_at: string };

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

/** After assigning a protocol or writing a note: email the patient if their portal is active and email is set up. */
export function notifyPatient(patientId: string) {
  fetch("/api/portal/notify", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ patientId }) }).catch(() => {});
}

export default function PortalPanel({ patientId, patientName }: { patientId: string; patientName: string }) {
  const supabase = getSupabaseClient();
  const [status, setStatus] = useState<Status | null>(null);
  const [notes, setNotes] = useState<Note[]>([]);
  const [link, setLink] = useState<{ url: string; email: string; emailed: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const [{ data: s }, { data: n }] = await Promise.all([
      supabase.from("patients").select("email, user_id, portal_invited_at, portal_activated_at").eq("id", patientId).maybeSingle(),
      supabase.from("patient_notes").select("id, body, author_name, created_at").eq("patient_id", patientId).order("created_at", { ascending: false }).limit(50),
    ]);
    setStatus((s as Status) ?? null);
    setNotes((n as Note[]) ?? []);
  }, [patientId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);

  const invite = async () => {
    setBusy(true); setError(null); setCopied(false);
    try {
      const res = await fetch("/api/portal/invite", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ patientId }) });
      const j = await res.json();
      if (!res.ok) { setError(j.error ?? "Couldn't make the link."); return; }
      setLink(j);
      load();
    } catch { setError("Couldn't reach the server."); }
    finally { setBusy(false); }
  };

  const copy = async () => {
    if (!link) return;
    try { await navigator.clipboard.writeText(link.url); setCopied(true); } catch { /* the link is shown to select by hand */ }
  };

  const message = link ? `Hi ${patientName.split(" ")[0]}, here is your link to set up your Rehably exercise portal: ${link.url}` : "";

  const addNote = async () => {
    const body = draft.trim();
    if (!body) return;
    setSaving(true); setError(null);
    const { data: auth } = await supabase.auth.getUser();
    const { data: prof } = await supabase.from("profiles").select("full_name").eq("id", auth.user?.id ?? "").maybeSingle();
    const { data: pp } = await supabase.from("physio_profiles").select("clinic_id").eq("id", auth.user?.id ?? "").maybeSingle();
    const { error } = await supabase.from("patient_notes").insert({
      patient_id: patientId, clinic_id: pp?.clinic_id, author_id: auth.user?.id ?? null, author_name: prof?.full_name ?? null, body,
    });
    setSaving(false);
    if (error) { setError("Couldn't save the note: " + error.message); return; }
    setDraft("");
    notifyPatient(patientId);
    load();
  };

  const removeNote = async (id: string) => {
    if (!confirm("Delete this note? The patient will no longer see it.")) return;
    await supabase.from("patient_notes").delete().eq("id", id);
    load();
  };

  const state = !status ? "…" : status.portal_activated_at ? "active" : status.portal_invited_at ? "invited" : "off";
  const stateText = state === "active" ? `Active · set up ${when(status!.portal_activated_at!)}`
    : state === "invited" ? `Link sent ${when(status!.portal_invited_at!)} · not opened yet`
    : state === "off" ? "Not set up yet" : "…";
  const stateColor = state === "active" ? C.green : state === "invited" ? C.orange : C.textMuted;

  return (
    <div style={{ marginBottom: 20, background: C.bg, border: `1px solid ${C.border}`, borderRadius: 8, padding: "14px 16px" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 8 }}>
        <div style={{ fontSize: 11, color: C.textDim, textTransform: "uppercase" as const, letterSpacing: "0.04em", flex: 1 }}>Patient portal</div>
        <span style={{ fontSize: 12, fontWeight: 600, color: stateColor }}>{stateText}</span>
      </div>
      <div style={{ fontSize: 13, color: C.text, lineHeight: 1.6, marginBottom: 10 }}>
        The patient signs in to see the sessions waiting for them, what they have done, their progress and your notes. New protocols and notes notify them.
      </div>
      {status && !status.email && <div style={{ fontSize: 12, color: C.orange, marginBottom: 8 }}>Add the patient&apos;s email (Edit) to send a portal link.</div>}
      <Btn onClick={invite} variant="primary" small disabled={busy || !status?.email}>
        {busy ? "Making the link…" : state === "off" ? "Send portal link" : state === "invited" ? "Send a new link" : "Send a password reset link"}
      </Btn>
      {error && <div style={{ marginTop: 8, fontSize: 12, color: C.red }}>{error}</div>}
      {link && (
        <div style={{ marginTop: 10, background: C.surface, border: `1px solid ${C.border}`, borderRadius: 8, padding: 12 }}>
          <div style={{ fontSize: 12, color: C.textMuted, marginBottom: 6 }}>
            {link.emailed === "sent" ? `Emailed to ${link.email}. ` : `Send this to ${link.email}. `}
            It works once and expires soon (about an hour); you can always make a new one. They then sign in at /portal/login.
          </div>
          <input readOnly value={link.url} onFocus={(e) => e.currentTarget.select()} style={{ width: "100%", boxSizing: "border-box", fontSize: 12, padding: "6px 8px", border: `1px solid ${C.border}`, borderRadius: 6, color: C.text, background: C.bg, fontFamily: "monospace" }} />
          <div style={{ display: "flex", gap: 6, marginTop: 8, flexWrap: "wrap" as const }}>
            <Btn onClick={copy} small>{copied ? "Copied ✓" : "Copy link"}</Btn>
            <a href={`mailto:${encodeURIComponent(link.email)}?subject=${encodeURIComponent("Your Rehably exercise portal")}&body=${encodeURIComponent(message)}`} style={{ fontSize: 12, fontWeight: 600, color: C.blue, padding: "6px 10px", textDecoration: "none", border: `1px solid ${C.border}`, borderRadius: 6 }}>Open in email</a>
            <a href={`sms:?&body=${encodeURIComponent(message)}`} style={{ fontSize: 12, fontWeight: 600, color: C.blue, padding: "6px 10px", textDecoration: "none", border: `1px solid ${C.border}`, borderRadius: 6 }}>Text it</a>
          </div>
        </div>
      )}

      <div style={{ borderTop: `1px solid ${C.border}`, marginTop: 14, paddingTop: 12 }}>
        <div style={{ fontSize: 11, color: C.textDim, textTransform: "uppercase" as const, letterSpacing: "0.04em", marginBottom: 6 }}>Notes to the patient (shown in their portal)</div>
        <Textarea value={draft} onChange={setDraft} rows={3} placeholder="E.g. Great progress this week. Keep your shoulders relaxed, and try the session every morning." />
        <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 6 }}>
          <Btn onClick={addNote} small variant="primary" disabled={saving || !draft.trim()}>{saving ? "Saving…" : "Add note"}</Btn>
        </div>
        {notes.map((n) => (
          <div key={n.id} style={{ marginTop: 8, background: C.surface, border: `1px solid ${C.border}`, borderRadius: 8, padding: "8px 10px" }}>
            <div style={{ display: "flex", fontSize: 11, color: C.textMuted, marginBottom: 4 }}>
              <span style={{ flex: 1 }}>{n.author_name ?? "Physio"} · {when(n.created_at)}</span>
              <button onClick={() => removeNote(n.id)} style={{ border: "none", background: "none", color: C.textDim, cursor: "pointer", fontSize: 11 }}>Delete</button>
            </div>
            <div style={{ fontSize: 13, color: C.text, whiteSpace: "pre-wrap" as const, lineHeight: 1.5 }}>{n.body}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
