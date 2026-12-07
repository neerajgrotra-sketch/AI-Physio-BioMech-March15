"use client";
// ============================================================
// components/admin/SessionVideos.tsx — the run's exercise videos, on its result (v0.69.0, step 4)
// ============================================================
// One video per exercise (session_videos, RLS: the clinic's staff), played from a signed link to the private bucket
// (one hour). The video is the camera's own view (the patient saw it mirrored); "Mirror" shows it as they saw it.
// The review with body markers over the video is step 5.
// ============================================================

import { useEffect, useState } from "react";
import { getSupabaseClient } from "@/lib/supabase/client";
import { C } from "@/components/admin/ui";
import { THERAPY_BUCKET, mbOf, secondsOf, videosOfRun, type VideoRow } from "@/lib/video/therapyVideo";

type Run = { prescription_id: string; started_at: string | null; completed_at: string | null; created_at: string };

export default function SessionVideos({ run }: { run: Run }) {
  const [videos, setVideos] = useState<(VideoRow & { url: string | null })[] | null>(null);
  const [mirror, setMirror] = useState(false);
  useEffect(() => {
    const db = getSupabaseClient();
    let gone = false;
    (async () => {
      const { data } = await db.from("session_videos").select("id, session_id, exercise_index, slug, title, path, bytes, started_at, meta, expires_at").eq("session_id", run.prescription_id);
      const mine = videosOfRun((data ?? []) as VideoRow[], { session_id: run.prescription_id, started_at: run.started_at, completed_at: run.completed_at, created_at: run.created_at });
      const withUrls = await Promise.all(mine.map(async (v) => {
        const { data: s } = await db.storage.from(THERAPY_BUCKET).createSignedUrl(v.path, 3600);
        return { ...v, url: s?.signedUrl ?? null };
      }));
      if (!gone) setVideos(withUrls);
    })();
    return () => { gone = true; };
  }, [run.prescription_id, run.started_at, run.completed_at, run.created_at]);

  if (!videos || !videos.length) return null;
  return (
    <div style={{ background: C.bg, border: `1px solid ${C.border}`, borderRadius: 12, padding: "16px 20px", marginTop: 14 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8, marginBottom: 10 }}>
        <div style={{ fontSize: 11, color: C.textMuted, textTransform: "uppercase" as const, letterSpacing: "0.06em" }}>Session video · {videos.length} exercise{videos.length === 1 ? "" : "s"}</div>
        <label style={{ fontSize: 12, color: C.textMuted, cursor: "pointer" }}><input type="checkbox" checked={mirror} onChange={(e) => setMirror(e.target.checked)} /> Mirror (as the patient saw it)</label>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))", gap: 14 }}>
        {videos.map((v) => (
          <div key={v.id}>
            <div style={{ fontSize: 13, fontWeight: 600, color: C.text, marginBottom: 4 }}>{v.title ?? v.slug ?? `Exercise ${v.exercise_index + 1}`}</div>
            {v.url
              ? <video src={v.url} controls preload="metadata" playsInline style={{ width: "100%", borderRadius: 8, background: "#000", transform: mirror ? "scaleX(-1)" : undefined }} />
              : <div style={{ fontSize: 12, color: C.textDim }}>Couldn't open this video.</div>}
            <div style={{ fontSize: 11, color: C.textDim, marginTop: 4 }}>
              {secondsOf(v.meta)} s filmed · {mbOf(v.bytes)}{v.expires_at ? ` · deleted ${new Date(v.expires_at).toLocaleDateString()}` : ""}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
