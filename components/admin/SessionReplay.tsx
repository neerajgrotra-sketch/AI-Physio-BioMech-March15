"use client";
// ============================================================
// components/admin/SessionReplay.tsx — one exercise of a run, replayed as it happened (v0.73.0, docs/SESSION_REVIEW.md 5b)
// ============================================================
// The owner: the video alone "has no meaning" without what Leena guided and the body points. One clock (recording ms,
// lib/replay/player.ts) drives together:
//   - the camera video (mirrored as the patient saw it) with the body points and the measured angles over it
//     (BodyView's VideoView, the replay of the recording through today's rules);
//   - Leena redrawn by the session's own drawExampleCard from what drew her then (the recording's `tracks.guide`),
//     with her "no, no" and celebration;
//   - her voice: each line heard is played again in Marin at the moment its sound began (the text through /api/tts as
//     the signed-in physio; cached per line), with the line as a caption;
//   - a timeline with each rep counted or missed and each correction, to jump to.
// Every layer can be switched off. Recordings from before v0.72.0 have no tracks: the video and body points still play.
// ============================================================

import { readingsAt } from "@/lib/review/angleDraw";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { C } from "@/components/admin/ui";
import { SkeletonView, VideoView, type AngleInfo } from "@/components/admin/library/BodyView";
import { drawExampleCard } from "@/lib/pose/exampleCard";
import { blinkAt, cheerAt, mouthAt, noAt } from "@/lib/coach/leena";
import { decodeFrames, type Recording } from "@/lib/testing/recording";
import { replayRecording } from "@/lib/testing/replay";
import { REASON_WORDS } from "@/lib/library/review";
import type { VideoMeta } from "@/lib/library/captureVideo";
import { forSpeech } from "@/lib/voice/forSpeech";
import { clock, dueLines, gestureAt, guideAt, lineAt, markers, prepareGuide, span, startOffset, type Marker } from "@/lib/replay/player";
import type { VoiceEntry } from "@/lib/replay/sessionTrack";

const GAP_TEXT: [string, string] = ["Not filmed here", "The patient was out of view, or resting"];
const SPEEDS = [0.5, 1, 1.5, 2];
const SOURCE_WORDS: Record<string, string> = {
  correction: "Correction", position: "Placing", reach: "Calibration", intro: "Introduction", rep: "Praise", hold: "Hold",
  count: "Count", coach: "Coaching", ai: "Leena (AI)", guide: "Demonstration", system: "System", celebrate: "Celebration",
  greeting: "Greeting", wrapup: "Wrap-up",
};
const MARK_COLOR: Record<Marker["kind"], string> = { rep: "#16a34a", fail: "#dc2626", correction: "#d97706" };

type Layers = { video: boolean; skeleton: boolean; angles: boolean; leena: boolean; sound: boolean };

export default function SessionReplay({ rec, video }: { rec: Recording; video: { url: string; meta: VideoMeta } | null }) {
  const analysis = useMemo(() => {
    const frames = decodeFrames(rec);
    const out = replayRecording(rec);
    const t = frames.map((f) => f.frame.timestamp);
    const p = out.prescription;
    return { frames, t, metric: out.metric, sides: out.sides, readings: out.readings, elbow3d: out.elbow3d, coach: out.coach, verdicts: out.verdicts, lineNotes: out.lineNotes,
      plan: { repTarget: p.repTarget, holdMs: p.hold?.required ? p.hold.durationMs : null, stretch: p.brief?.stretch ?? null, ceiling: p.brief?.ceiling ?? null }, events: out.events,
      lines: { start: p.startThreshold, target: p.targetThreshold } };
  }, [rec]);
  const tracks = rec.tracks;
  const voice: VoiceEntry[] = useMemo(() => tracks?.voice ?? [], [tracks]);
  const guide = useMemo(() => prepareGuide(tracks?.guide), [tracks]);
  const gestures = useMemo(() => tracks?.gestures ?? [], [tracks]);
  const range = useMemo(() => span({ frameEnd: analysis.t[analysis.t.length - 1] ?? 0, startedAt: rec.startedAt,
    segments: video?.meta.segments, voice }), [analysis, rec.startedAt, video, voice]);
  const marks = useMemo(() => markers(analysis.events, voice, (r) => REASON_WORDS[r] ?? r.replace(/_/g, " ")), [analysis, voice]);

  const [at, setAt] = useState(range.from);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [layers, setLayers] = useState<Layers>({ video: true, skeleton: true, angles: true, leena: true, sound: true });
  const atRef = useRef(at); atRef.current = at;

  // ── Leena's voice: each line's audio, fetched once (as the signed-in physio) and played at its moment ──
  const cache = useRef(new Map<string, Promise<string | null>>());
  const audioRef = useRef<{ a: HTMLAudioElement; line: VoiceEntry } | null>(null);
  const [voiceNote, setVoiceNote] = useState<string | null>(null);
  const audioFor = useCallback((text: string) => {
    let p = cache.current.get(text);
    if (!p) {
      p = fetch("/api/tts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: forSpeech(text) }) })
        .then(async (r) => (r.ok ? URL.createObjectURL(await r.blob()) : (setVoiceNote(`Leena's voice couldn't be played (${r.status}); her words are shown instead.`), null)))
        .catch(() => null);
      cache.current.set(text, p);
    }
    return p;
  }, []);
  useEffect(() => () => { audioRef.current?.a.pause(); for (const p of cache.current.values()) void p.then((u) => u && URL.revokeObjectURL(u)); }, []);
  const stopAudio = useCallback(() => { audioRef.current?.a.pause(); audioRef.current = null; }, []);
  // The line's audio from where the clock is in it (its times are real time, so at speed x the audio plays at x too).
  const startLine = useCallback((line: VoiceEntry, rate: number) => {
    stopAudio();
    void audioFor(line.text).then((url) => {
      if (!url) return;
      // v0.73.2: a moment early still starts it (from 0); only a moment that passed while it was fetched skips it.
      const off = startOffset(line, atRef.current);
      if (off === null || (audioRef.current && audioRef.current.line !== line)) return;
      const a = new Audio(url);
      a.playbackRate = Math.max(0.5, Math.min(2, rate));
      a.currentTime = Math.max(0, off / 1000);
      audioRef.current = { a, line };
      void a.play().catch(() => {});
    });
  }, [audioFor, stopAudio]);

  // ── The clock ──
  useEffect(() => {
    if (!playing) { stopAudio(); return; }
    // Resuming in the middle of a line: pick it up where the clock is.
    const cur = lineAt(voice, atRef.current);
    if (layers.sound && cur) startLine(cur, speed);
    let last = performance.now(), raf = 0;
    const tick = (now: number) => {
      const prev = atRef.current;
      const next = Math.min(range.to, prev + (now - last) * speed);
      last = now;
      atRef.current = next; // v0.73.2: the clock moves now, not at the next render (lines due now start from it)
      if (layers.sound) for (const l of dueLines(voice, prev, next)) startLine(l, speed);
      // Prefetch what's coming in the next 15 s.
      for (const l of dueLines(voice, next, next + 15000)) void audioFor(l.text);
      setAt(next);
      if (next >= range.to) { setPlaying(false); return; }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, speed, layers.sound, voice, range.to, startLine, stopAudio, audioFor]);

  const seek = (t: number) => {
    stopAudio();
    const to = Math.max(range.from, Math.min(range.to, t));
    atRef.current = to;
    setAt(to);
    const cur = playing && layers.sound ? lineAt(voice, to) : null;
    if (cur) startLine(cur, speed);
  };

  // ── What shows now ──
  const frameAt = useMemo(() => {
    const t = analysis.t; if (!t.length || at < t[0] - 100 || at > t[t.length - 1] + 100) return -1;
    let lo = 0, hi = t.length - 1;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (t[m] <= at) lo = m; else hi = m - 1; }
    return lo;
  }, [analysis, at]);
  const frame = frameAt >= 0 ? analysis.frames[frameAt] : undefined;
  const angles: AngleInfo | null = layers.angles && frameAt >= 0
    ? { slug: rec.slug, value: analysis.metric[frameAt] ?? null, sides: analysis.sides[frameAt] ?? null, lines: analysis.lines,
        readings: readingsAt(rec.slug, analysis, frameAt) }
    : null;
  const line = lineAt(voice, at);

  return (
    <div>
      <div style={{ display: "grid", gridTemplateColumns: "minmax(220px, 1fr) minmax(300px, 1.6fr)", gap: 12, alignItems: "start" }}>
        <LeenaPanel on={layers.leena && !!tracks} guide={guide} gestures={gestures} at={at} speaking={!!line} noTracks={!tracks} />
        <div>
          {video && layers.video
            ? <VideoView src={video.url} meta={video.meta} startedAt={rec.startedAt} at={at} playing={playing} speed={speed}
                frame={frame} angles={angles} skeleton={layers.skeleton} gapText={GAP_TEXT} />
            : <SkeletonView frame={frame} angles={angles} skeleton={layers.skeleton} />}
        </div>
      </div>

      {/* What Leena was saying */}
      <div style={{ minHeight: 44, marginTop: 10, padding: "8px 12px", borderRadius: 8, background: line ? "#eef6ff" : C.bg, border: `1px solid ${C.border}`, fontSize: 14, color: C.text }}>
        {line
          ? <><span style={{ fontSize: 11, fontWeight: 700, color: line.src === "correction" ? "#b45309" : C.textMuted, textTransform: "uppercase" as const, letterSpacing: "0.05em", marginRight: 8 }}>{SOURCE_WORDS[line.src] ?? line.src}</span>“{line.text}”</>
          : <span style={{ color: C.textDim }}>{tracks ? "Leena is quiet" : "Recorded before v0.72.0: Leena's words weren't kept"}</span>}
      </div>
      {voiceNote && <div style={{ fontSize: 12, color: "#b45309", marginTop: 4 }}>{voiceNote}</div>}

      {/* The timeline */}
      <div style={{ marginTop: 10, display: "flex", alignItems: "center", gap: 10 }}>
        <button onClick={() => { if (at >= range.to) seek(range.from); setPlaying((p) => !p); }}
          style={{ padding: "6px 14px", borderRadius: 8, border: `1px solid ${C.border}`, background: C.blue, color: "#fff", fontWeight: 700, cursor: "pointer", minWidth: 80 }}>
          {playing ? "❚❚ Pause" : "▶ Play"}
        </button>
        <span style={{ fontSize: 12, color: C.textMuted, fontVariantNumeric: "tabular-nums" as const, minWidth: 86 }}>{clock(at - range.from)} / {clock(range.to - range.from)}</span>
        <div style={{ position: "relative", flex: 1, height: 28 }}>
          {marks.map((m, i) => (
            <button key={i} title={`${clock(m.t - range.from)} · ${m.label}`} onClick={() => seek(m.t - 2000)}
              style={{ position: "absolute", left: `${((m.t - range.from) / Math.max(1, range.to - range.from)) * 100}%`, top: 0, width: 4, height: 10, marginLeft: -2, padding: 0, border: "none", borderRadius: 2, background: MARK_COLOR[m.kind], cursor: "pointer" }} />
          ))}
          <input type="range" min={range.from} max={range.to} step={50} value={at} onChange={(e) => seek(Number(e.target.value))}
            style={{ position: "absolute", left: 0, right: 0, bottom: 0, width: "100%" }} aria-label="Position in the exercise" />
        </div>
        <select value={speed} onChange={(e) => setSpeed(Number(e.target.value))} style={{ fontSize: 12, padding: "4px 6px", borderRadius: 6, border: `1px solid ${C.border}` }} aria-label="Speed">
          {SPEEDS.map((s) => <option key={s} value={s}>{s}×</option>)}
        </select>
      </div>

      {/* Layers */}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 14, marginTop: 8, fontSize: 12, color: C.textMuted }}>
        {([["video", "Video"], ["skeleton", "Body points"], ["angles", "Angles"], ["leena", "Leena"], ["sound", "Leena's voice"]] as [keyof Layers, string][]).map(([k, label]) => (
          <label key={k} style={{ cursor: "pointer" }}>
            <input type="checkbox" checked={layers[k]} disabled={k === "video" && !video}
              onChange={(e) => { setLayers((l) => ({ ...l, [k]: e.target.checked })); if (k === "sound" && !e.target.checked) stopAudio(); }} /> {label}
          </label>
        ))}
      </div>

      {/* The moments */}
      {marks.length > 0 && (
        <div style={{ marginTop: 10, display: "flex", flexWrap: "wrap", gap: 6 }}>
          {marks.map((m, i) => (
            <button key={i} onClick={() => { seek(m.t - 2000); setPlaying(true); }}
              style={{ fontSize: 12, padding: "3px 8px", borderRadius: 999, border: `1px solid ${MARK_COLOR[m.kind]}55`, background: `${MARK_COLOR[m.kind]}12`, color: C.text, cursor: "pointer", maxWidth: 360, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" as const }}>
              <span style={{ color: MARK_COLOR[m.kind], fontWeight: 700 }}>{m.kind === "rep" ? "✓" : m.kind === "fail" ? "✕" : "!"}</span> {clock(m.t - range.from)} {m.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function LeenaPanel({ on, guide, gestures, at, speaking, noTracks }: {
  on: boolean; guide: ReturnType<typeof prepareGuide>; gestures: { t: number; g: "no" | "cheer" }[]; at: number; speaking: boolean; noTracks: boolean;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const g = on ? guideAt(guide, at) : null;
  useEffect(() => {
    const cv = ref.current; if (!cv) return;
    const ctx = cv.getContext("2d"); if (!ctx) return;
    const W = cv.width, H = cv.height;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = "#0f172a"; ctx.fillRect(0, 0, W, H);
    if (!g) {
      ctx.fillStyle = "#94a3b8"; ctx.font = "600 18px ui-sans-serif, system-ui, sans-serif"; ctx.textAlign = "center";
      ctx.fillText(noTracks ? "Leena wasn't recorded" : on ? "Leena isn't on screen here" : "Leena hidden", W / 2, H / 2 - 6);
      ctx.font = "13px ui-sans-serif, system-ui, sans-serif"; ctx.fillStyle = "#64748b";
      ctx.fillText(noTracks ? "Recorded before v0.72.0" : on ? "Placing, or between exercises" : "", W / 2, H / 2 + 18);
      return;
    }
    const ge = gestureAt(gestures, at);
    const no = ge.no !== null ? noAt(ge.no) : { lift: 0, swing: 0, shake: 0 };
    const cheer = ge.cheer !== null ? cheerAt(ge.cheer) : null;
    const now = performance.now();
    drawExampleCard({
      ctx, W, H, full: true,
      armDeg: g.arm, armDegLeft: g.armL, movement: g.movement as "forward" | "side" | "knee" | "stand" | "bend",
      targetDeg: g.target, seated: g.seated, side: g.side as "right" | "left" | "both", faceLeft: g.faceLeft,
      yawDeg: g.yaw, caption: cheer ? "Yay! Set complete!" : g.caption ?? "", rgb: { r: 96, g: 190, b: 250 },
      talk: mouthAt(now, speaking), blink: blinkAt(now),
      ...(no.lift > 0 && !cheer ? { wave: { lift: no.lift, swing: no.swing }, waveArm: (g.side === "right" ? "l" : "r") as "l" | "r" } : {}),
      headShake: no.shake, cheer,
    });
  });
  return <canvas ref={ref} width={600} height={660} style={{ width: "100%", height: "auto", borderRadius: 10, border: `1px solid ${C.border}`, background: "#0f172a" }} />;
}
