// POST /api/portal/read — the patient marks notifications read (v0.60.0): { ids } or { all: true }.
import { NextResponse } from "next/server";
import { getServiceClient } from "@/lib/supabase/serviceClient";
import { portalPatient } from "@/lib/server/portalAuth";

export const dynamic = "force-dynamic";
const UUID = /^[0-9a-f-]{36}$/i;

export async function POST(req: Request) {
  const me = await portalPatient();
  if (!me) return NextResponse.json({ error: "Not a patient account." }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  let q = getServiceClient().from("patient_notifications")
    .update({ read_at: new Date().toISOString() })
    .eq("patient_id", me.patient.id).is("read_at", null);
  if (!body?.all) {
    const ids = (Array.isArray(body?.ids) ? body.ids : []).filter((x: unknown) => typeof x === "string" && UUID.test(x)).slice(0, 200);
    if (!ids.length) return NextResponse.json({ ok: true });
    q = q.in("id", ids);
  }
  const { error } = await q;
  return error ? NextResponse.json({ error: error.message }, { status: 500 }) : NextResponse.json({ ok: true });
}
