// ============================================================
// POST /api/patient/video-consent — the physio records or withdraws a patient's session video consent (v0.69.0)
// ============================================================
// { patientId, action: "give", via: "paper" | "verbal_witnessed" } or { patientId, action: "withdraw" } (which deletes
// the patient's session videos). A signed-in staff member of the patient's clinic. Service role, server only.
// ============================================================

import { NextResponse } from "next/server";
import { getServiceClient } from "@/lib/supabase/serviceClient";
import { staffCaller } from "@/lib/server/portalAuth";
import { giveVideoConsent, withdrawVideoConsent } from "@/lib/server/sessionVideo";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const me = await staffCaller();
  if (!me) return NextResponse.json({ error: "Sign in as clinic staff." }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const db = getServiceClient();
  const { data: p } = await db.from("patients").select("id, clinic_id").eq("id", String(body?.patientId ?? "")).maybeSingle();
  if (!p || p.clinic_id !== me.clinicId) return NextResponse.json({ error: "Patient not found." }, { status: 404 });
  try {
    if (body.action === "give") {
      const via = body.via === "verbal_witnessed" ? "verbal_witnessed" : "paper";
      await giveVideoConsent(db, p.id, p.clinic_id, via, me.userId);
      return NextResponse.json({ ok: true });
    }
    if (body.action === "withdraw") return NextResponse.json({ ok: true, deleted: await withdrawVideoConsent(db, p.id, me.userId) });
    return NextResponse.json({ error: "Unknown action." }, { status: 400 });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Failed." }, { status: 500 });
  }
}
