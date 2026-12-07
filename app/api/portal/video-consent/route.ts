// ============================================================
// /api/portal/video-consent — the patient's own session video consent, from their portal (v0.69.0)
// ============================================================
// GET: { state, since, text } (the wording they agree to). POST { action: "give" | "withdraw" }: agreed in the portal
// (given_via in_app), or withdrawn (their session videos are deleted). Only the signed-in patient, for themselves.
// ============================================================

import { NextResponse } from "next/server";
import { getServiceClient } from "@/lib/supabase/serviceClient";
import { portalPatient } from "@/lib/server/portalAuth";
import { SESSION_VIDEO_VERSION, giveVideoConsent, withdrawVideoConsent } from "@/lib/server/sessionVideo";
import { consentOf } from "@/lib/video/therapyVideo";

export const dynamic = "force-dynamic";

export async function GET() {
  const me = await portalPatient();
  if (!me) return NextResponse.json({ error: "Sign in." }, { status: 401 });
  const db = getServiceClient();
  const { data: subj } = await db.from("subjects").select("id").eq("patient_id", me.patient.id).maybeSingle();
  const [{ data: rows }, { data: text }, { data: cs }] = await Promise.all([
    subj ? db.from("consents").select("kind, given_at, given_via, withdrawn_at").eq("subject_id", subj.id).eq("kind", "session_video") : Promise.resolve({ data: [] }),
    db.from("consent_texts").select("body").eq("kind", "session_video").eq("version", SESSION_VIDEO_VERSION).maybeSingle(),
    db.from("coach_settings").select("settings").eq("clinic_id", me.patient.clinic_id).maybeSingle(),
  ]);
  const filmed = !!((cs as { settings?: { therapyVideo?: boolean } } | null)?.settings?.therapyVideo);
  return NextResponse.json({ ...consentOf((rows ?? []) as any[]), text: text?.body ?? null, clinicFilms: filmed });
}

export async function POST(req: Request) {
  const me = await portalPatient();
  if (!me) return NextResponse.json({ error: "Sign in." }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const db = getServiceClient();
  try {
    if (body.action === "give") { await giveVideoConsent(db, me.patient.id, me.patient.clinic_id, "in_app", me.userId); return NextResponse.json({ ok: true }); }
    if (body.action === "withdraw") return NextResponse.json({ ok: true, deleted: await withdrawVideoConsent(db, me.patient.id, me.userId) });
    return NextResponse.json({ error: "Unknown action." }, { status: 400 });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Failed." }, { status: 500 });
  }
}
