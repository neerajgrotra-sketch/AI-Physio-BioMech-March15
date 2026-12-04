// ============================================================
// app/api/session/video/route.ts
// ============================================================
// Capture video (v0.43.0, lib/library/captureVideo.ts). Patients aren't signed in, so like the recording route this
// runs with the service role and the session id is the key. Two steps, because a video is larger than a Vercel
// request may be:
//   { action: "start", sessionId, bytes, type } -> checks the session is a "Record new" capture whose person has
//     active recordings AND video consent, and answers a signed upload link for capture-videos/<clinic>/<session>-<t>.
//     The browser uploads the file straight to Storage with it.
//   { action: "done", sessionId, path, bytes, meta } -> links the file to the session's capture recording (409
//     not_yet while that recording is still on its way), with the retention date from the clinic's Coach Lab setting.
// Each "done" also deletes videos past their retention date (`sweepExpiredVideos`), so no scheduled job is needed.
// Therapy sessions are never videoed: a session without a capture person is refused.
// ============================================================

import { NextResponse } from "next/server";
import { getServiceClient } from "@/lib/supabase/serviceClient";
import { cleanMeta, expiresAt, MAX_VIDEO_BYTES, VIDEO_BUCKET } from "@/lib/library/captureVideo";
import { resolveCoachSettings } from "@/lib/coach/coachSettings";
import { sweepExpiredVideos } from "@/lib/library/videoSweep";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Service = ReturnType<typeof getServiceClient>;

async function captureSession(supabase: Service, sessionId: string) {
  const { data: s } = await supabase.from("sessions").select("id, clinic_id, capture_subject_id").eq("id", sessionId).maybeSingle();
  if (!s) return { error: NextResponse.json({ error: "Session not found" }, { status: 404 }) };
  if (!s.capture_subject_id || !s.clinic_id) return { error: NextResponse.json({ error: "Only Record new sessions are videoed" }, { status: 403 }) };
  const { data: c } = await supabase.from("subject_consent_now").select("kind, active").eq("subject_id", s.capture_subject_id);
  const active = (k: string) => (c ?? []).some((r: { kind: string; active: boolean }) => r.kind === k && r.active);
  if (!active("video") || !active("recordings")) return { error: NextResponse.json({ error: "No active video consent for this person" }, { status: 403 }) };
  return { session: s as { id: string; clinic_id: string; capture_subject_id: string } };
}

export async function POST(req: Request) {
  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return NextResponse.json({ error: "Invalid JSON" }, { status: 400 }); }
  const sessionId = typeof body.sessionId === "string" ? body.sessionId : "";
  if (!UUID.test(sessionId)) return NextResponse.json({ error: "Invalid session id" }, { status: 400 });
  const bytes = Number(body.bytes);
  if (!Number.isFinite(bytes) || bytes <= 0 || bytes > MAX_VIDEO_BYTES) return NextResponse.json({ error: "Video too large or empty" }, { status: 413 });

  const supabase = getServiceClient();
  const checked = await captureSession(supabase, sessionId);
  if (checked.error) return checked.error;
  const s = checked.session;

  if (body.action === "start") {
    const type = typeof body.type === "string" ? body.type : "";
    const ext = type.startsWith("video/mp4") ? "mp4" : type.startsWith("video/webm") ? "webm" : null;
    if (!ext) return NextResponse.json({ error: "Not a video" }, { status: 400 });
    const path = `${s.clinic_id}/${sessionId}-${Date.now()}.${ext}`;
    const { data, error } = await supabase.storage.from(VIDEO_BUCKET).createSignedUploadUrl(path);
    if (error || !data) return NextResponse.json({ error: error?.message ?? "No upload link" }, { status: 500 });
    return NextResponse.json({ path: data.path, token: data.token });
  }

  if (body.action === "done") {
    const path = typeof body.path === "string" ? body.path : "";
    if (!path.startsWith(`${s.clinic_id}/${sessionId}-`) || path.includes("..")) return NextResponse.json({ error: "Wrong video path" }, { status: 400 });
    const meta = cleanMeta(body.meta);
    if (!meta) return NextResponse.json({ error: "Missing video details" }, { status: 400 });
    const { data: recs } = await supabase.from("session_recordings").select("id, video_path")
      .eq("session_id", sessionId).eq("source", "capture").order("created_at", { ascending: false }).limit(1);
    const rec = (recs ?? [])[0] as { id: string; video_path: string | null } | undefined;
    if (!rec) return NextResponse.json({ error: "not_yet" }, { status: 409 });
    const { data: cs } = await supabase.from("coach_settings").select("settings").eq("clinic_id", s.clinic_id).maybeSingle();
    const settings = resolveCoachSettings((cs as { settings?: unknown } | null)?.settings);
    const { error } = await supabase.from("session_recordings").update({
      video_path: path, video_meta: meta, video_bytes: Math.round(bytes), video_expires_at: expiresAt(settings.videoRetention, new Date()),
    }).eq("id", rec.id);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    if (rec.video_path && rec.video_path !== path) await supabase.storage.from(VIDEO_BUCKET).remove([rec.video_path]);
    const swept = await sweepExpiredVideos(supabase).catch(() => 0);
    return NextResponse.json({ ok: true, recording: rec.id, swept });
  }

  return NextResponse.json({ error: "Unknown action" }, { status: 400 });
}
