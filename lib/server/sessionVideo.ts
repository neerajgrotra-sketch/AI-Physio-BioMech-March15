// ============================================================
// lib/server/sessionVideo.ts — therapy video consent and files, server side (v0.69.0; service role only)
// ============================================================
// The consent lives in the Movement Library's consent records (`consents`, through the patient's subject, made on first
// use by ensure_patient_subject), kind session_video, version session-video-v1. Giving it adds a row; withdrawing it
// fills in withdrawn_at and deletes every therapy video of the patient (files, then rows). The sweep deletes videos
// past their retention date.
// ============================================================

import type { getServiceClient } from "@/lib/supabase/serviceClient";
import { THERAPY_BUCKET } from "@/lib/video/therapyVideo";

type Db = ReturnType<typeof getServiceClient>;
export const SESSION_VIDEO_VERSION = "session-video-v1";

async function subjectOf(db: Db, patientId: string, make: boolean): Promise<string | null> {
  const { data } = await db.from("subjects").select("id").eq("patient_id", patientId).maybeSingle();
  if (data?.id) return data.id as string;
  if (!make) return null;
  const { data: made } = await db.rpc("ensure_patient_subject", { p_patient: patientId });
  return (made as string | null) ?? null;
}

/** Whether the patient's session video consent holds now. */
export async function videoConsentActive(db: Db, patientId: string): Promise<boolean> {
  const sid = await subjectOf(db, patientId, false);
  if (!sid) return false;
  const { data } = await db.from("subject_consent_now").select("active").eq("subject_id", sid).eq("kind", "session_video").maybeSingle();
  return !!(data as { active?: boolean } | null)?.active;
}

/** Records the consent (unless it already holds). */
export async function giveVideoConsent(db: Db, patientId: string, clinicId: string, via: "paper" | "verbal_witnessed" | "in_app", by: string | null): Promise<void> {
  if (await videoConsentActive(db, patientId)) return;
  const sid = await subjectOf(db, patientId, true);
  if (!sid) throw new Error("Couldn't find the patient.");
  const { error } = await db.from("consents").insert({ clinic_id: clinicId, subject_id: sid, kind: "session_video", version: SESSION_VIDEO_VERSION, given_via: via, recorded_by: by });
  if (error) throw new Error(error.message);
}

/** Withdraws the consent and deletes the patient's therapy videos. Returns how many were deleted. */
export async function withdrawVideoConsent(db: Db, patientId: string, by: string | null): Promise<number> {
  const sid = await subjectOf(db, patientId, false);
  if (sid) {
    await db.from("consents").update({ withdrawn_at: new Date().toISOString(), withdrawn_recorded_by: by })
      .eq("subject_id", sid).eq("kind", "session_video").is("withdrawn_at", null);
  }
  return deletePatientVideos(db, patientId);
}

export async function deletePatientVideos(db: Db, patientId: string): Promise<number> {
  let n = 0;
  for (let i = 0; i < 20; i++) {
    const { data } = await db.from("session_videos").select("id, path").eq("patient_id", patientId).limit(100);
    const rows = (data ?? []) as { id: string; path: string }[];
    if (!rows.length) break;
    await db.storage.from(THERAPY_BUCKET).remove(rows.map((r) => r.path));
    await db.from("session_videos").delete().in("id", rows.map((r) => r.id));
    n += rows.length;
  }
  return n;
}

/** Deletes therapy videos past their retention date. */
export async function sweepTherapyVideos(db: Db): Promise<number> {
  const { data } = await db.from("session_videos").select("id, path").lt("expires_at", new Date().toISOString()).limit(100);
  const rows = (data ?? []) as { id: string; path: string }[];
  if (!rows.length) return 0;
  const { error } = await db.storage.from(THERAPY_BUCKET).remove(rows.map((r) => r.path));
  if (error) return 0;
  await db.from("session_videos").delete().in("id", rows.map((r) => r.id));
  return rows.length;
}
