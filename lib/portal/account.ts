// ============================================================
// lib/portal/account.ts — the patient's Account and Billing pages (v0.106.0, the owner's request)
// ============================================================
// Pure. What a patient may change about themselves (their phone; the name and the sign-in email stay with the
// physio and the sign-in), the clinic's contact lines, and what Billing says while there are no payments.
// ============================================================

export type PortalClinic = {
  name: string | null; phone: string | null; email: string | null; website: string | null;
  address: string | null; city: string | null; region: string | null; postal_code: string | null;
}

export type PortalAccount = {
  fullName: string; email: string | null; phone: string | null;
  physio: string | null; joinedAt: string | null; clinic: PortalClinic | null;
}

const PHONE_OK = /^[+()\d][\d\s().+-]*$/;

/** A phone the patient typed: trimmed, at most 30 characters, digits and + ( ) - . and spaces, at least 7 digits. Empty clears it. */
export function checkPortalPhone(raw: unknown): { phone: string | null } | { error: string } {
  const s = String(raw ?? "").trim().replace(/\s+/g, " ");
  if (!s) return { phone: null };
  if (s.length > 30 || !PHONE_OK.test(s)) return { error: "That phone number doesn't look right." };
  if ((s.match(/\d/g) ?? []).length < 7) return { error: "That phone number looks too short." };
  return { phone: s };
}

/** The clinic's address on one line, or null. */
export function clinicAddress(c: PortalClinic | null): string | null {
  if (!c) return null;
  const parts = [c.address, c.city, [c.region, c.postal_code].filter(Boolean).join(" ")].map((p) => (p ?? "").trim()).filter(Boolean);
  return parts.length ? parts.join(", ") : null;
}

/** A website as a link (https:// added when missing), or null. */
export function websiteUrl(w: string | null | undefined): string | null {
  const s = (w ?? "").trim();
  if (!s) return null;
  return /^https?:\/\//i.test(s) ? s : `https://${s}`;
}

/** What Billing says: no payments are taken in the app; fees, if any, are between the patient and the clinic. */
export function billingLines(clinicName: string | null): string[] {
  const clinic = clinicName?.trim() || "your clinic";
  return [
    `Your exercise sessions are set up for you by ${clinic}.`,
    "Nothing is charged to you here: there are no payments, cards or subscriptions in this portal.",
    `If you have a question about fees or insurance for your care, please ask ${clinic} directly.`,
  ];
}
