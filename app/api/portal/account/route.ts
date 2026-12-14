// ============================================================
// POST /api/portal/account — the patient's own phone number (v0.106.0)
// ============================================================
// Patients can't write their patient row (RLS is the clinic's staff), so the one field they may change goes
// through here, matched to the signed-in patient (portalPatient). The password changes in the browser.
// ============================================================

import { NextResponse } from "next/server";
import { getServiceClient } from "@/lib/supabase/serviceClient";
import { portalPatient } from "@/lib/server/portalAuth";
import { checkPortalPhone } from "@/lib/portal/account";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const me = await portalPatient();
  if (!me) return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const checked = checkPortalPhone(body?.phone);
  if ("error" in checked) return NextResponse.json({ error: checked.error }, { status: 400 });
  const { error } = await getServiceClient().from("patients").update({ phone: checked.phone }).eq("id", me.patient.id);
  if (error) return NextResponse.json({ error: "Couldn't save. Please try again." }, { status: 500 });
  return NextResponse.json({ ok: true, phone: checked.phone });
}
