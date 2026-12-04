// ============================================================
// lib/library/videoSweep.ts (server only: it is given the service-role client)
// ============================================================
// Capture videos past their retention date (session_recordings.video_expires_at, from the Coach Lab's "Keep videos
// for") are deleted: the file, then the row's video fields. The body points and labels stay. Run on every video
// upload (app/api/session/video) and when a physio opens the Movement Library (app/api/library/videos/sweep), so no
// scheduled job is needed.
// ============================================================

import type { getServiceClient } from "@/lib/supabase/serviceClient";
import { VIDEO_BUCKET } from "@/lib/library/captureVideo";

type Service = ReturnType<typeof getServiceClient>;

export async function sweepExpiredVideos(supabase: Service, clinicId?: string): Promise<number> {
  let q = supabase.from("session_recordings").select("id, video_path")
    .not("video_path", "is", null).lt("video_expires_at", new Date().toISOString()).limit(100);
  if (clinicId) q = q.eq("clinic_id", clinicId);
  const { data } = await q;
  const rows = (data ?? []) as { id: string; video_path: string }[];
  if (!rows.length) return 0;
  const { error } = await supabase.storage.from(VIDEO_BUCKET).remove(rows.map((r) => r.video_path));
  if (error) return 0;
  await supabase.from("session_recordings").update({ video_path: null, video_meta: null, video_bytes: null, video_expires_at: null })
    .in("id", rows.map((r) => r.id));
  return rows.length;
}

