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
import { angleJoints, angleTone, type JointSpec, type Tone } from "@/lib/library/videoOverlay";

const BONES: Array<[string, string]> = [
  ["left_shoulder", "right_shoulder"], ["left_shoulder", "left_elbow"], ["left_elbow", "left_wrist"],
  ["right_shoulder", "right_elbow"], ["right_elbow", "right_wrist"], ["left_shoulder", "left_hip"],
  ["right_shoulder", "right_hip"], ["left_hip", "right_hip"], ["left_hip", "left_knee"], ["left_knee", "left_ankle"],
  ["right_hip", "right_knee"], ["right_knee", "right_ankle"], ["left_ear", "left_eye"], ["right_ear", "right_eye"],
  ["left_eye", "nose"], ["right_eye", "nose"],
];
const TONE: Record<Tone, string> = { below: "#94a3b8", rising: "#fbbf24", target: "#22c55e", none: "#64748b" };

export type AngleInfo = {
  slug: string;
  /** The engine's measurement now (bilateral: the lower arm or knee). */
  value: number | null;
  /** Each side's own reading, when the exercise has sides. */
  sides: { right: number | null; left: number | null } | null;
  lines: { start: number; target: number };
};

type Pt = { x: number; y: number; ok: boolean };

/** Draws the body points (mirrored, as the patient saw it) into the box, and the angles if asked. */
export function drawBody(ctx: CanvasRenderingContext2D, frame: DecodedFrame | undefined, box: { x: number; y: number; w: number; h: number },
  o: { skeleton: boolean; angles: AngleInfo | null; onVideo: boolean }) {
  if (!frame || !frame.frame.personDetected) return false;
  const pts = new Map<string, Pt>();
  for (const [name, l] of Object.entries(frame.frame.landmarks)) {
    if (l) pts.set(name, { x: box.x + (1 - l.x) * box.w, y: box.y + l.y * box.h, ok: (l.score ?? 0) >= 0.35 });
  }
  const mid = (a: string, b: string, name: string) => {
    const p = pts.get(a), q = pts.get(b);
    if (p && q) pts.set(name, { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2, ok: p.ok && q.ok });
  };
  mid("left_hip", "right_hip", "mid_hip"); mid("left_shoulder", "right_shoulder", "mid_shoulder");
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
  if (o.angles) drawAngles(ctx, pts, o.angles, unit, box);
  return true;
}

function drawAngles(ctx: CanvasRenderingContext2D, pts: Map<string, Pt>, a: AngleInfo, unit: number, box: { x: number; y: number; w: number; h: number }) {
  const joints = angleJoints(a.slug);
  for (const j of joints) {
    const side = j.at.startsWith("left") ? "left" : j.at.startsWith("right") ? "right" : null;
    const v = side && a.sides && joints.length > 1 ? a.sides[side] : a.value;
    arc(ctx, pts, j, v, angleTone(v, a.lines), unit);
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

function arc(ctx: CanvasRenderingContext2D, pts: Map<string, Pt>, j: JointSpec, v: number | null, tone: Tone, unit: number) {
  const p = pts.get(j.at); if (!p || !p.ok) return;
  const dir = (name: string): { x: number; y: number } | null => {
    if (name === "down") return { x: 0, y: 1 };
    if (name === "up") return { x: 0, y: -1 };
    const q = pts.get(name); if (!q || !q.ok) return null;
    const dx = q.x - p.x, dy = q.y - p.y, n = Math.hypot(dx, dy);
    return n > 1 ? { x: dx / n, y: dy / n } : null;
  };
  const f = dir(j.from), t = dir(j.to); if (!f || !t) return;
  const r = unit * 9;
  const a1 = Math.atan2(f.y, f.x);
  let d = Math.atan2(t.y, t.x) - a1;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  const col = TONE[tone];
  // The reference line (straight down or up) when it isn't a body segment.
  if (j.from === "down" || j.from === "up") {
    ctx.setLineDash([unit * 1.5, unit * 1.5]); ctx.strokeStyle = "rgba(248,250,252,0.7)"; ctx.lineWidth = unit * 0.6;
    ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x + f.x * r * 1.5, p.y + f.y * r * 1.5); ctx.stroke(); ctx.setLineDash([]);
  }
  ctx.fillStyle = col + "40"; ctx.strokeStyle = col; ctx.lineWidth = unit * 0.8;
  ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.arc(p.x, p.y, r, a1, a1 + d, d < 0); ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.arc(p.x, p.y, r, a1, a1 + d, d < 0); ctx.stroke();
  if (v == null) return;
  // The number just outside the arc, along its middle.
  const am = a1 + d / 2, lx = p.x + Math.cos(am) * r * 1.75, ly = p.y + Math.sin(am) * r * 1.75;
  const fs = Math.round(unit * 5.5);
  ctx.font = `700 ${fs}px ui-sans-serif, system-ui, sans-serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  const label = `${Math.round(v)}°`;
  const w = ctx.measureText(label).width + fs * 0.6;
  ctx.fillStyle = "rgba(15,23,42,0.8)"; roundRect(ctx, lx - w / 2, ly - fs * 0.7, w, fs * 1.4, fs * 0.3); ctx.fill();
  ctx.fillStyle = col; ctx.fillText(label, lx, ly + 1);
  ctx.textBaseline = "alphabetic";
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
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
export function VideoView({ src, meta, startedAt, at, playing, speed, frame, angles, skeleton, gapText }: {
  src: string; meta: VideoMeta; startedAt: number; at: number; playing: boolean; speed: number;
  frame: DecodedFrame | undefined; angles: AngleInfo | null; skeleton: boolean;
  /** What the picture says between filmed stretches (v0.73.0: the therapy player's words). */
  gapText?: [string, string];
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
      ctx.fillStyle = "#e2e8f0"; ctx.font = "600 18px ui-sans-serif, system-ui, sans-serif"; ctx.textAlign = "center";
      ctx.fillText(gapText?.[0] ?? "Between attempts: not filmed", cv.width / 2, cv.height / 2 - 6);
      ctx.fillStyle = "#94a3b8"; ctx.font = "13px ui-sans-serif, system-ui, sans-serif";
      ctx.fillText(gapText?.[1] ?? "Only the calibration and the attempts are filmed", cv.width / 2, cv.height / 2 + 18);
    }
    drawBody(ctx, frame, { x: 0, y: 0, w: cv.width, h: cv.height }, { skeleton, angles, onVideo: vt != null });
  }, [frame, angles, skeleton, vt, gapText]);

  const W = 640, H = Math.round(W * (meta.height && meta.width ? meta.height / meta.width : 10 / 16));
  return (
    <div style={{ position: "relative", width: "100%", aspectRatio: `${W} / ${H}`, borderRadius: 10, overflow: "hidden", border: `1px solid ${C.border}`, background: "#000" }}>
      <video ref={vRef} src={src} muted playsInline preload="auto"
        style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "fill", transform: "scaleX(-1)" }} />
      <canvas ref={cRef} width={W} height={H} style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }} />
    </div>
  );
}
