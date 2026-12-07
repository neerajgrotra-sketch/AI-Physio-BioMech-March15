"use client";
// ============================================================
// components/admin/AccountTab.tsx — my account (v0.68.0)
// ============================================================
// Your name, title and phone (app/api/account), your sign-in email (shown; changing it is for later), your password
// (supabase.auth.updateUser), your role and clinic, and signing out.
// ============================================================

import { useEffect, useState } from "react";
import { getSupabaseClient } from "@/lib/supabase/client";
import { C, Btn, Field, Input, Select, SectionHeader } from "@/components/admin/ui";
import { postJson, useClinic } from "@/components/admin/clinicContext";
import { Card, Page } from "@/components/admin/ClinicSettings";
import { ROLE_WORDS, STAFF_TITLES, checkPassword, isAdminRole } from "@/lib/clinic/team";

export default function AccountTab({ showToast, onSignOut }: { showToast: (m: string, ok?: boolean) => void; onSignOut: () => void }) {
  const { me, clinic, reload } = useClinic();
  const [f, setF] = useState({ full_name: "", title: "", phone: "" });
  const [pw, setPw] = useState({ a: "", b: "" });
  const [busy, setBusy] = useState<"" | "profile" | "password">("");
  useEffect(() => { if (me) setF({ full_name: me.full_name ?? "", title: me.title ?? "", phone: me.phone ?? "" }); }, [me]);
  if (!me) return <Page title="My account"><Card>Loading…</Card></Page>;
  const dirty = f.full_name !== (me.full_name ?? "") || f.title !== (me.title ?? "") || f.phone !== (me.phone ?? "");
  const titles = !f.title || (STAFF_TITLES as readonly string[]).includes(f.title) ? STAFF_TITLES : [f.title, ...STAFF_TITLES];

  const saveProfile = async () => {
    setBusy("profile");
    try { await postJson("/api/account", f); showToast("Saved."); await reload(); }
    catch (e) { showToast(e instanceof Error ? e.message : "Failed.", false); }
    finally { setBusy(""); }
  };
  const savePassword = async () => {
    const bad = checkPassword(pw.a, pw.b);
    if (bad) { showToast(bad, false); return; }
    setBusy("password");
    const { error } = await getSupabaseClient().auth.updateUser({ password: pw.a });
    setBusy("");
    if (error) { showToast(error.message, false); return; }
    setPw({ a: "", b: "" }); showToast("Password changed.");
  };

  return (
    <Page title="My account" sub={`${isAdminRole(me.role) ? ROLE_WORDS.clinic_admin : ROLE_WORDS.physio} at ${clinic?.name ?? "your clinic"}`}>
      <Card>
        <SectionHeader title="Profile" action={<Btn small variant="primary" onClick={saveProfile} disabled={!dirty || busy === "profile"}>{busy === "profile" ? "Saving…" : "Save"}</Btn>} />
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 14 }}>
          <Field label="Name" hint="Patients see this name (for example on notes and goals)."><Input value={f.full_name} onChange={(v) => setF({ ...f, full_name: v })} /></Field>
          <Field label="Title"><Select value={f.title} onChange={(v) => setF({ ...f, title: v })}><option value="">—</option>{titles.map((t) => <option key={t}>{t}</option>)}</Select></Field>
          <Field label="Phone"><Input value={f.phone} onChange={(v) => setF({ ...f, phone: v })} /></Field>
        </div>
      </Card>
      <Card>
        <SectionHeader title="Sign-in" />
        <div style={{ fontSize: 13, color: C.textMuted, marginBottom: 14 }}>You sign in with <strong style={{ color: C.text }}>{me.email ?? "your email"}</strong>. To change it, ask your clinic admin (coming soon here).</div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 14, alignItems: "end" }}>
          <Field label="New password"><Input type="password" value={pw.a} onChange={(v) => setPw({ ...pw, a: v })} /></Field>
          <Field label="Type it again"><Input type="password" value={pw.b} onChange={(v) => setPw({ ...pw, b: v })} /></Field>
          <Btn onClick={savePassword} disabled={!pw.a || busy === "password"}>{busy === "password" ? "Changing…" : "Change password"}</Btn>
        </div>
      </Card>
      <Card>
        <SectionHeader title="Session" />
        <Btn variant="danger" onClick={onSignOut}>Sign out</Btn>
      </Card>
    </Page>
  );
}
