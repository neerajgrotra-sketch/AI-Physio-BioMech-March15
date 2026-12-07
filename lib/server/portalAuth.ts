// ============================================================
// lib/server/portalAuth.ts — who is signed in, for the portal and its routes (v0.60.0)
// ============================================================
// Server only. The patient is found with the service role by `patients.user_id`
// = the signed-in user's id, so the portal never relies on table policies to
// keep one patient's data from another; every portal read filters by that id.
// ============================================================

import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getServiceClient } from "@/lib/supabase/serviceClient";

export type PortalPatient = {
  id: string; clinic_id: string; first_name: string | null; full_name: string | null;
  email: string | null; portal_activated_at: string | null;
};

/** The signed-in user (or null). */
export async function signedInUser() {
  try {
    const supabase = await createSupabaseServerClient();
    const { data } = await supabase.auth.getUser();
    return data.user ?? null;
  } catch { return null; }
}

/** The patient record of the signed-in user, or null. */
export async function portalPatient(): Promise<{ userId: string; patient: PortalPatient } | null> {
  const user = await signedInUser();
  if (!user) return null;
  const { data } = await getServiceClient()
    .from("patients")
    .select("id, clinic_id, first_name, full_name, email, portal_activated_at")
    .eq("user_id", user.id)
    .maybeSingle();
  return data ? { userId: user.id, patient: data as PortalPatient } : null;
}

/** The signed-in, active staff member's clinic, name and role, or null. */
export async function staffCaller(): Promise<{ userId: string; clinicId: string; name: string | null; role: string; admin: boolean } | null> {
  const user = await signedInUser();
  if (!user) return null;
  const db = getServiceClient();
  const [{ data: prof }, { data: pp }] = await Promise.all([
    db.from("profiles").select("role, full_name").eq("id", user.id).maybeSingle(),
    db.from("physio_profiles").select("clinic_id, active").eq("id", user.id).maybeSingle(),
  ]);
  if (!prof || !pp?.clinic_id || pp.active === false || !["physio", "clinic_admin", "super_admin"].includes(prof.role)) return null;
  return { userId: user.id, clinicId: pp.clinic_id, name: prof.full_name ?? null, role: prof.role, admin: prof.role === "clinic_admin" || prof.role === "super_admin" };
}
