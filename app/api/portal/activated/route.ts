// POST /api/portal/activated — the patient set their password (v0.60.0). Marks the portal active.
import { NextResponse } from "next/server";
import { getServiceClient } from "@/lib/supabase/serviceClient";
import { portalPatient } from "@/lib/server/portalAuth";

export const dynamic = "force-dynamic";

export async function POST() {
  const me = await portalPatient();
  if (!me) return NextResponse.json({ error: "Not a patient account." }, { status: 401 });
  if (!me.patient.portal_activated_at) {
    await getServiceClient().from("patients").update({ portal_activated_at: new Date().toISOString() }).eq("id", me.patient.id);
  }
  return NextResponse.json({ ok: true });
}
