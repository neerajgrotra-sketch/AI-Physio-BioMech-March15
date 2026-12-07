"use client";
// ============================================================
// components/admin/clinicContext.tsx — who is signed in, their clinic and its team, for the clinic portal (v0.68.0)
// ============================================================
// Loaded once by app/admin/page.tsx with the physio's own client (RLS keeps it to their clinic) and shared with the
// side menu, Clinic settings, Team, My account, Billing, the patient list's filter and each patient's care team.
// ============================================================

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { getSupabaseClient } from "@/lib/supabase/client";
import { isAdminRole, staffName, type CareLink, type ClinicRow, type StaffRow } from "@/lib/clinic/team";

export type Me = StaffRow & { clinic_id: string | null };
export type ClinicData = {
  me: Me | null; clinic: (ClinicRow & { id: string }) | null; team: StaffRow[]; links: CareLink[];
  admin: boolean; names: Record<string, string>; loading: boolean;
  reload: () => Promise<void>; reloadLinks: () => Promise<void>;
};

const Ctx = createContext<ClinicData | null>(null);

const toStaff = (r: any): StaffRow & { clinic_id: string | null } => {
  const p = Array.isArray(r.profiles) ? r.profiles[0] : r.profiles;
  return {
    id: r.id, clinic_id: r.clinic_id ?? null, full_name: p?.full_name ?? null, role: p?.role ?? "physio", title: r.title ?? null,
    email: r.email ?? null, phone: r.phone ?? null, active: r.active !== false, invited_at: r.invited_at ?? null, joined_at: r.joined_at ?? null,
  };
};
const STAFF_SELECT = "id, clinic_id, title, email, phone, active, invited_at, joined_at, profiles(full_name, role)";

export function ClinicProvider({ children }: { children: React.ReactNode }) {
  const supabase = getSupabaseClient();
  const [me, setMe] = useState<Me | null>(null);
  const [clinic, setClinic] = useState<ClinicData["clinic"]>(null);
  const [team, setTeam] = useState<StaffRow[]>([]);
  const [links, setLinks] = useState<CareLink[]>([]);
  const [loading, setLoading] = useState(true);

  const reloadLinks = useCallback(async () => {
    const { data } = await supabase.from("patient_physios").select("patient_id, physio_id, is_primary");
    setLinks(((data ?? []) as any[]).map((l) => ({ patient_id: l.patient_id, physio_id: l.physio_id, is_primary: !!l.is_primary })));
  }, [supabase]);

  const reload = useCallback(async () => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { setLoading(false); return; }
    const { data: mine } = await supabase.from("physio_profiles").select(STAFF_SELECT).eq("id", user.id).maybeSingle();
    const self = mine ? toStaff(mine) : null;
    setMe(self);
    if (self?.clinic_id) {
      const [{ data: c }, { data: t }] = await Promise.all([
        supabase.from("clinics").select("*").eq("id", self.clinic_id).maybeSingle(),
        supabase.from("physio_profiles").select(STAFF_SELECT).eq("clinic_id", self.clinic_id),
      ]);
      setClinic((c as any) ?? null);
      setTeam(((t ?? []) as any[]).map(toStaff));
    }
    await reloadLinks();
    setLoading(false);
  }, [supabase, reloadLinks]);

  useEffect(() => { reload(); }, [reload]);

  const value = useMemo<ClinicData>(() => ({
    me, clinic, team, links, loading, reload, reloadLinks,
    admin: isAdminRole(me?.role),
    names: Object.fromEntries(team.map((s) => [s.id, staffName(s)])),
  }), [me, clinic, team, links, loading, reload, reloadLinks]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useClinic(): ClinicData {
  const v = useContext(Ctx);
  if (!v) throw new Error("useClinic outside ClinicProvider");
  return v;
}

/** POST JSON to one of our routes; returns the answer or throws its error message. */
export async function postJson<T = any>(url: string, body: unknown): Promise<T> {
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error ?? "Something went wrong.");
  return j as T;
}
