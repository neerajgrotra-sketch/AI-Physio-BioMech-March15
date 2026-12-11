"use client";

// components/admin/library/ReviewPage.tsx
// The physio's review of one recording (docs/ARCHITECTURE.md D4, step 0b PR 4): the body points replayed, the angle
// graph with the exercise's lines, the attempts found in it (lib/library/review.ts), the engine's verdict on each (the
// recording replayed through today's rules in the browser, lib/testing/replay.ts), the script's label, and the
// physio's own marks: reached, held, faults, a grade and a comment, and a comment on the whole recording. Saved with
// the physio's own client (RLS: their own physio rows and review only, migration 20261205000000_recording_review.sql).

import { readingsAt } from "@/lib/review/angleDraw";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getSupabaseClient } from "@/lib/supabase/client";
import { C, Btn, Badge, SectionHeader } from "@/components/admin/ui";
import { assignmentCode } from "@/lib/app/assignment";
import { STAGE_LABEL, type LibraryRecording } from "@/lib/library/library";
import { RECORDINGS_BUCKET } from "@/lib/library/recordingContext";
import { FAULT_TAG, MARKABLE } from "@/lib/library/captureScripts";
import { decodeFrames, type Recording } from "@/lib/testing/recording";
import { resolveCoachSettings } from "@/lib/coach/coachSettings";
import { VIDEO_BUCKET } from "@/lib/library/captureVideo";
import { SkeletonView, VideoView, type AngleInfo } from "@/components/admin/library/BodyView";
import { replayRecording } from "@/lib/testing/replay";
import type { Fault } from "@/lib/testing/labels";
import {
  findAttempts, GRADE_LABEL, GRADES, stageAfterReview, startingMark, verdicts, verdictText,
  type Found, type PhysioMark, type Verdict,
} from "@/lib/library/review";
import { templateLine, templateNames } from "@/lib/library/clinicalNames";
import type { LibraryData } from "@/components/admin/library/LibraryTab";
import { readRecordingFile } from "@/components/admin/library/recordingFile";

export type LabelRow = {
  id: string; attempt: number; source: "script" | "physio"; reached: boolean | null; held: boolean | null; faults: string[];
  note: string | null; as_planned: boolean | null; grade: string | null; comment: string | null; labelled_by: string | null;
  from_ms: number | null; to_ms: number | null;
};
export type ReviewRow = { id: string; reviewer: string; comment: string | null; updated_at: string };

const SPEEDS = [0.5, 1, 2, 4];
const s1 = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

export function ReviewPage({ data, recordingId, onBack, onChanged, showToast, preload }: {
  data: LibraryData; recordingId: string; onBack: () => void; onChanged: () => void;
  showToast: (msg: string, ok?: boolean) => void;
  /** Everything already loaded (a preview); nothing is fetched. */
  preload?: { rec: Recording; labels: LabelRow[]; reviews: ReviewRow[]; me: string };
}) {
  const supabase = useMemo(() => getSupabaseClient(), []);
  const r = data.recordings.find((x) => x.id === recordingId) as (LibraryRecording & { clinic_id?: string | null }) | undefined;
  const template = data.templates.find((t) => t.id === r?.template_id);
  const code = data.subjects.find((s) => s.id === r?.subject_id)?.code ?? "—";

  const [rec, setRec] = useState<Recording | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [labels, setLabels] = useState<LabelRow[]>([]);
  const [reviews, setReviews] = useState<ReviewRow[]>([]);
  const [me, setMe] = useState<string | null>(null);
  const [marks, setMarks] = useState<PhysioMark[]>([]);
  const [comment, setComment] = useState("");
  const [saving, setSaving] = useState(false);
  // v0.43.0: the capture's video, and what to show (the clinic's Coach Lab choice, switchable here).
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [videoNote, setVideoNote] = useState<string | null>(null);
  const [show, setShow] = useState({ video: true, skeleton: true, angles: true });
  useEffect(() => {
    if (preload) return;
    let gone = false;
    void supabase.from("coach_settings").select("settings").maybeSingle().then(({ data: cs }) => {
      if (gone) return;
      const lab = resolveCoachSettings((cs as { settings?: unknown } | null)?.settings);
      setShow({ video: lab.reviewShowVideo, skeleton: lab.reviewShowSkeleton, angles: lab.reviewShowAngles });
    });
    return () => { gone = true; };
  }, [supabase, preload]);
  const wantVideo = show.video && !!r?.video_path && !!r?.video_meta;
  useEffect(() => {
    if (!wantVideo || !r?.video_path || videoUrl) return;
    let gone = false;
    setVideoNote("Loading the video…");
    void supabase.storage.from(VIDEO_BUCKET).download(r.video_path).then(({ data: blob, error }) => {
      if (gone) return;
      if (error || !blob) { setVideoNote(`The video couldn't be loaded: ${error?.message ?? "no file"}. Showing the body points.`); return; }
      setVideoUrl(URL.createObjectURL(blob)); setVideoNote(null);
    });
    return () => { gone = true; };
  }, [wantVideo, r?.video_path, videoUrl, supabase]);
  useEffect(() => () => { if (videoUrl) URL.revokeObjectURL(videoUrl); }, [videoUrl]);

  // Load the file, the labels and the reviews.
  useEffect(() => {
    if (!r) return;
    if (preload) { setMe(preload.me); setLabels(preload.labels); setReviews(preload.reviews); setRec(preload.rec); return; }
    let gone = false;
    (async () => {
      const [{ data: u }, l, v] = await Promise.all([
        supabase.auth.getUser(),
        supabase.from("recording_labels").select("id, attempt, source, reached, held, faults, note, as_planned, grade, comment, labelled_by, from_ms, to_ms").eq("recording_id", r.id).order("attempt"),
        supabase.from("recording_reviews").select("id, reviewer, comment, updated_at").eq("recording_id", r.id),
      ]);
      if (gone) return;
      setMe(u.user?.id ?? null);
      setLabels((l.data ?? []) as LabelRow[]);
      setReviews((v.data ?? []) as ReviewRow[]);
      if (!r.storage_path) { setProblem("This recording isn't in Storage, so it can't be replayed here."); return; }
      const { data: blob, error } = await supabase.storage.from(RECORDINGS_BUCKET).download(r.storage_path);
      if (gone) return;
      if (error || !blob) { setProblem(error?.message ?? "Couldn't download the recording."); return; }
      try { setRec(await readRecordingFile(blob)); } catch { setProblem("The recording file couldn't be read."); }
    })();
    return () => { gone = true; };
  }, [r, supabase]);

  // Replay it through today's rules, and find the attempts.
  const analysis = useMemo(() => {
    if (!rec) return null;
    const frames = decodeFrames(rec);
    const out = replayRecording(rec);
    const t = frames.map((f) => f.frame.timestamp);
    const p = out.prescription;
    const lines = { start: p.startThreshold, target: p.targetThreshold, finish: p.finishThreshold ?? p.startThreshold };
    const found = findAttempts(t, out.metric, lines.start, lines.finish);
    const v = verdicts(found, out.events);
    return { frames, t, metric: out.metric, sides: out.sides, readings: out.readings, elbow3d: out.elbow3d, coach: out.coach, verdicts: out.verdicts, lineNotes: out.lineNotes,
      plan: { repTarget: p.repTarget, holdMs: p.hold?.required ? p.hold.durationMs : null, stretch: p.brief?.stretch ?? null, ceiling: p.brief?.ceiling ?? null }, lines, found, per: v.per, extra: v.extra, repCount: out.repCount, liveCount: rec.live.repCount, events: out.events };
  }, [rec]);

  // Starting marks: the physio's own earlier ones, else the script's.
  useEffect(() => {
    if (!analysis) return;
    const own = labels.filter((l) => l.source === "physio" && l.labelled_by === me);
    const script = labels.filter((l) => l.source === "script");
    setMarks(analysis.found.map((_, k) => startingMark(own.find((l) => l.attempt === k), script.find((l) => l.attempt === k))));
    setComment(reviews.find((x) => x.reviewer === me)?.comment ?? "");
  }, [analysis, labels, reviews, me]);

  // Playback.
  const [at, setAt] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const end = analysis ? analysis.t[analysis.t.length - 1] ?? 0 : 0;
  useEffect(() => {
    if (!playing) return;
    let last = performance.now();
    let id = 0;
    const tick = (now: number) => {
      const dt = (now - last) * speed; last = now;
      setAt((a) => {
        const n = a + dt;
        if (n >= end) { setPlaying(false); return end; }
        return n;
      });
      id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [playing, speed, end]);
  const seek = useCallback((ms: number) => setAt(Math.max(0, Math.min(end, ms))), [end]);

  const frameAt = useMemo(() => {
    if (!analysis) return -1;
    const t = analysis.t;
    let lo = 0, hi = t.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (t[mid] <= at) lo = mid; else hi = mid - 1; }
    return lo;
  }, [analysis, at]);
  const angles = useMemo<AngleInfo | null>(() => {
    if (!analysis || !show.angles || !r) return null;
    return { slug: r.slug, value: analysis.metric[frameAt] ?? null, sides: analysis.sides[frameAt] ?? null, lines: analysis.lines,
      readings: readingsAt(r.slug, analysis, frameAt) };
  }, [analysis, show.angles, frameAt, r]);

  const save = async () => {
    if (!r || !analysis || !me) return;
    if (marks.some((m) => !m.grade)) { showToast("Give every attempt a grade first.", false); return; }
    setSaving(true);
    try {
      const clinic = r.clinic_id ?? null;
      const del = await supabase.from("recording_labels").delete().eq("recording_id", r.id).eq("source", "physio").eq("labelled_by", me);
      if (del.error) throw del.error;
      if (marks.length) {
        const ins = await supabase.from("recording_labels").insert(marks.map((m, k) => ({
          recording_id: r.id, clinic_id: clinic, attempt: k, source: "physio", labelled_by: me,
          reached: m.reached, held: m.held, faults: m.faults, grade: m.grade, comment: m.comment.trim() || null,
          from_ms: Math.round(analysis.found[k].fromMs), to_ms: Math.round(analysis.found[k].toMs),
          approx_peak_deg: Math.round(analysis.found[k].peak),
        })));
        if (ins.error) throw ins.error;
      }
      const rv = await supabase.from("recording_reviews").upsert({
        recording_id: r.id, clinic_id: clinic, reviewer: me, comment: comment.trim() || null, updated_at: new Date().toISOString(),
      }, { onConflict: "recording_id,reviewer" });
      if (rv.error) throw rv.error;
      const others = new Set(reviews.filter((x) => x.reviewer !== me).map((x) => x.reviewer)).size;
      const next = stageAfterReview(r.stage, others);
      if (next !== r.stage) {
        const up = await supabase.from("session_recordings").update({ stage: next }).eq("id", r.id);
        if (up.error) throw up.error;
      }
      showToast(`Review saved · ${STAGE_LABEL[next]}.`);
      onChanged();
    } catch (e) {
      showToast(e instanceof Error ? e.message : "Couldn't save the review.", false);
    } finally { setSaving(false); }
  };

  if (!r) return <div><Btn small onClick={onBack}>← Back</Btn><p style={{ color: C.textMuted }}>That recording is no longer in the library.</p></div>;

  const others = reviews.filter((x) => x.reviewer !== me);
  return (
    <div>
      <Btn small onClick={onBack}>← {template ? templateNames(template).title : "Back"}</Btn>
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", margin: "14px 0 4px" }}>
        <h3 style={{ margin: 0, fontSize: 20 }}>Review · {template ? templateLine(template) : r.slug}</h3>
        <Badge label={STAGE_LABEL[r.stage]} color={C.blue} />
      </div>
      <p style={{ margin: "0 0 16px", fontSize: 13, color: C.textMuted }}>
        {code} · {assignmentCode(r.session_id)} #{r.exercise_index + 1} · {r.source === "capture" ? `capture${r.script ? `, script ${r.script}` : ""}` : "therapy"} · {new Date(r.created_at).toLocaleString()}
        {others.length > 0 && ` · ${others.length} other review${others.length === 1 ? "" : "s"}`}
      </p>

      {problem && <div style={{ background: C.redDim, color: C.red, border: `1px solid ${C.red}40`, borderRadius: 8, padding: "10px 14px", fontSize: 13 }}>{problem}</div>}
      {!problem && !analysis && <p style={{ color: C.textMuted, fontSize: 13 }}>Loading and replaying the recording…</p>}

      {analysis && (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "minmax(260px, 480px) minmax(0, 1fr)", gap: 14, alignItems: "stretch" }} className="rv-top">
            <div style={{ display: "flex", flexDirection: "column", gap: 8, minWidth: 0 }}>
              {wantVideo && videoUrl && r.video_meta && rec
                ? <VideoView src={videoUrl} meta={r.video_meta} startedAt={rec.startedAt} at={at} playing={playing} speed={speed}
                    frame={analysis.frames[frameAt]} angles={angles} skeleton={show.skeleton} />
                : <SkeletonView frame={analysis.frames[frameAt]} angles={angles} skeleton={show.skeleton || !show.angles} />}
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center", fontSize: 12 }}>
                {r.video_path && r.video_meta && <Toggle on={show.video} onClick={() => setShow((x) => ({ ...x, video: !x.video }))}>🎥 Video</Toggle>}
                <Toggle on={show.skeleton} onClick={() => setShow((x) => ({ ...x, skeleton: !x.skeleton }))}>Stick figure</Toggle>
                <Toggle on={show.angles} onClick={() => setShow((x) => ({ ...x, angles: !x.angles }))}>Angles</Toggle>
                {r.video_path && r.video_meta && <span style={{ color: C.textMuted }}>{videoLine(r)}</span>}
              </div>
              {videoNote && <span style={{ fontSize: 12, color: C.textMuted }}>{videoNote}</span>}
            </div>
            <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 10, padding: 12, display: "flex", flexDirection: "column", gap: 10, minWidth: 0 }}>
              <AngleGraph t={analysis.t} metric={analysis.metric} lines={analysis.lines} found={analysis.found} per={analysis.per}
                events={analysis.events} at={at} end={end} onSeek={seek} />
              <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", fontSize: 13 }}>
                <Btn small variant="primary" onClick={() => { if (at >= end) setAt(0); setPlaying(!playing); }}>{playing ? "❚❚ Pause" : "▶ Play"}</Btn>
                <input type="range" min={0} max={Math.max(1, end)} value={at} onChange={(e) => { setPlaying(false); seek(Number(e.target.value)); }} style={{ flex: "1 1 160px" }} aria-label="Position" />
                <span style={{ fontFamily: "ui-monospace, monospace", fontSize: 12, color: C.textMuted, whiteSpace: "nowrap" }}>{s1(at)} / {s1(end)}</span>
                {SPEEDS.map((x) => (
                  <button key={x} onClick={() => setSpeed(x)} style={{ background: speed === x ? C.blueDim : "transparent", color: speed === x ? C.blue : C.textMuted, border: `1px solid ${C.border}`, borderRadius: 6, padding: "3px 8px", fontSize: 12, cursor: "pointer", fontFamily: "inherit" }}>{x}×</button>
                ))}
              </div>
              <div style={{ fontSize: 12, color: C.textMuted, display: "flex", gap: 16, flexWrap: "wrap" }}>
                <span>Angle now: <b style={{ color: C.text }}>{analysis.metric[frameAt] == null ? "—" : `${Math.round(analysis.metric[frameAt]!)}°`}</b></span>
                <span>Lines: start {Math.round(analysis.lines.start)}° · target {Math.round(analysis.lines.target)}° · finish {Math.round(analysis.lines.finish)}°</span>
                <span>Engine today: {analysis.repCount} counted{analysis.repCount !== analysis.liveCount ? ` (live: ${analysis.liveCount})` : ""}</span>
              </div>
            </div>
          </div>
          <style>{`@media (max-width: 760px) { .rv-top { grid-template-columns: 1fr !important; } }`}</style>

          <div style={{ marginTop: 20 }}><SectionHeader title={`Attempts (${analysis.found.length})`} /></div>
          {analysis.found.length === 0 && <p style={{ color: C.textMuted, fontSize: 13 }}>No lift past the start line was found in this recording.</p>}
          {analysis.extra.length > 0 && <p style={{ color: C.textMuted, fontSize: 12 }}>{analysis.extra.length} engine verdict{analysis.extra.length === 1 ? "" : "s"} fell outside the attempts found (at {analysis.extra.map((e) => s1(e.t)).join(", ")}).</p>}
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {analysis.found.map((a, k) => (
              <AttemptCard key={k} k={k} a={a} verdict={analysis.per[k]} script={labels.find((l) => l.source === "script" && l.attempt === k)}
                mark={marks[k]} active={at >= a.fromMs && at <= a.toMs}
                onSeek={() => { setPlaying(false); seek(a.fromMs - 500); }}
                onPlay={() => { seek(a.fromMs - 500); setPlaying(true); }}
                onChange={(m) => setMarks((all) => all.map((x, i) => (i === k ? m : x)))} />
            ))}
          </div>

          <div style={{ marginTop: 18, background: C.surface, border: `1px solid ${C.border}`, borderRadius: 10, padding: 14 }}>
            <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>Your comment on the whole recording</div>
            <textarea value={comment} onChange={(e) => setComment(e.target.value)} maxLength={2000} rows={3}
              placeholder="Anything about the recording as a whole: the camera, the lighting, how the person moved…"
              style={{ width: "100%", boxSizing: "border-box", background: C.bg, color: C.text, border: `1px solid ${C.border}`, borderRadius: 6, padding: 8, fontSize: 13, fontFamily: "inherit", resize: "vertical" }} />
            {others.filter((x) => x.comment).map((x) => (
              <p key={x.id} style={{ fontSize: 12, color: C.textMuted, margin: "8px 0 0" }}>Another reviewer: “{x.comment}”</p>
            ))}
            <div style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 10, flexWrap: "wrap" }}>
              <Btn variant="primary" onClick={save} disabled={saving || !me}>{saving ? "Saving…" : "Save review"}</Btn>
              <span style={{ fontSize: 12, color: C.textMuted }}>
                {marks.filter((m) => m.grade).length} of {marks.length} graded. Saving marks it {STAGE_LABEL[stageAfterReview(r.stage, new Set(others.map((x) => x.reviewer)).size)]}.
              </span>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function AngleGraph({ t, metric, lines, found, per, events, at, end, onSeek }: {
  t: number[]; metric: Array<number | null>; lines: { start: number; target: number; finish: number };
  found: Found[]; per: Verdict[]; events: Array<{ t: number; kind: "rep" | "fail" }>; at: number; end: number; onSeek: (ms: number) => void;
}) {
  const W = 800, H = 220, PL = 34, PR = 8, PT = 10, PB = 22;
  const vals = metric.filter((v): v is number => v != null);
  const top = Math.max(lines.target + 15, ...vals, 30);
  const bottom = Math.min(0, ...vals);
  const x = (ms: number) => PL + (end > 0 ? (ms / end) * (W - PL - PR) : 0);
  const y = (v: number) => PT + (1 - (v - bottom) / (top - bottom)) * (H - PT - PB);
  let d = ""; let pen = false;
  metric.forEach((v, i) => {
    if (v == null) { pen = false; return; }
    d += `${pen ? "L" : "M"}${x(t[i]).toFixed(1)},${y(v).toFixed(1)}`; pen = true;
  });
  const ticks: number[] = []; const step = top - bottom > 120 ? 30 : 15;
  for (let v = Math.ceil(bottom / step) * step; v <= top; v += step) ticks.push(v);
  const secStep = end > 60000 ? 10000 : 5000;
  const secs: number[] = []; for (let s = 0; s <= end; s += secStep) secs.push(s);
  const click = (e: React.MouseEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - box.left) / box.width) * W;
    onSeek(((px - PL) / (W - PL - PR)) * end);
  };
  const line = (v: number, color: string, label: string) => (
    <g><line x1={PL} x2={W - PR} y1={y(v)} y2={y(v)} stroke={color} strokeDasharray="5 4" strokeWidth={1.2} />
      <text x={W - PR - 4} y={y(v) - 3} fill={color} fontSize={10} textAnchor="end">{label}</text></g>
  );
  return (
    <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", height: "auto", cursor: "pointer", display: "block" }} onClick={click} role="img" aria-label="Angle over time">
      {found.map((a, k) => (
        <rect key={k} x={x(a.fromMs)} y={PT} width={Math.max(1, x(a.toMs) - x(a.fromMs))} height={H - PT - PB}
          fill={per[k].kind === "counted" ? "#22c55e" : per[k].kind === "missed" ? "#ef4444" : "#94a3b8"} opacity={0.1} />
      ))}
      {ticks.map((v) => <g key={v}><line x1={PL} x2={W - PR} y1={y(v)} y2={y(v)} stroke={C.border} strokeWidth={0.6} />
        <text x={PL - 4} y={y(v) + 3} fill={C.textDim} fontSize={10} textAnchor="end">{v}°</text></g>)}
      {secs.map((s) => <text key={s} x={x(s)} y={H - 6} fill={C.textDim} fontSize={10} textAnchor="middle">{s / 1000}s</text>)}
      {line(lines.target, "#16a34a", "target")}
      {line(lines.start, "#d97706", "start")}
      {Math.abs(lines.finish - lines.start) > 1 && line(lines.finish, "#94a3b8", "finish")}
      <path d={d} fill="none" stroke={C.blue} strokeWidth={1.8} />
      {found.map((a, k) => <text key={k} x={x(a.peakAtMs)} y={y(a.peak) - 6} fill={C.textMuted} fontSize={10} textAnchor="middle">{k + 1}</text>)}
      {events.map((e, i) => (
        <text key={i} x={x(e.t)} y={PT + 10} fill={e.kind === "rep" ? "#16a34a" : "#dc2626"} fontSize={12} fontWeight={700} textAnchor="middle">{e.kind === "rep" ? "✓" : "✕"}</text>
      ))}
      <line x1={x(at)} x2={x(at)} y1={PT} y2={H - PB} stroke={C.text} strokeWidth={1.2} />
    </svg>
  );
}

function AttemptCard({ k, a, verdict, script, mark, active, onSeek, onPlay, onChange }: {
  k: number; a: Found; verdict: Verdict; script: LabelRow | undefined; mark: PhysioMark | undefined; active: boolean;
  onSeek: () => void; onPlay: () => void; onChange: (m: PhysioMark) => void;
}) {
  if (!mark) return null;
  const chip = (on: boolean, label: string, click: () => void, color: string = C.blue) => (
    <button onClick={click} style={{ background: on ? `${color}22` : "transparent", color: on ? color : C.textMuted, border: `1px solid ${on ? color + "80" : C.border}`, borderRadius: 999, padding: "3px 10px", fontSize: 12, cursor: "pointer", fontFamily: "inherit" }}>{label}</button>
  );
  const toggleFault = (f: Fault) => onChange({ ...mark, faults: mark.faults.includes(f) ? mark.faults.filter((x) => x !== f) : [...mark.faults, f] });
  const scriptText = script
    ? script.as_planned ? "as planned" : [script.reached === false ? "short of target" : null, script.held === false ? "not held" : null,
      ...script.faults.map((f) => FAULT_TAG[f as Fault] ?? f), script.note].filter(Boolean).join(", ") || "clean"
    : null;
  const vColor = verdict.kind === "counted" ? "#16a34a" : verdict.kind === "missed" ? "#dc2626" : C.textMuted;
  return (
    <div style={{ background: C.surface, border: `1px solid ${active ? C.blue : C.border}`, borderRadius: 10, padding: 12, display: "flex", flexDirection: "column", gap: 8 }}>
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", fontSize: 13 }}>
        <b>Attempt {k + 1}</b>
        <button onClick={onSeek} style={{ background: "none", border: "none", padding: 0, color: C.blue, fontFamily: "ui-monospace, monospace", fontSize: 12, cursor: "pointer" }}>{s1(a.fromMs)} – {s1(a.toMs)}</button>
        <Btn small onClick={onPlay}>▶ Watch</Btn>
        <span style={{ color: C.textMuted }}>peak {Math.round(a.peak)}°</span>
        <span style={{ color: vColor, fontWeight: 600 }}>Engine: {verdictText(verdict)}</span>
        {scriptText && <span style={{ color: C.textMuted }}>Script label: {scriptText}</span>}
      </div>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center", fontSize: 12 }}>
        <span style={{ color: C.textMuted, width: 70 }}>Observed</span>
        {chip(mark.reached, mark.reached ? "Reached target" : "Short of target", () => onChange({ ...mark, reached: !mark.reached }))}
        {chip(mark.held, mark.held ? "Held" : "Not held", () => onChange({ ...mark, held: !mark.held }))}
        {MARKABLE.map((f) => <span key={f}>{chip(mark.faults.includes(f), FAULT_TAG[f], () => toggleFault(f), "#d97706")}</span>)}
      </div>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center", fontSize: 12 }}>
        <span style={{ color: C.textMuted, width: 70 }}>Grade</span>
        {GRADES.map((g) => <span key={g}>{chip(mark.grade === g, GRADE_LABEL[g], () => onChange({ ...mark, grade: g }), "#16a34a")}</span>)}
        <input value={mark.comment} onChange={(e) => onChange({ ...mark, comment: e.target.value })} maxLength={1000} placeholder="Comment (optional)"
          style={{ flex: "1 1 200px", background: C.bg, color: C.text, border: `1px solid ${C.border}`, borderRadius: 6, padding: "5px 8px", fontSize: 12, fontFamily: "inherit" }} />
      </div>
    </div>
  );
}


function Toggle({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button onClick={onClick} aria-pressed={on} style={{ background: on ? C.blueDim : "transparent", color: on ? C.blue : C.textMuted,
      border: `1px solid ${on ? C.blue : C.border}`, borderRadius: 999, padding: "3px 10px", fontSize: 12, cursor: "pointer", fontFamily: "inherit" }}>
      {on ? "✓ " : ""}{children}
    </button>
  );
}

function videoLine(r: LibraryRecording) {
  const m = r.video_meta; if (!m) return "";
  const mb = r.video_bytes ? ` · ${(r.video_bytes / 1e6).toFixed(1)} MB` : "";
  const until = r.video_expires_at ? ` · kept until ${new Date(r.video_expires_at).toLocaleDateString()}` : " · kept until consent is withdrawn";
  return `${m.quality}p, ${Math.round(m.recordedMs / 1000)} s filmed${mb}${until}`;
}
