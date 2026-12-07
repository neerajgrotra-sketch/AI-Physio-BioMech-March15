"use client";
// ============================================================
// components/admin/TeamTab.tsx — the clinic's physios, doctors and other staff (v0.68.0)
// ============================================================
// Everyone sees the team (name, title, role, how many patients each looks after). A clinic admin invites people
// (a /join/<token> link to copy or email, app/api/clinic/staff), changes their role and title, makes a new link for
// someone who hasn't joined, and deactivates or reactivates accounts. The clinic always keeps an active admin.
// ============================================================

import { useState } from "react";
import { C, Badge, Btn, Field, Input, Select } from "@/components/admin/ui";
import { BRAND } from "@/components/brand/brand";
import { postJson, useClinic } from "@/components/admin/clinicContext";
import { Card, Page } from "@/components/admin/ClinicSettings";
import {
  ROLE_HELP, ROLE_WORDS, STAFF_TITLES, caseloads, initialsOf, isAdminRole, sortStaff, staffName, staffState,
  type StaffRole, type StaffRow,
} from "@/lib/clinic/team";

function LinkBox({ url, email, emailed, onClose }: { url: string; email: string | null; emailed?: string; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <Card style={{ background: C.blueDim, borderColor: C.blue + "40" }}>
      <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 6 }}>Invite link{email ? ` for ${email}` : ""}</div>
      <div style={{ fontSize: 12, color: C.textMuted, marginBottom: 8 }}>
        {emailed === "sent" ? "Emailed to them. You can also copy it and send it yourself." : "Copy it and send it to them (email or text). It works once, for 14 days."}
      </div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" as const }}>
        <input readOnly value={url} onFocus={(e) => e.target.select()} style={{ flex: "1 1 280px", fontSize: 12, padding: "7px 10px", border: `1px solid ${C.border}`, borderRadius: 6, fontFamily: "ui-monospace, monospace", background: C.surface, color: C.text }} />
        <Btn small variant="primary" onClick={() => { navigator.clipboard?.writeText(url); setCopied(true); }}>{copied ? "✓ Copied" : "Copy"}</Btn>
        {email && <a href={`mailto:${email}?subject=${encodeURIComponent("Join our clinic on Rehably")}&body=${encodeURIComponent(`Open this link to choose your password:\n${url}`)}`} style={{ fontSize: 12, alignSelf: "center", color: C.blue }}>Open in email</a>}
        <Btn small onClick={onClose}>Done</Btn>
      </div>
    </Card>
  );
}

function InviteForm({ onDone, onCancel, showToast }: { onDone: (r: { url: string; email: string; emailed: string }) => void; onCancel: () => void; showToast: (m: string, ok?: boolean) => void }) {
  const [f, setF] = useState({ full_name: "", email: "", role: "physio" as StaffRole, title: "Physiotherapist" });
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try { onDone(await postJson("/api/clinic/staff", { action: "invite", ...f })); }
    catch (e) { showToast(e instanceof Error ? e.message : "Failed.", false); }
    finally { setBusy(false); }
  };
  return (
    <Card>
      <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 12 }}>Add a team member</div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 14 }}>
        <Field label="Name"><Input value={f.full_name} onChange={(v) => setF({ ...f, full_name: v })} placeholder="e.g. Dr Priya Shah" /></Field>
        <Field label="Work email"><Input value={f.email} onChange={(v) => setF({ ...f, email: v })} type="email" /></Field>
        <Field label="Title"><Select value={f.title} onChange={(v) => setF({ ...f, title: v })}>{STAFF_TITLES.map((t) => <option key={t}>{t}</option>)}</Select></Field>
        <Field label="Role" hint={ROLE_HELP[f.role]}><Select value={f.role} onChange={(v) => setF({ ...f, role: v as StaffRole })}>{(["physio", "clinic_admin"] as StaffRole[]).map((r) => <option key={r} value={r}>{ROLE_WORDS[r]}</option>)}</Select></Field>
      </div>
      <div style={{ display: "flex", gap: 8, marginTop: 14 }}>
        <Btn variant="primary" onClick={go} disabled={busy}>{busy ? "Adding…" : "Add and make an invite link"}</Btn>
        <Btn onClick={onCancel}>Cancel</Btn>
      </div>
    </Card>
  );
}

function Row({ s, me, admin, load, act }: { s: StaffRow; me: string | null; admin: boolean; load: number; act: (body: Record<string, unknown>, msg: string) => Promise<any> }) {
  const st = staffState(s);
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(s.title ?? "");
  const [role, setRole] = useState<StaffRole>(isAdminRole(s.role) ? "clinic_admin" : "physio");
  const name = staffName(s);
  return (
    <div style={{ padding: "14px 0", borderTop: `1px solid ${C.border}`, opacity: st === "inactive" ? 0.6 : 1 }}>
      <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" as const }}>
        <div style={{ width: 38, height: 38, borderRadius: "50%", background: st === "inactive" ? C.textDim : BRAND.grad, color: "#fff", fontSize: 13, fontWeight: 700, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>{initialsOf(name)}</div>
        <div style={{ flex: "1 1 220px", minWidth: 0 }}>
          <div style={{ fontSize: 14, fontWeight: 700 }}>{name}{s.id === me && <span style={{ fontWeight: 400, color: C.textMuted }}> (you)</span>}</div>
          <div style={{ fontSize: 12, color: C.textMuted }}>{[s.title, s.email].filter(Boolean).join(" · ")}</div>
        </div>
        <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" as const }}>
          {isAdminRole(s.role) && <Badge label="Admin" color={C.purple} />}
          {st === "invited" && <Badge label="Invited" color={C.orange} />}
          {st === "inactive" && <Badge label="Deactivated" color={C.textMuted} />}
          <span style={{ fontSize: 12, color: C.textMuted, minWidth: 80, textAlign: "right" as const }}>{load} patient{load === 1 ? "" : "s"}</span>
          {admin && !editing && <Btn small onClick={() => setEditing(true)}>Manage</Btn>}
        </div>
      </div>
      {admin && editing && (
        <div style={{ marginTop: 12, marginLeft: 50, display: "grid", gap: 12 }}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 12 }}>
            <Field label="Title"><Select value={title} onChange={setTitle}><option value="">—</option>{(!title || (STAFF_TITLES as readonly string[]).includes(title) ? STAFF_TITLES : [title, ...STAFF_TITLES]).map((t) => <option key={t}>{t}</option>)}</Select></Field>
            <Field label="Role" hint={ROLE_HELP[role]}><Select value={role} onChange={(v) => setRole(v as StaffRole)}>{(["physio", "clinic_admin"] as StaffRole[]).map((r) => <option key={r} value={r}>{ROLE_WORDS[r]}</option>)}</Select></Field>
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" as const }}>
            <Btn small variant="primary" onClick={async () => { if (await act({ action: "update", id: s.id, title, role }, "Saved.")) setEditing(false); }}>Save</Btn>
            {st === "invited" && <Btn small onClick={() => act({ action: "link", id: s.id }, "New invite link made.")}>New invite link</Btn>}
            {s.id !== me && (st === "inactive"
              ? <Btn small variant="success" onClick={() => act({ action: "update", id: s.id, active: true }, `${name} can sign in again.`)}>Reactivate</Btn>
              : <Btn small variant="danger" onClick={() => { if (confirm(`Deactivate ${name}? They won't be able to sign in. Their patients, sessions and notes stay.`)) act({ action: "update", id: s.id, active: false }, `${name} deactivated.`); }}>Deactivate</Btn>)}
            <Btn small onClick={() => setEditing(false)}>Cancel</Btn>
          </div>
        </div>
      )}
    </div>
  );
}

export default function TeamTab({ showToast }: { showToast: (m: string, ok?: boolean) => void }) {
  const { team, me, admin, links, reload } = useClinic();
  const [adding, setAdding] = useState(false);
  const [link, setLink] = useState<{ url: string; email: string | null; emailed?: string } | null>(null);
  const loads = caseloads(links);
  const act = async (body: Record<string, unknown>, msg: string) => {
    try {
      const r = await postJson("/api/clinic/staff", body);
      if (r.url) setLink({ url: r.url, email: r.email ?? null, emailed: r.emailed });
      showToast(msg); await reload(); return true;
    } catch (e) { showToast(e instanceof Error ? e.message : "Failed.", false); return false; }
  };
  const rows = sortStaff(team);
  const active = rows.filter((s) => s.active).length;
  return (
    <Page title="Team" sub={`${active} active · physiotherapists, doctors and staff who use Rehably at your clinic`}
      action={admin && !adding && <Btn variant="primary" onClick={() => { setAdding(true); setLink(null); }}>+ Add team member</Btn>}>
      {link && <LinkBox {...link} onClose={() => setLink(null)} />}
      {adding && <InviteForm showToast={showToast} onCancel={() => setAdding(false)} onDone={async (r) => { setAdding(false); setLink(r); showToast("Added. Send them the link."); await reload(); }} />}
      <Card>
        {rows.length === 0 ? <div style={{ fontSize: 13, color: C.textMuted }}>Loading…</div> : rows.map((s) => <Row key={s.id} s={s} me={me?.id ?? null} admin={admin} load={loads[s.id] ?? 0} act={act} />)}
      </Card>
      {!admin && <div style={{ fontSize: 12, color: C.textDim }}>Only a clinic admin can add or change team members.</div>}
    </Page>
  );
}
