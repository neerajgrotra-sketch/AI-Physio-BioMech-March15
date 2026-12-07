// ============================================================
// lib/clinic/team.ts — the clinic, its team and each patient's care team (v0.68.0, pure)
// ============================================================
// The owner: clinic settings (name, address…), the clinic's physios and doctors, and patients linked to one or more
// of them. Rules only; the screens are components/admin/{ClinicSettings,TeamTab,CareTeamPanel,AccountTab}.tsx and
// the writes that need the service role are app/api/clinic/*.
// ============================================================

import { looksLikeEmail } from "@/lib/portal/portal";

export type StaffRole = "physio" | "clinic_admin";
export const ROLE_WORDS: Record<StaffRole, string> = { physio: "Clinician", clinic_admin: "Clinic admin" };
export const ROLE_HELP: Record<StaffRole, string> = {
  physio: "Sees the clinic's patients, assigns protocols, reviews sessions.",
  clinic_admin: "Everything a clinician does, plus the clinic's settings, the team and billing.",
};
export const STAFF_TITLES = [
  "Physiotherapist", "Physiotherapist assistant", "Doctor", "Kinesiologist", "Occupational therapist",
  "Chiropractor", "Nurse", "Front desk", "Other",
] as const;

/** How long a staff invite link works. */
export const INVITE_DAYS = 14;

export type StaffRow = {
  id: string; full_name: string | null; role: string; title: string | null; email: string | null; phone: string | null;
  active: boolean; invited_at: string | null; joined_at: string | null;
};
export type StaffState = "active" | "invited" | "inactive";

export const staffState = (s: Pick<StaffRow, "active" | "joined_at">): StaffState =>
  !s.active ? "inactive" : s.joined_at ? "active" : "invited";

export const isAdminRole = (role: string | null | undefined) => role === "clinic_admin" || role === "super_admin";

export const staffName = (s: Pick<StaffRow, "full_name" | "email">) => s.full_name?.trim() || s.email || "Unnamed";

/** "Dr" style short name for chips: the first name, or the email's local part. */
export const shortName = (s: Pick<StaffRow, "full_name" | "email">) =>
  (s.full_name?.trim().split(/\s+/)[0]) || (s.email?.split("@")[0] ?? "?");

export const initialsOf = (name: string | null | undefined) =>
  (name ?? "").trim().split(/\s+/).filter(Boolean).map((w) => w[0]).join("").toUpperCase().slice(0, 2) || "?";

/** Sorted for the team list: active, then invited, then inactive; admins first; by name. */
export function sortStaff<T extends StaffRow>(rows: T[]): T[] {
  const rank: Record<StaffState, number> = { active: 0, invited: 1, inactive: 2 };
  return [...rows].sort((a, b) =>
    rank[staffState(a)] - rank[staffState(b)]
    || Number(isAdminRole(b.role)) - Number(isAdminRole(a.role))
    || staffName(a).localeCompare(staffName(b)));
}

// ─── The clinic ───────────────────────────────────────────────────────────────

export type ClinicForm = {
  name: string; address: string; city: string; region: string; postal_code: string; country_code: string;
  phone: string; email: string; website: string; timezone: string;
};
export type ClinicRow = { [K in keyof ClinicForm]?: string | null } & { id?: string };

export const clinicForm = (c: ClinicRow | null | undefined): ClinicForm => ({
  name: c?.name ?? "", address: c?.address ?? "", city: c?.city ?? "", region: c?.region ?? "",
  postal_code: c?.postal_code ?? "", country_code: c?.country_code ?? "CA", phone: c?.phone ?? "",
  email: c?.email ?? "", website: c?.website ?? "", timezone: c?.timezone ?? "America/Toronto",
});

export const COUNTRIES: { code: string; name: string }[] = [
  { code: "CA", name: "Canada" }, { code: "US", name: "United States" }, { code: "GB", name: "United Kingdom" },
  { code: "IE", name: "Ireland" }, { code: "AU", name: "Australia" }, { code: "NZ", name: "New Zealand" },
  { code: "IN", name: "India" }, { code: "AE", name: "United Arab Emirates" }, { code: "SG", name: "Singapore" },
];

/** A timezone the browser and the server both know. */
export function validTimezone(tz: string): boolean {
  try { new Intl.DateTimeFormat("en", { timeZone: tz }); return !!tz; } catch { return false; }
}

const MAX_FIELD = 200;
const clip = (s: string, n = MAX_FIELD) => s.trim().replace(/\s+/g, " ").slice(0, n);

/** The row to save, or what's wrong. */
export function checkClinic(f: ClinicForm): { row: Record<string, string | null> } | { error: string } {
  const name = clip(f.name, 120);
  if (!name) return { error: "The clinic needs a name." };
  const email = clip(f.email).toLowerCase();
  if (email && !looksLikeEmail(email)) return { error: "The clinic email doesn't look right." };
  let website = clip(f.website);
  if (website && !/^https?:\/\//i.test(website)) website = `https://${website}`;
  if (website) { try { new URL(website); } catch { return { error: "The website doesn't look right." }; } }
  if (!validTimezone(f.timezone)) return { error: "Choose the clinic's time zone." };
  const country = clip(f.country_code, 2).toUpperCase();
  if (!/^[A-Z]{2}$/.test(country)) return { error: "Choose the clinic's country." };
  const v = (s: string) => clip(s) || null;
  return {
    row: {
      name, address: v(f.address), city: v(f.city), region: v(f.region), postal_code: v(f.postal_code.toUpperCase()),
      country_code: country, phone: v(f.phone), email: email || null, website: website || null, timezone: f.timezone,
    },
  };
}

/** One line for headers and letters: "12 King St W, Toronto, ON M5H 1A1". */
export function addressLine(c: ClinicRow | null | undefined): string {
  if (!c) return "";
  const cityLine = [c.city, [c.region, c.postal_code].filter(Boolean).join(" ")].filter(Boolean).join(", ");
  return [c.address, cityLine].filter(Boolean).join(", ");
}

// ─── Inviting and changing staff ──────────────────────────────────────────────

export type InviteForm = { full_name: string; email: string; role: StaffRole; title: string };

export function checkInvite(f: InviteForm): { row: InviteForm } | { error: string } {
  const full_name = clip(f.full_name, 120);
  const email = clip(f.email).toLowerCase();
  if (!full_name) return { error: "Add their name." };
  if (!looksLikeEmail(email)) return { error: "Add their work email." };
  if (f.role !== "physio" && f.role !== "clinic_admin") return { error: "Choose a role." };
  const title = clip(f.title, 60);
  return { row: { full_name, email, role: f.role, title } };
}

/**
 * Whether a change to a staff member leaves the clinic with an active admin. `change` is what is about to change:
 * a new role, or deactivating. Returns the reason it can't, or null.
 */
export function adminGuard(team: Pick<StaffRow, "id" | "role" | "active">[], id: string, change: { role?: string; active?: boolean }): string | null {
  const after = team.map((s) => s.id !== id ? s : { ...s, role: change.role ?? s.role, active: change.active ?? s.active });
  if (!after.some((s) => s.active && isAdminRole(s.role))) return "The clinic must keep at least one active clinic admin. Make someone else an admin first.";
  return null;
}

// ─── Care teams ───────────────────────────────────────────────────────────────

export type CareLink = { patient_id: string; physio_id: string; is_primary: boolean };

/** A patient's care team, the primary first. */
export function careTeamOf(links: CareLink[], patientId: string): CareLink[] {
  return links.filter((l) => l.patient_id === patientId).sort((a, b) => Number(b.is_primary) - Number(a.is_primary));
}

/** "Priya (primary), Sam" or "No physio assigned". */
export function careTeamLine(links: CareLink[], patientId: string, names: Record<string, string>): string {
  const team = careTeamOf(links, patientId);
  if (!team.length) return "No physio assigned";
  return team.map((l) => `${names[l.physio_id] ?? "Former staff"}${l.is_primary && team.length > 1 ? " (primary)" : ""}`).join(", ");
}

export type PatientFilter = "all" | "mine" | "none" | { physio: string };

export function filterPatients<T extends { id: string }>(patients: T[], links: CareLink[], filter: PatientFilter, me: string | null): T[] {
  if (filter === "all") return patients;
  const has = (pid: string, physio: string) => links.some((l) => l.patient_id === pid && l.physio_id === physio);
  if (filter === "none") return patients.filter((p) => !links.some((l) => l.patient_id === p.id));
  const who = filter === "mine" ? me : filter.physio;
  return who ? patients.filter((p) => has(p.id, who)) : [];
}

/** How many patients each staff member looks after. */
export function caseloads(links: CareLink[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const l of links) out[l.physio_id] = (out[l.physio_id] ?? 0) + 1;
  return out;
}

// ─── Account ──────────────────────────────────────────────────────────────────

export function checkAccount(f: { full_name: string; title: string; phone: string }): { row: { full_name: string; title: string | null; phone: string | null } } | { error: string } {
  const full_name = clip(f.full_name, 120);
  if (!full_name) return { error: "Add your name." };
  return { row: { full_name, title: clip(f.title, 60) || null, phone: clip(f.phone, 40) || null } };
}

export function checkPassword(p: string, again: string): string | null {
  if (p.length < 8) return "Please use at least 8 characters.";
  if (p !== again) return "The two passwords don't match.";
  return null;
}
