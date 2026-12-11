"use client";

// components/admin/library/BodyView.tsx
// The review screen's picture of the movement (v0.43.0): the capture's video, when there is one, with the body points
// and the measured angles drawn over it, kept in step with the review's clock; or the body points alone (the
// stick figure), as before. What is shown is the clinic's Coach Lab choice (Movement Library group: video, stick
// figure, angles), and the physio can switch each on or off here.
// The video holds only the filmed stretches (lib/library/captureVideo.ts): `videoTimeAt` finds the video moment for
// the review's time, and between stretches the picture says "not filmed" and the stick figure carries on alone.

import { useEffect, useRef } from "react";
import { C } from "@/components/admin/ui";
import { REC_LANDMARKS, type DecodedFrame } from "@/lib/testing/recording";
import { videoTimeAt, type VideoMeta } from "@/lib/library/captureVideo";
import { angleJoints, angleTone } from "@/lib/library/videoOverlay";
import { arc, drawReadings, roundRect, TONE, withMiddles, type Pt, type Readings } from "@/lib/review/angleDraw";

const BONES: Array<[string, string]> = [
  ["left_shoulder", "right_shoulder"], ["left_shoulder", "left_elbow"], ["left_elbow", "left_wrist"],
  ["right_shoulder", "right_elbow"], ["right_elbow", "right_wrist"], ["left_shoulder", "left_hip"],
  ["right_shoulder", "right_hip"], ["left_hip", "right_hip"], ["left_hip", "left_knee"], ["left_knee", "left_ankle"],
  ["right_hip", "right_knee"], ["right_knee", "right_ankle"], ["left_ear", "left_eye"], ["right_ear", "right_eye"],
  ["left_eye", "nose"], ["right_eye", "nose"],
];

export type AngleInfo = {
  slug: string;
  /** The engine's measurement now (bilateral: the lower arm or knee). */
  value: number | null;
  /** Each side's own reading, when the exercise has sides. */
  sides: { right: number | null; left: number | null } | null;
  lines: { start: number; target: number };
  /** v0.74.0: every reading for checking against an instrument (both sides, the elbow); drawn instead when given. */
  readings?: Readings | null;
};

/** Draws the body points (mirrored, as the patient saw it) into the box, and the angles if asked. */
export function drawBody(ctx: CanvasRenderingContext2D, frame: DecodedFrame | undefined, box: { x: number; y: number; w: number; h: number },
  o: { skeleton: boolean; angles: AngleInfo | null; onVideo: boolean }) {
  if (!frame || !frame.frame.personDetected) return false;
  const pts = new Map<string, Pt>();
  for (const [name, l] of Object.entries(frame.frame.landmarks)) {
    if (l) pts.set(name, { x: box.x + (1 - l.x) * box.w, y: box.y + l.y * box.h, ok: (l.score ?? 0) >= 0.35 });
  }
  withMiddles(pts);
  const unit = Math.max(2, box.h / 110);
  if (o.skeleton) {
    ctx.lineCap = "round";
    for (const [a, b] of BONES) {
      const p = pts.get(a), q = pts.get(b); if (!p || !q) continue;
      ctx.strokeStyle = p.ok && q.ok ? (o.onVideo ? "rgba(56,189,248,0.9)" : "#38bdf8") : (o.onVideo ? "rgba(148,163,184,0.45)" : "#334155");
      ctx.lineWidth = unit * 1.3;
      ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke();
    }
    for (const name of REC_LANDMARKS) {
      const p = pts.get(name); if (!p) continue;
      ctx.fillStyle = p.ok ? "#f8fafc" : "#475569"; ctx.beginPath(); ctx.arc(p.x, p.y, unit * 1.2, 0, Math.PI * 2); ctx.fill();
    }
  }
  if (o.angles?.readings) drawReadings(ctx, pts, o.angles.readings, unit, box);
  else if (o.angles) drawAngles(ctx, pts, o.angles, unit, box);
  return true;
}

function drawAngles(ctx: CanvasRenderingContext2D, pts: Map<string, Pt>, a: AngleInfo, unit: number, box: { x: number; y: number; w: number; h: number }) {
  const joints = angleJoints(a.slug);
  for (const j of joints) {
    const side = j.at.startsWith("left") ? "left" : j.at.startsWith("right") ? "right" : null;
    const v = side && a.sides && joints.length > 1 ? a.sides[side] : a.value;
    arc(ctx, pts, j, v, TONE[angleTone(v, a.lines)], unit);
  }
  // The readout: the engine's number, large, in the top left corner, with the target.
  const tone = angleTone(a.value, a.lines);
  const big = Math.round(Math.max(14, box.h / 11));
  const text = a.value == null ? "—" : `${Math.round(a.value)}°`;
  ctx.font = `700 ${big}px ui-sans-serif, system-ui, sans-serif`;
  const w = Math.max(ctx.measureText(text).width, big * 3.6) + big * 0.8;
  ctx.fillStyle = "rgba(15,23,42,0.78)";
  roundRect(ctx, box.x + 8, box.y + 8, w, big * 1.95, 8); ctx.fill();
  ctx.fillStyle = TONE[tone]; ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
  ctx.fillText(text, box.x + 8 + big * 0.4, box.y + 8 + big * 1.1);
  ctx.font = `500 ${Math.round(big * 0.38)}px ui-sans-serif, system-ui, sans-serif`;
  ctx.fillStyle = "#cbd5e1";
  ctx.fillText(`measured · target ${Math.round(a.lines.target)}°`, box.x + 8 + big * 0.4, box.y + 8 + big * 1.65);
}

/** The body points alone, on a dark card (no video, or the video switched off). */
export function SkeletonView({ frame, angles, skeleton = true }: { frame: DecodedFrame | undefined; angles: AngleInfo | null; skeleton?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current; if (!cv) return;
    const ctx = cv.getContext("2d"); if (!ctx) return;
    const W = cv.width, H = cv.height;
    ctx.fillStyle = "#0f172a"; ctx.fillRect(0, 0, W, H);
    const fw = frame?.frame.sourceWidth || 16, fh = frame?.frame.sourceHeight || 10;
    const s = Math.min(W / fw, H / fh); const box = { x: (W - fw * s) / 2, y: (H - fh * s) / 2, w: fw * s, h: fh * s };
    ctx.strokeStyle = "#1e293b"; ctx.strokeRect(box.x, box.y, box.w, box.h);
    if (!drawBody(ctx, frame, box, { skeleton, angles, onVideo: false })) {
      ctx.fillStyle = "#94a3b8"; ctx.font = "14px sans-serif"; ctx.textAlign = "center";
      ctx.fillText("No one seen", W / 2, H / 2); return;
    }
    ctx.fillStyle = "#64748b"; ctx.font = "11px sans-serif"; ctx.textAlign = "left";
    ctx.fillText("Body points only, mirrored as the patient saw it", 8, H - 8);
  }, [frame, angles, skeleton]);
  return <canvas ref={ref} width={480} height={360} style={{ width: "100%", height: "auto", borderRadius: 10, border: `1px solid ${C.border}`, background: "#0f172a" }} />;
}

/**
 * The capture's video, mirrored as the patient saw themselves, with the body points and angles over it. `at` is the
 * review's time in recording ms; `startedAt` the recording's start (epoch ms), the clock the video's stretches use.
 */
export function VideoView({ src, meta, startedAt, at, playing, speed, frame, angles, skeleton, gapText, res = 640 }: {
  src: string; meta: VideoMeta; startedAt: number; at: number; playing: boolean; speed: number;
  frame: DecodedFrame | undefined; angles: AngleInfo | null; skeleton: boolean;
  /** What the picture says between filmed stretches (v0.73.0: the therapy player's words). */
  gapText?: [string, string];
  /** The overlay's width in pixels (v0.76.2: 1280 when the replay is expanded, so the angles stay sharp). */
  res?: number;
}) {
  const vRef = useRef<HTMLVideoElement>(null);
  const cRef = useRef<HTMLCanvasElement>(null);
  const vt = videoTimeAt(meta.segments, startedAt + at);

  // Keep the video at the review's moment: playing along at its speed, re-set when it drifts; still when paused.
  useEffect(() => {
    const v = vRef.current; if (!v) return;
    v.playbackRate = Math.min(4, Math.max(0.25, speed));
    if (vt == null) { if (!v.paused) v.pause(); return; }
    const drift = Math.abs(v.currentTime - vt);
    if (playing) {
      if (drift > 0.3) v.currentTime = vt;
      if (v.paused) void v.play().catch(() => {});
    } else {
      if (!v.paused) v.pause();
      if (drift > 0.04) v.currentTime = vt;
    }
  }, [vt, playing, speed]);

  // The overlay, drawn in the picture's own shape (the video keeps the camera's shape).
  useEffect(() => {
    const cv = cRef.current; if (!cv) return;
    const ctx = cv.getContext("2d"); if (!ctx) return;
    ctx.clearRect(0, 0, cv.width, cv.height);
    if (vt == null) {
      ctx.fillStyle = "rgba(15,23,42,0.72)"; ctx.fillRect(0, 0, cv.width, cv.height);
      const k = cv.width / 640;
      ctx.fillStyle = "#e2e8f0"; ctx.font = `600 ${Math.round(18 * k)}px ui-sans-serif, system-ui, sans-serif`; ctx.textAlign = "center";
      ctx.fillText(gapText?.[0] ?? "Between attempts: not filmed", cv.width / 2, cv.height / 2 - 6 * k);
      ctx.fillStyle = "#94a3b8"; ctx.font = `${Math.round(13 * k)}px ui-sans-serif, system-ui, sans-serif`;
      ctx.fillText(gapText?.[1] ?? "Only the calibration and the attempts are filmed", cv.width / 2, cv.height / 2 + 18 * k);
    }
    drawBody(ctx, frame, { x: 0, y: 0, w: cv.width, h: cv.height }, { skeleton, angles, onVideo: vt != null });
  }, [frame, angles, skeleton, vt, gapText, res]);

  const W = res, H = Math.round(W * (meta.height && meta.width ? meta.height / meta.width : 10 / 16));
  return (
    <div style={{ position: "relative", width: "100%", aspectRatio: `${W} / ${H}`, borderRadius: 10, overflow: "hidden", border: `1px solid ${C.border}`, background: "#000" }}>
      <video ref={vRef} src={src} muted playsInline preload="auto"
        style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "fill", transform: "scaleX(-1)" }} />
      <canvas ref={cRef} width={W} height={H} style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }} />
    </div>
  );
}
