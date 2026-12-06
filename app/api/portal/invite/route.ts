// ============================================================
// POST /api/portal/invite — a patient's portal activation link (v0.60.0)
// ============================================================
// A signed-in physio of the patient's clinic asks for a link. A patient with no
// account gets an invite (Supabase makes the account), one with an account a
// fresh set-password link. The link is our own /portal/activate page carrying
// the token; it is returned for the physio to copy, text or email, and emailed
// too when an email provider is set up (lib/server/email.ts). Supabase links
// expire (about an hour by default), so the physio can make a new one any time.
// The email must not belong to a clinic account. Service role, server only.
// ============================================================

import { NextResponse } from "next/server";
import { getServiceClient } from "@/lib/supabase/serviceClient";
import { staffCaller } from "@/lib/server/portalAuth";
import { activationUrl, looksLikeEmail } from "@/lib/portal/portal";
import { sendEmail } from "@/lib/server/email";

export const dynamic = "force-dynamic";
const STAFF = ["physio", "clinic_admin", "super_admin"];

async function findUserByEmail(db: ReturnType<typeof getServiceClient>, email: string) {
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
  const staff = await staffCaller();
  if (!staff) return NextResponse.json({ error: "Sign in as clinic staff." }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const patientId = typeof body?.patientId === "string" ? body.patientId : "";
  const send = body?.send !== false;

  const db = getServiceClient();
  const { data: patient } = await db.from("patients")
    .select("id, clinic_id, first_name, full_name, email, user_id, portal_invited_at")
    .eq("id", patientId).maybeSingle();
  if (!patient || patient.clinic_id !== staff.clinicId) return NextResponse.json({ error: "Patient not found." }, { status: 404 });
  const email = (patient.email ?? "").trim().toLowerCase();
  if (!looksLikeEmail(email)) return NextResponse.json({ error: "Add the patient's email address first (Edit patient)." }, { status: 400 });

  const origin = new URL(req.url).origin;
  let userId: string | null = null;
  let tokenHash: string | null = null;
  let type: "invite" | "recovery" = "invite";
  let loginEmail = email;

  // An account already linked: a new set-password link for it.
  if (patient.user_id) {
    const { data: u } = await db.auth.admin.getUserById(patient.user_id);
    if (u?.user?.email) { userId = u.user.id; loginEmail = u.user.email; }
  }
  if (!userId) {
    const meta = { role: "patient", full_name: patient.full_name ?? patient.first_name ?? "" };
    const inv = await db.auth.admin.generateLink({ type: "invite", email, options: { data: meta } });
    if (!inv.error && inv.data?.user && inv.data.properties?.hashed_token) {
      userId = inv.data.user.id;
      tokenHash = inv.data.properties.hashed_token;
    } else {
      // The email has an account already: allowed only if it isn't clinic staff or another patient.
      const existing = await findUserByEmail(db, email);
      if (!existing) return NextResponse.json({ error: inv.error?.message ?? "Couldn't make the link." }, { status: 500 });
      const [{ data: prof }, { data: other }] = await Promise.all([
        db.from("profiles").select("role").eq("id", existing.id).maybeSingle(),
        db.from("patients").select("id").eq("user_id", existing.id).neq("id", patient.id).maybeSingle(),
      ]);
      if (prof && STAFF.includes(prof.role)) return NextResponse.json({ error: "That email belongs to a clinic account. Use the patient's own email." }, { status: 409 });
      if (other) return NextResponse.json({ error: "That email is already linked to another patient." }, { status: 409 });
      userId = existing.id;
    }
  }
  if (!tokenHash) {
    type = "recovery";
    const rec = await db.auth.admin.generateLink({ type: "recovery", email: loginEmail });
    if (rec.error || !rec.data?.properties?.hashed_token) return NextResponse.json({ error: rec.error?.message ?? "Couldn't make the link." }, { status: 500 });
    tokenHash = rec.data.properties.hashed_token;
  }

  // The account is a patient's, whatever the sign-up trigger did.
  await db.from("profiles").upsert({ id: userId, role: "patient", full_name: patient.full_name ?? null }, { onConflict: "id" });
  await db.from("physio_profiles").delete().eq("id", userId!);
  const first = !patient.portal_invited_at;
  const { error: linkErr } = await db.from("patients")
    .update({ user_id: userId, portal_invited_at: new Date().toISOString() }).eq("id", patient.id);
  if (linkErr) return NextResponse.json({ error: linkErr.message }, { status: 500 });
  if (first) {
    await db.from("patient_notifications").insert({
      patient_id: patient.id, clinic_id: patient.clinic_id, kind: "portal_welcome",
      title: "Welcome to your Rehably portal",
      body: "Your exercises, your progress and notes from your physio are all here.",
    });
  }

  const url = activationUrl(origin, tokenHash, type);
  const name = patient.first_name || patient.full_name || "there";
  const emailed = send
    ? await sendEmail(loginEmail, "Your Rehably exercise portal",
        `Hi ${name},\n\n${staff.name ?? "Your physio"} has set up your Rehably portal, where you can start your exercises and see your progress.\n\nOpen this link to set your password (it works once and expires soon):\n${url}\n\nAfterwards, sign in any time at ${origin}/portal/login with ${loginEmail}.\n`)
    : "off";

  return NextResponse.json({ url, email: loginEmail, kind: type, emailed });
}
