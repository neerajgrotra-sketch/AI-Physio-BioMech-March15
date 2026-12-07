// ============================================================
// POST /api/account — a staff member's own name, title and phone (v0.68.0)
// ============================================================
// Own profile rows are read-only to the browser (v0.60.0: they hold the role and clinic), so the few fields a person
// may change about themselves go through here. The password is changed in the browser (supabase.auth.updateUser).
// ============================================================

import { NextResponse } from "next/server";
import { getServiceClient } from "@/lib/supabase/serviceClient";
import { staffCaller } from "@/lib/server/portalAuth";
import { checkAccount } from "@/lib/clinic/team";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const me = await staffCaller();
  if (!me) return NextResponse.json({ error: "Sign in as clinic staff." }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const checked = checkAccount({ full_name: String(body?.full_name ?? ""), title: String(body?.title ?? ""), phone: String(body?.phone ?? "") });
  if ("error" in checked) return NextResponse.json({ error: checked.error }, { status: 400 });
  const db = getServiceClient();
  const { full_name, title, phone } = checked.row;
  const [a, b] = await Promise.all([
    db.from("profiles").update({ full_name }).eq("id", me.userId),
    db.from("physio_profiles").update({ title, phone }).eq("id", me.userId),
  ]);
  if (a.error || b.error) return NextResponse.json({ error: (a.error ?? b.error)!.message }, { status: 500 });
  await db.auth.admin.updateUserById(me.userId, { user_metadata: { full_name } });
  return NextResponse.json({ ok: true });
}
