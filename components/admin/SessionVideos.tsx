"use client";
// ============================================================
// components/admin/SessionVideos.tsx — the run's exercise videos, on its result (v0.69.0, step 4; v0.73.0, step 5b)
// ============================================================
// One video per exercise (session_videos, RLS: the clinic's staff), played from a signed link to the private bucket
// (one hour). v0.73.0: each exercise opens in the session player (SessionReplay) with its body-point recording
// (session_recordings, same exercise index, the one nearest in time): the video with the body points and angles,
// Leena as she was drawn and her voice. Without a recording, the plain video as before ("Mirror" shows it as the
// patient saw it).
// ============================================================

import { useEffect, useState } from "react";
import { getSupabaseClient } from "@/lib/supabase/client";
import { C } from "@/components/admin/ui";
import SessionReplay from "@/components/admin/SessionReplay";
import { downloadRecording } from "@/components/admin/library/recordingFile";
import { cleanMeta } from "@/lib/library/captureVideo";
import type { Recording } from "@/lib/testing/recording";
import { THERAPY_BUCKET, mbOf, secondsOf, videosOfRun, type VideoRow } from "@/lib/video/therapyVideo";

type Run = { prescription_id: string; started_at: string | null; completed_at: string | null; created_at: string };
type RecRow = { id: string; exercise_index: number; storage_path: string | null; created_at: string };
type Item = VideoRow & { url: string | null; rec: RecRow | null };

/** The recording that goes with a video: the same exercise, uploaded nearest the video's start (both at the exercise's end). */
function recordingFor(v: VideoRow, recs: RecRow[]): RecRow | null {
  const same = recs.filter((r) => r.exercise_index === v.exercise_index && r.storage_path);
  const at = Date.parse(v.started_at);
  return same.sort((a, b) => Math.abs(Date.parse(a.created_at) - at) - Math.abs(Date.parse(b.created_at) - at))[0] ?? null;
}

export default function SessionVideos({ run }: { run: Run }) {
  const [items, setItems] = useState<Item[] | null>(null);
  const [pick, setPick] = useState(0);
  const [mirror, setMirror] = useState(false);
  const [rec, setRec] = useState<{ id: string; rec: Recording | null; error?: string } | null>(null);

  useEffect(() => {
    const db = getSupabaseClient();
    let gone = false;
    (async () => {
      const { data } = await db.from("session_videos").select("id, session_id, exercise_index, slug, title, path, bytes, started_at, meta, expires_at").eq("session_id", run.prescription_id);
      const mine = videosOfRun((data ?? []) as VideoRow[], { session_id: run.prescription_id, started_at: run.started_at, completed_at: run.completed_at, created_at: run.created_at });
      if (!mine.length) { if (!gone) setItems([]); return; }
      const { data: recs } = await db.from("session_recordings").select("id, exercise_index, storage_path, created_at").eq("session_id", run.prescription_id);
      const withUrls = await Promise.all(mine.map(async (v) => {
        const { data: s } = await db.storage.from(THERAPY_BUCKET).createSignedUrl(v.path, 3600);
        return { ...v, url: s?.signedUrl ?? null, rec: recordingFor(v, (recs ?? []) as RecRow[]) };
      }));
      if (!gone) setItems(withUrls);
    })();
    return () => { gone = true; };
  }, [run.prescription_id, run.started_at, run.completed_at, run.created_at]);

  const cur = items?.[pick] ?? null;
  // The chosen exercise's recording, downloaded when it is opened.
  useEffect(() => {
    const r = cur?.rec;
    if (!r?.storage_path || rec?.id === r.id) return;
    let gone = false;
    setRec({ id: r.id, rec: null });
    downloadRecording(getSupabaseClient(), r.storage_path)
      .then((x) => { if (!gone) setRec({ id: r.id, rec: x }); })
      .catch((e) => { if (!gone) setRec({ id: r.id, rec: null, error: e instanceof Error ? e.message : String(e) }); });
    return () => { gone = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cur?.rec?.id]);

  if (!items || !items.length || !cur) return null;
  const meta = cleanMeta(cur.meta);
  const loaded = cur.rec && rec?.id === cur.rec.id ? rec : null;
  const title = (v: Item) => v.title ?? v.slug ?? `Exercise ${v.exercise_index + 1}`;

  return (
    <div style={{ background: C.bg, border: `1px solid ${C.border}`, borderRadius: 12, padding: "16px 20px", marginTop: 14 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8, marginBottom: 10 }}>
        <div style={{ fontSize: 11, color: C.textMuted, textTransform: "uppercase" as const, letterSpacing: "0.06em" }}>Session replay · {items.length} exercise{items.length === 1 ? "" : "s"}</div>
        {!loaded?.rec && <label style={{ fontSize: 12, color: C.textMuted, cursor: "pointer" }}><input type="checkbox" checked={mirror} onChange={(e) => setMirror(e.target.checked)} /> Mirror (as the patient saw it)</label>}
      </div>
      {items.length > 1 && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 12 }}>
          {items.map((v, i) => (
            <button key={v.id} onClick={() => setPick(i)}
              style={{ fontSize: 13, padding: "5px 12px", borderRadius: 999, cursor: "pointer", border: `1px solid ${i === pick ? C.blue : C.border}`, background: i === pick ? C.blueDim : C.surface, color: C.text, fontWeight: i === pick ? 700 : 500 }}>
              {i + 1}. {title(v)}
            </button>
          ))}
        </div>
      )}
      <div style={{ fontSize: 14, fontWeight: 700, color: C.text, marginBottom: 8 }}>{title(cur)}</div>
      {!cur.url
        ? <div style={{ fontSize: 12, color: C.textDim }}>Couldn't open this video.</div>
        : loaded?.rec
          ? <SessionReplay key={cur.id} rec={loaded.rec} video={meta ? { url: cur.url, meta } : null} />
          : <>
              {cur.rec && !loaded?.error && <div style={{ fontSize: 12, color: C.textDim, marginBottom: 6 }}>Loading the body points and Leena…</div>}
              {loaded?.error && <div style={{ fontSize: 12, color: C.orange, marginBottom: 6 }}>Couldn't load the body points ({loaded.error}); the video alone:</div>}
              <video src={cur.url} controls preload="metadata" playsInline style={{ width: "100%", maxWidth: 720, borderRadius: 8, background: "#000", transform: mirror ? "scaleX(-1)" : undefined }} />
            </>}
      <div style={{ fontSize: 11, color: C.textDim, marginTop: 8 }}>
        {secondsOf(cur.meta)} s filmed · {mbOf(cur.bytes)}{cur.expires_at ? ` · deleted ${new Date(cur.expires_at).toLocaleDateString()}` : ""}
        {loaded?.rec && !loaded.rec.tracks ? " · recorded before Leena's figure and voice were kept (v0.72.0)" : ""}
      </div>
    </div>
  );
}
