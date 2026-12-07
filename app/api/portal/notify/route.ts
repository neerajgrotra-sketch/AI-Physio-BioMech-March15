// ============================================================
// POST /api/portal/notify — email the patient about unsent notifications (v0.60.0)
// ============================================================
// The in-portal notification is made by the database (a trigger on a new
// session or note). After assigning or writing a note, the admin calls this so
// a patient with an activated portal also gets an email, when an email provider
// is set up. Each notification is emailed at most once (`emailed_at`).
// ============================================================

import { NextResponse } from "next/server";
import { getServiceClient } from "@/lib/supabase/serviceClient";
import { staffCaller } from "@/lib/server/portalAuth";
import { emailConfigured, sendEmail } from "@/lib/server/email";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const staff = await staffCaller();
  if (!staff) return NextResponse.json({ error: "Sign in as clinic staff." }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const patientId = typeof body?.patientId === "string" ? body.patientId : "";
  const db = getServiceClient();
  const { data: patient } = await db.from("patients")
    .select("id, clinic_id, first_name, email, user_id, portal_activated_at").eq("id", patientId).maybeSingle();
  if (!patient || patient.clinic_id !== staff.clinicId) return NextResponse.json({ error: "Patient not found." }, { status: 404 });
  if (!emailConfigured() || !patient.user_id || !patient.portal_activated_at || !patient.email) return NextResponse.json({ emailed: 0, reason: "off" });

  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const { data: pending } = await db.from("patient_notifications")
    .select("id, title, body").eq("patient_id", patient.id).is("emailed_at", null).is("read_at", null)
    .in("kind", ["protocol_assigned", "note", "goal_set", "goal_achieved"]).gte("created_at", since).order("created_at");
  if (!pending?.length) return NextResponse.json({ emailed: 0 });

  const origin = new URL(req.url).origin;
  const lines = pending.map((n) => `• ${n.title}${n.body ? `: ${n.body}` : ""}`).join("\n");
  const r = await sendEmail(patient.email, pending.length === 1 ? pending[0].title : "New from your physio",
    `Hi ${patient.first_name || "there"},\n\n${lines}\n\nOpen your portal: ${origin}/portal\n`);
  if (r === "sent") await db.from("patient_notifications").update({ emailed_at: new Date().toISOString() }).in("id", pending.map((n) => n.id));
  return NextResponse.json({ emailed: r === "sent" ? pending.length : 0, result: r });
}
