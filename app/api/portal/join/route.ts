// ============================================================
// POST /api/portal/join — a patient sets their password from their portal link (v0.62.0)
// ============================================================
// { token, password }. The token (patients.portal_token, not expired) names the
// patient. Their account is made (email confirmed, role patient) or, if they have
// one, given the new password; it must not be a clinic account or another
// patient's. Then the patient is linked and marked active, and the token cleared,
// so the link works once. The page then signs in with the email and password.
// Service role, server only.
// ============================================================

import { NextResponse } from "next/server";
import { getServiceClient } from "@/lib/supabase/serviceClient";
import { isPortalToken, linkState, looksLikeEmail } from "@/lib/portal/portal";

export const dynamic = "force-dynamic";
const STAFF = ["physio", "clinic_admin", "super_admin"];
const MIN_PASSWORD = 8;

type Db = ReturnType<typeof getServiceClient>;

async function findUserByEmail(db: Db, email: string) {
  for (let page = 1; page <= 20; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 1000 });
    if (error || !data?.users?.length) return null;
    const u = data.users.find((x) => x.email?.toLowerCase() === email);
    if (u) return u;
    if (data.users.length < 1000) return null;
  }
  return null;
}

export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const token = body?.token;
  const password = typeof body?.password === "string" ? body.password : "";
  if (!isPortalToken(token)) return NextResponse.json({ error: "This link isn't right. Ask your physio for a new one." }, { status: 400 });
  if (password.length < MIN_PASSWORD) return NextResponse.json({ error: `Please use at least ${MIN_PASSWORD} characters.` }, { status: 400 });

  const db = getServiceClient();
  const { data: patient } = await db.from("patients")
    .select("id, clinic_id, first_name, full_name, email, user_id, portal_token, portal_token_expires_at, portal_activated_at, portal_invited_at")
    .eq("portal_token", token).maybeSingle();
  const state = patient ? linkState(patient) : "used";
  if (!patient || (state !== "ready" && state !== "reset")) {
    return NextResponse.json({ error: "This link has expired or was already used. Ask your physio for a new one." }, { status: 410 });
  }
  const email = (patient.email ?? "").trim().toLowerCase();
  if (!looksLikeEmail(email)) return NextResponse.json({ error: "Your physio needs to add your email first." }, { status: 400 });

  // Whose account: the one already linked, else one with this email (if allowed), else a new one.
  let userId: string | null = null;
  if (patient.user_id) {
    const { data } = await db.auth.admin.getUserById(patient.user_id);
    if (data?.user) userId = data.user.id;
  }
  if (!userId) {
    const existing = await findUserByEmail(db, email);
    if (existing) {
      const [{ data: prof }, { data: other }] = await Promise.all([
        db.from("profiles").select("role").eq("id", existing.id).maybeSingle(),
        db.from("patients").select("id").eq("user_id", existing.id).neq("id", patient.id).maybeSingle(),
      ]);
      if (prof && STAFF.includes(prof.role)) return NextResponse.json({ error: "This email belongs to a clinic account. Ask your physio to use your own email." }, { status: 409 });
      if (other) return NextResponse.json({ error: "This email is already used by another patient. Ask your physio." }, { status: 409 });
      userId = existing.id;
    }
  }
  if (userId) {
    const { data: u } = await db.auth.admin.getUserById(userId);
    const change: { password: string; email_confirm: boolean; email?: string } = { password, email_confirm: true };
    if (u?.user?.email?.toLowerCase() !== email) change.email = email;
    const { error } = await db.auth.admin.updateUserById(userId, change);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  } else {
    const { data, error } = await db.auth.admin.createUser({
      email, password, email_confirm: true,
      user_metadata: { role: "patient", full_name: patient.full_name ?? patient.first_name ?? "" },
    });
    if (error || !data?.user) return NextResponse.json({ error: error?.message ?? "Couldn't set up your account." }, { status: 500 });
    userId = data.user.id;
  }

  // The account is a patient's, whatever the sign-up trigger did.
  await db.from("profiles").upsert({ id: userId, role: "patient", full_name: patient.full_name ?? null }, { onConflict: "id" });
  await db.from("physio_profiles").delete().eq("id", userId);
  const now = new Date().toISOString();
  const first = !patient.portal_activated_at;
  const { error: linkErr } = await db.from("patients").update({
    user_id: userId, portal_token: null, portal_token_expires_at: null,
    portal_activated_at: patient.portal_activated_at ?? now, portal_invited_at: patient.portal_invited_at ?? now,
  }).eq("id", patient.id);
  if (linkErr) return NextResponse.json({ error: linkErr.message }, { status: 500 });
  if (first) {
    await db.from("patient_notifications").insert({
      patient_id: patient.id, clinic_id: patient.clinic_id, kind: "portal_welcome",
      title: "Welcome to your Rehably portal",
      body: "Your exercises, your progress and notes from your physio are all here.",
    });
  }
  return NextResponse.json({ ok: true, email });
}
