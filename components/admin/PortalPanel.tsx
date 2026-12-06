"use client";
// ============================================================
// components/admin/PortalPanel.tsx — the patient's portal, from the physio's side (v0.60.0)
// ============================================================
// On the patient's page: whether the portal is set up, the patient's own link
// (v0.62.0: made when their email is saved, kept on the record; copy, text, email
// it, or make a new one with POST /api/portal/invite), and notes to the patient
// (patient_notes, written with the physio's own client under RLS; each note
// notifies the patient through a database trigger).
// ============================================================

import { useCallback, useEffect, useState } from "react";
import { getSupabaseClient } from "@/lib/supabase/client";
import { C, Btn, Textarea } from "@/components/admin/ui";
import { joinUrl, linkState, looksLikeEmail } from "@/lib/portal/portal";

type Status = { email: string | null; user_id: string | null; portal_invited_at: string | null; portal_activated_at: string | null; portal_token: string | null; portal_token_expires_at: string | null };
type Note = { id: string; body: string; author_name: string | null; created_at: string };

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" });

/** After assigning a protocol or writing a note: email the patient if their portal is active and email is set up. */
export function notifyPatient(patientId: string) {
  fetch("/api/portal/notify", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ patientId }) }).catch(() => {});
}

const linkBtn = { fontSize: 12, fontWeight: 600, color: C.blue, padding: "6px 10px", textDecoration: "none", border: `1px solid ${C.border}`, borderRadius: 6, background: C.surface, cursor: "pointer" } as const;

/**
 * v0.62.0 (the owner: "the link should be generated when the profile is created and stay in the profile"): the
 * patient's own portal link, made by the database when their email is saved, shown here ready to copy, email or
 * text, until they use it to choose a password. Used on the patient's page (PortalPanel) and in the Edit form.
 */
export function PortalLink({ patientId, patientName, compact, onStatus }: { patientId: string; patientName: string; compact?: boolean; onStatus?: (s: Status | null) => void }) {
  const supabase = getSupabaseClient();
  const [status, setStatus] = useState<Status | null>(null);
  const [busy, setBusy] = useState<"" | "renew" | "send">("");
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    const { data } = await supabase.from("patients")
      .select("email, user_id, portal_invited_at, portal_activated_at, portal_token, portal_token_expires_at").eq("id", patientId).maybeSingle();
    setStatus((data as Status) ?? null);
    onStatus?.((data as Status) ?? null);
  }, [patientId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);

  const call = async (what: "renew" | "send") => {
    if (what === "renew" && status?.portal_token && !confirm(status.portal_activated_at
      ? "Make a password reset link? The patient opens it to choose a new password."
      : "Make a new link? The old one will stop working.")) return;
    setBusy(what); setError(null); setInfo(null); setCopied(false);
    try {
      const res = await fetch("/api/portal/invite", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ patientId, [what]: true }) });
      const j = await res.json();
      if (!res.ok) { setError(j.error ?? "Couldn't do that."); return; }
      if (what === "send") setInfo(j.emailed === "sent" ? `Emailed to ${j.email}.` : "Email isn't set up for the clinic yet: use Copy link or Open in email.");
      await load();
    } catch { setError("Couldn't reach the server."); }
    finally { setBusy(""); }
  };

  if (!status) return null;
  const state = linkState(status);
  const url = status.portal_token && typeof window !== "undefined" ? joinUrl(window.location.origin, status.portal_token) : "";
  const first = patientName.split(" ")[0];
  const message = state === "reset"
    ? `Hi ${first}, here is your link to choose a new password for your Rehably exercise portal: ${url}`
    : `Hi ${first}, here is your link to set up your Rehably exercise portal: ${url}`;
  const copy = async () => { try { await navigator.clipboard.writeText(url); setCopied(true); } catch { /* select by hand */ } };

  const line = state === "no_email" ? "Add the patient's email and save: their portal link is made automatically."
    : state === "ready" ? `Send this link to ${status.email}. It opens a page to choose a password, works until it is used, and expires ${day(status.portal_token_expires_at!)}.`
    : state === "reset" ? `Password reset link for ${status.email}. It works once, until ${day(status.portal_token_expires_at!)}.`
    : state === "expired" ? "The link has expired. Make a new one."
    : state === "active" ? `They sign in at /portal/login with ${status.email}. Forgot the password? Make a reset link.`
    : "The link was used. Make a new one if they need it.";

  return (
    <div style={{ marginTop: compact ? 0 : 4 }}>
      <div style={{ fontSize: 12, color: C.textMuted, marginBottom: 6, lineHeight: 1.5 }}>{line}</div>
      {url && (state === "ready" || state === "reset") && (
        <>
          <input readOnly value={url} onFocus={(e) => e.currentTarget.select()} style={{ width: "100%", boxSizing: "border-box", fontSize: 12, padding: "6px 8px", border: `1px solid ${C.border}`, borderRadius: 6, color: C.text, background: C.bg, fontFamily: "monospace" }} />
          <div style={{ display: "flex", gap: 6, marginTop: 8, flexWrap: "wrap" as const }}>
            <button type="button" onClick={copy} style={linkBtn}>{copied ? "Copied ✓" : "Copy link"}</button>
            <a href={`mailto:${encodeURIComponent(status.email ?? "")}?subject=${encodeURIComponent("Your Rehably exercise portal")}&body=${encodeURIComponent(message)}`} style={linkBtn}>Open in email</a>
            <a href={`sms:?&body=${encodeURIComponent(message)}`} style={linkBtn}>Text it</a>
            <button type="button" onClick={() => call("send")} disabled={!!busy} style={linkBtn}>{busy === "send" ? "Sending…" : "Email it for me"}</button>
          </div>
        </>
      )}
      {state !== "no_email" && (
        <div style={{ marginTop: 8 }}>
          <button type="button" onClick={() => call("renew")} disabled={!!busy} style={{ ...linkBtn, color: C.textMuted }}>
            {busy === "renew" ? "Making…" : state === "active" || state === "reset" ? "Make a password reset link" : "Make a new link"}
          </button>
        </div>
      )}
      {info && <div style={{ marginTop: 8, fontSize: 12, color: C.green }}>{info}</div>}
      {error && <div style={{ marginTop: 8, fontSize: 12, color: C.red }}>{error}</div>}
    </div>
  );
}

export default function PortalPanel({ patientId, patientName }: { patientId: string; patientName: string }) {
  const supabase = getSupabaseClient();
  const [status, setStatus] = useState<Status | null>(null);
  const [notes, setNotes] = useState<Note[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const { data: n } = await supabase.from("patient_notes").select("id, body, author_name, created_at").eq("patient_id", patientId).order("created_at", { ascending: false }).limit(50);
    setNotes((n as Note[]) ?? []);
  }, [patientId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);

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

  const state = !status ? "…" : status.portal_activated_at ? "active" : looksLikeEmail(status.email) ? "invited" : "off";
  const stateText = state === "active" ? `Active · set up ${when(status!.portal_activated_at!)}`
    : state === "invited" ? "Link ready · not used yet"
    : state === "off" ? "Needs an email" : "…";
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
      <PortalLink patientId={patientId} patientName={patientName} onStatus={setStatus} />
      {error && <div style={{ marginTop: 8, fontSize: 12, color: C.red }}>{error}</div>}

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
