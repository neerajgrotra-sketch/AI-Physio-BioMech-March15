// ============================================================
// POST /api/clinic/staff — the clinic admin invites and manages the team (v0.68.0)
// ============================================================
//   { action: "invite", full_name, email, role, title }  makes the account (no password yet) and a /join/<token> link
//   { action: "link", id }                               a new link for someone who hasn't joined yet
//   { action: "update", id, role?, title?, active? }     changes a colleague; the clinic always keeps an active admin
// Only an active clinic admin, only for their own clinic. Roles are set here with the service role (sign-up can't
// make an admin, see the migration). A deactivated account loses access at once (my_clinic_id() and is_staff() count
// only active staff; the middleware turns them away). Service role, server only.
// ============================================================

import { NextResponse } from "next/server";
import { getServiceClient } from "@/lib/supabase/serviceClient";
import { staffCaller } from "@/lib/server/portalAuth";
import { sendEmail } from "@/lib/server/email";
import { newPortalToken } from "@/lib/portal/portal";
import { INVITE_DAYS, adminGuard, checkInvite, type StaffRole } from "@/lib/clinic/team";

export const dynamic = "force-dynamic";

type Db = ReturnType<typeof getServiceClient>;

async function makeLink(db: Db, physioId: string, by: string, origin: string): Promise<string> {
  const token = newPortalToken();
  const { error } = await db.from("staff_invites").upsert({
    physio_id: physioId, token, created_by: by, created_at: new Date().toISOString(),
    expires_at: new Date(Date.now() + INVITE_DAYS * 86400000).toISOString(),
  }, { onConflict: "physio_id" });
  if (error) throw new Error(error.message);
  await db.from("physio_profiles").update({ invited_at: new Date().toISOString() }).eq("id", physioId);
  return new URL(`/join/${token}`, origin).toString();
}

async function emailInvite(to: string, name: string, clinic: string, from: string | null, url: string, origin: string) {
  return sendEmail(to, `Join ${clinic} on Rehably`,
    `Hi ${name},\n\n${from ?? "Your clinic"} has added you to ${clinic} on Rehably.\n\nOpen this link to choose your password (it works once, for ${INVITE_DAYS} days):\n${url}\n\nAfterwards, sign in any time at ${origin}/login with ${to}.\n`);
}

export async function POST(req: Request) {
  const me = await staffCaller();
  if (!me) return NextResponse.json({ error: "Sign in as clinic staff." }, { status: 401 });
  if (!me.admin) return NextResponse.json({ error: "Only a clinic admin can manage the team." }, { status: 403 });
  const body = await req.json().catch(() => ({}));
  const db = getServiceClient();
  const origin = new URL(req.url).origin;
  const { data: clinic } = await db.from("clinics").select("name").eq("id", me.clinicId).maybeSingle();
  const clinicName = clinic?.name ?? "your clinic";

  try {
    if (body?.action === "invite") {
      const checked = checkInvite({ full_name: String(body.full_name ?? ""), email: String(body.email ?? ""), role: body.role as StaffRole, title: String(body.title ?? "") });
      if ("error" in checked) return NextResponse.json({ error: checked.error }, { status: 400 });
      const f = checked.row;
      const title = f.title || null;

      const { data: existing } = await db.from("physio_profiles").select("id, clinic_id, joined_at").eq("email", f.email).maybeSingle();
      let id: string;
      if (existing) {
        if (existing.clinic_id !== me.clinicId) return NextResponse.json({ error: "That email already has a Rehably account with another clinic." }, { status: 409 });
        if (existing.joined_at) return NextResponse.json({ error: "They are already on your team." }, { status: 409 });
        id = existing.id;
      } else {
        const made = await db.auth.admin.createUser({
          email: f.email, email_confirm: true,
          user_metadata: { full_name: f.full_name, role: "physio", clinic_id: me.clinicId },
        });
        if (made.error || !made.data.user) {
          const taken = /already|registered|exists/i.test(made.error?.message ?? "");
          return NextResponse.json({ error: taken ? "That email already has a Rehably account (a patient's, or another clinic's). Use their work email." : (made.error?.message ?? "Couldn't add them.") }, { status: taken ? 409 : 500 });
        }
        id = made.data.user.id;
      }
      // Whatever the sign-up trigger did: their profile, clinic, role and title.
      await db.from("profiles").upsert({ id, role: f.role, full_name: f.full_name }, { onConflict: "id" });
      const { error: ppErr } = await db.from("physio_profiles").upsert({ id, clinic_id: me.clinicId, clinic_name: clinicName, email: f.email, title, active: true }, { onConflict: "id" });
      if (ppErr) return NextResponse.json({ error: ppErr.message }, { status: 500 });
      const url = await makeLink(db, id, me.userId, origin);
      const emailed = body.send === false ? "off" : await emailInvite(f.email, f.full_name.split(" ")[0], clinicName, me.name, url, origin);
      return NextResponse.json({ id, url, email: f.email, emailed });
    }

    const id = typeof body?.id === "string" ? body.id : "";
    const { data: target } = await db.from("physio_profiles").select("id, clinic_id, email, joined_at, active").eq("id", id).maybeSingle();
    if (!target || target.clinic_id !== me.clinicId) return NextResponse.json({ error: "Not on your team." }, { status: 404 });

    if (body?.action === "link") {
      if (target.joined_at) return NextResponse.json({ error: "They have already joined. They can reset their password from the sign-in page." }, { status: 409 });
      const { data: prof } = await db.from("profiles").select("full_name").eq("id", id).maybeSingle();
      const url = await makeLink(db, id, me.userId, origin);
      const emailed = body.send === true && target.email ? await emailInvite(target.email, (prof?.full_name ?? "there").split(" ")[0], clinicName, me.name, url, origin) : "off";
      return NextResponse.json({ url, email: target.email, emailed });
    }

    if (body?.action === "update") {
      const role = body.role === "physio" || body.role === "clinic_admin" ? body.role as StaffRole : undefined;
      const active = typeof body.active === "boolean" ? body.active : undefined;
      if (active === false && id === me.userId) return NextResponse.json({ error: "You can't deactivate your own account." }, { status: 400 });
      if (role || active !== undefined) {
        const { data: team } = await db.from("physio_profiles").select("id, active, profiles(role)").eq("clinic_id", me.clinicId);
        const rows = ((team ?? []) as any[]).map((t) => ({ id: t.id, active: t.active, role: (Array.isArray(t.profiles) ? t.profiles[0] : t.profiles)?.role ?? "physio" }));
        const why = adminGuard(rows, id, { role, active });
        if (why) return NextResponse.json({ error: why }, { status: 400 });
      }
      if (role) { const { error } = await db.from("profiles").update({ role }).eq("id", id); if (error) throw new Error(error.message); }
      const pp: Record<string, unknown> = {};
      if (active !== undefined) pp.active = active;
      if (typeof body.title === "string") pp.title = body.title.trim().slice(0, 60) || null;
      if (Object.keys(pp).length) { const { error } = await db.from("physio_profiles").update(pp).eq("id", id); if (error) throw new Error(error.message); }
      if (active === false) {
        await db.from("staff_invites").delete().eq("physio_id", id);
      }
      return NextResponse.json({ ok: true });
    }
    return NextResponse.json({ error: "Unknown action." }, { status: 400 });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Failed." }, { status: 500 });
  }
}
