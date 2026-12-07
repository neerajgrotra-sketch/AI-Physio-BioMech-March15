// ============================================================
// POST /api/clinic/join — a new team member sets their password from their invite link (v0.68.0)
// ============================================================
// { token, password }: the link's token (staff_invites, 14 days, one use). Sets the password, marks them joined,
// clears the token, and returns the email so the page can sign them in. GET ?token= says whose link it is.
// Service role, server only.
// ============================================================

import { NextResponse } from "next/server";
import { getServiceClient } from "@/lib/supabase/serviceClient";
import { isPortalToken } from "@/lib/portal/portal";
import { checkPassword } from "@/lib/clinic/team";

export const dynamic = "force-dynamic";

async function invite(token: unknown) {
  if (!isPortalToken(token)) return null;
  const db = getServiceClient();
  const { data } = await db.from("staff_invites").select("physio_id, expires_at").eq("token", token).maybeSingle();
  if (!data || new Date(data.expires_at).getTime() < Date.now()) return null;
  const [{ data: pp }, { data: prof }] = await Promise.all([
    db.from("physio_profiles").select("email, active, clinic_id, clinics(name)").eq("id", data.physio_id).maybeSingle(),
    db.from("profiles").select("full_name").eq("id", data.physio_id).maybeSingle(),
  ]);
  if (!pp?.active || !pp.email) return null;
  const clinic = (Array.isArray(pp.clinics) ? pp.clinics[0] : pp.clinics) as { name?: string } | null;
  return { db, id: data.physio_id as string, email: pp.email as string, name: prof?.full_name ?? null, clinic: clinic?.name ?? null };
}

export async function GET(req: Request) {
  const inv = await invite(new URL(req.url).searchParams.get("token"));
  if (!inv) return NextResponse.json({ error: "expired" }, { status: 404 });
  return NextResponse.json({ email: inv.email, name: inv.name, clinic: inv.clinic });
}

export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const inv = await invite(body?.token);
  if (!inv) return NextResponse.json({ error: "This link has expired or was already used. Ask your clinic admin for a new one." }, { status: 404 });
  const password = typeof body?.password === "string" ? body.password : "";
  const bad = checkPassword(password, password);
  if (bad) return NextResponse.json({ error: bad }, { status: 400 });
  const { error } = await inv.db.auth.admin.updateUserById(inv.id, { password, email_confirm: true });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  await inv.db.from("physio_profiles").update({ joined_at: new Date().toISOString() }).eq("id", inv.id);
  await inv.db.from("staff_invites").delete().eq("physio_id", inv.id);
  return NextResponse.json({ email: inv.email });
}
