// ============================================================
// POST /api/portal/invite — make a patient a new portal link, or email the one they have (v0.62.0)
// ============================================================
// Every patient with an email has their own link (patients.portal_token, made by
// a database trigger when the email is saved; /portal/join/<token>). A signed-in
// staff member of the patient's clinic can:
//   { patientId, renew: true }  replace it (the old one stops working; also for a
//                               patient whose portal is active and who forgot
//                               their password), valid PORTAL_LINK_DAYS days;
//   { patientId, send: true }   email it, when an email provider is set up.
// v0.60.0 made Supabase one-time links here, which expired within the hour.
// Service role, server only.
// ============================================================

import { NextResponse } from "next/server";
import { getServiceClient } from "@/lib/supabase/serviceClient";
import { staffCaller } from "@/lib/server/portalAuth";
import { PORTAL_LINK_DAYS, joinUrl, linkState, looksLikeEmail, newPortalToken } from "@/lib/portal/portal";
import { sendEmail } from "@/lib/server/email";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const staff = await staffCaller();
  if (!staff) return NextResponse.json({ error: "Sign in as clinic staff." }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const patientId = typeof body?.patientId === "string" ? body.patientId : "";

  const db = getServiceClient();
  const { data: patient } = await db.from("patients")
    .select("id, clinic_id, first_name, full_name, email, portal_token, portal_token_expires_at, portal_activated_at, portal_invited_at")
    .eq("id", patientId).maybeSingle();
  if (!patient || patient.clinic_id !== staff.clinicId) return NextResponse.json({ error: "Patient not found." }, { status: 404 });
  const email = (patient.email ?? "").trim().toLowerCase();
  if (!looksLikeEmail(email)) return NextResponse.json({ error: "Add the patient's email address first (Edit)." }, { status: 400 });

  let token = patient.portal_token as string | null;
  const state = linkState(patient);
  const update: Record<string, string> = {};
  if (body?.renew === true || !token || state === "expired" || state === "active") {
    token = newPortalToken();
    update.portal_token = token;
    update.portal_token_expires_at = new Date(Date.now() + PORTAL_LINK_DAYS * 86400000).toISOString();
  }
  if (body?.send === true || update.portal_token) update.portal_invited_at = new Date().toISOString();
  if (Object.keys(update).length) {
    const { error } = await db.from("patients").update(update).eq("id", patient.id);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const origin = new URL(req.url).origin;
  const url = joinUrl(origin, token!);
  const name = patient.first_name || patient.full_name || "there";
  const reset = !!patient.portal_activated_at;
  const emailed = body?.send === true
    ? await sendEmail(email, reset ? "Reset your Rehably password" : "Your Rehably exercise portal",
        reset
          ? `Hi ${name},\n\nOpen this link to choose a new password for your Rehably portal:\n${url}\n\nThen sign in any time at ${origin}/portal/login with ${email}.\n`
          : `Hi ${name},\n\n${staff.name ?? "Your physio"} has set up your Rehably portal, where you can start your exercises and see your progress.\n\nOpen this link to choose your password:\n${url}\n\nAfterwards, sign in any time at ${origin}/portal/login with ${email}.\n`)
    : "off";

  return NextResponse.json({ url, email, emailed, renewed: !!update.portal_token });
}
