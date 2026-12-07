"use client";
// ============================================================
// components/admin/ClinicSettings.tsx — the clinic's details (v0.68.0)
// ============================================================
// Name, address, contact and time zone. A clinic admin edits them (RLS: clinic_admin_update_clinic); everyone else
// sees them. Rules in lib/clinic/team.ts (checkClinic).
// ============================================================

import { useEffect, useState } from "react";
import { getSupabaseClient } from "@/lib/supabase/client";
import { C, Btn, Field, Input, Select, SectionHeader } from "@/components/admin/ui";
import { useClinic } from "@/components/admin/clinicContext";
import { COUNTRIES, addressLine, checkClinic, clinicForm, type ClinicForm } from "@/lib/clinic/team";

const ZONES = [
  "America/St_Johns", "America/Halifax", "America/Toronto", "America/Winnipeg", "America/Regina", "America/Edmonton",
  "America/Vancouver", "America/New_York", "America/Chicago", "America/Denver", "America/Los_Angeles", "Europe/London",
  "Europe/Dublin", "Asia/Kolkata", "Asia/Dubai", "Asia/Singapore", "Australia/Sydney", "Pacific/Auckland",
];

export function Page({ title, sub, children, action }: { title: string; sub?: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div style={{ maxWidth: 860 }}>
      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12, marginBottom: 20 }}>
        <div><h2 style={{ fontSize: 20, fontWeight: 700, margin: "0 0 4px" }}>{title}</h2>{sub && <p style={{ fontSize: 13, color: C.textMuted, margin: 0 }}>{sub}</p>}</div>
        {action}
      </div>
      {children}
    </div>
  );
}

export function Card({ children, style }: { children: React.ReactNode; style?: React.CSSProperties }) {
  return <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 12, padding: "18px 20px", marginBottom: 16, ...style }}>{children}</div>;
}

export default function ClinicSettings({ showToast }: { showToast: (m: string, ok?: boolean) => void }) {
  const { clinic, admin, reload, team } = useClinic();
  const [f, setF] = useState<ClinicForm>(clinicForm(clinic));
  const [saving, setSaving] = useState(false);
  useEffect(() => { setF(clinicForm(clinic)); }, [clinic]);
  const set = (k: keyof ClinicForm) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const dirty = JSON.stringify(f) !== JSON.stringify(clinicForm(clinic));

  const save = async () => {
    if (!clinic) return;
    const r = checkClinic(f);
    if ("error" in r) { showToast(r.error, false); return; }
    setSaving(true);
    const { error } = await getSupabaseClient().from("clinics").update(r.row).eq("id", clinic.id);
    setSaving(false);
    if (error) { showToast(error.message, false); return; }
    showToast("Clinic details saved."); reload();
  };

  if (!clinic) return <Page title="Clinic settings"><Card>Loading…</Card></Page>;
  const ro = !admin;
  const zones = ZONES.includes(f.timezone) ? ZONES : [f.timezone, ...ZONES];
  const field = (k: keyof ClinicForm, label: string, ph = "") => (
    <Field label={label}>{ro ? <div style={{ fontSize: 14, color: f[k] ? C.text : C.textDim, padding: "8px 0" }}>{f[k] || "—"}</div> : <Input value={f[k]} onChange={set(k)} placeholder={ph} />}</Field>
  );

  return (
    <Page title="Clinic settings" sub={ro ? "Only a clinic admin can change these." : "How your clinic appears to patients and on reports."}
      action={!ro && <Btn variant="primary" onClick={save} disabled={!dirty || saving}>{saving ? "Saving…" : "Save changes"}</Btn>}>
      <Card>
        <SectionHeader title="The clinic" />
        <div style={{ display: "grid", gap: 14 }}>
          {field("name", "Clinic name", "e.g. Bloor Street Physiotherapy")}
        </div>
      </Card>
      <Card>
        <SectionHeader title="Address" />
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 14 }}>
          <div style={{ gridColumn: "1 / -1" }}>{field("address", "Street address", "e.g. 120 Bloor St W, Suite 400")}</div>
          {field("city", "City")}
          {field("region", "Province / state")}
          {field("postal_code", "Postal code")}
          <Field label="Country">{ro ? <div style={{ fontSize: 14, padding: "8px 0" }}>{COUNTRIES.find((c) => c.code === f.country_code)?.name ?? f.country_code}</div> : (
            <Select value={f.country_code} onChange={set("country_code")}>
              {(COUNTRIES.some((c) => c.code === f.country_code) ? COUNTRIES : [{ code: f.country_code, name: f.country_code }, ...COUNTRIES]).map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
            </Select>
          )}</Field>
        </div>
        {addressLine(f) && <div style={{ fontSize: 12, color: C.textDim, marginTop: 10 }}>Shown as: {addressLine(f)}</div>}
      </Card>
      <Card>
        <SectionHeader title="Contact" />
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 14 }}>
          {field("phone", "Phone")}
          {field("email", "Email", "front@yourclinic.ca")}
          {field("website", "Website", "yourclinic.ca")}
          <Field label="Time zone" hint="Used for session times, streaks and weekly goals.">{ro ? <div style={{ fontSize: 14, padding: "8px 0" }}>{f.timezone}</div> : (
            <Select value={f.timezone} onChange={set("timezone")}>{zones.map((z) => <option key={z} value={z}>{z.replace(/_/g, " ")}</option>)}</Select>
          )}</Field>
        </div>
      </Card>
      <Card>
        <SectionHeader title="At a glance" />
        <div style={{ fontSize: 13, color: C.textMuted, lineHeight: 1.8 }}>
          {team.filter((s) => s.active).length} active team member{team.filter((s) => s.active).length === 1 ? "" : "s"} · clinic id <code style={{ fontSize: 12 }}>{clinic.id}</code>
        </div>
      </Card>
    </Page>
  );
}
