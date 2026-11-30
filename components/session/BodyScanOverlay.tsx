"use client";

// ============================================================
// components/session/BodyScanOverlay.tsx
// ============================================================
// A sci-fi body scan over the camera (v0.24.0, testers' request: "so users
// feel something is happening at the camera level"). It plays when the patient
// does what feels like calibration: since v0.24.1 the quick check's "lift and
// hold" for arm exercises (the owner's run A-C37EA57B: it played on being
// placed, before anything was asked), and being placed for leg exercises: a glowing beam sweeps up and down the body, the tracked
// joints light up as the beam passes, corner brackets frame the body, and it
// ends on "SCAN COMPLETE" with a soft chime. Drawn mirrored like the camera
// preview, with the same mapping as PoseCanvasOverlay. Look only: it never
// changes what is measured.
// ============================================================

import { useEffect, useRef } from "react";
import type { PoseFrame } from "@/lib/types/pose";

export const SCAN_MS = 3000;      // the resting check's length
const DONE_MS = 1100;             // "scan complete" afterwards
const SWEEP_MS = 1500;            // one pass of the beam, top to bottom

const BONES: Array<[string, string]> = [
  ["left_shoulder", "right_shoulder"], ["left_shoulder", "left_elbow"], ["left_elbow", "left_wrist"],
  ["right_shoulder", "right_elbow"], ["right_elbow", "right_wrist"], ["left_shoulder", "left_hip"],
  ["right_shoulder", "right_hip"], ["left_hip", "right_hip"], ["left_hip", "left_knee"], ["left_knee", "left_ankle"],
  ["right_hip", "right_knee"], ["right_knee", "right_ankle"],
];

/** A soft rising hum at the start and a two-note chime at the end (Web Audio, quiet). */
function tone(kind: "start" | "done") {
  try {
    const AC = (window as any).AudioContext || (window as any).webkitAudioContext;
    if (!AC) return;
    const ac: AudioContext = (tone as any).ac ?? ((tone as any).ac = new AC());
    const t = ac.currentTime;
    const notes = kind === "start" ? [[220, 660, 0, 0.9]] : [[880, 880, 0, 0.18], [1320, 1320, 0.16, 0.35]];
    for (const [f0, f1, at, len] of notes) {
      const o = ac.createOscillator(), g = ac.createGain();
      o.type = "sine";
      o.frequency.setValueAtTime(f0, t + at);
      o.frequency.exponentialRampToValueAtTime(f1, t + at + len);
      g.gain.setValueAtTime(0.0001, t + at);
      g.gain.exponentialRampToValueAtTime(kind === "start" ? 0.035 : 0.05, t + at + 0.04);
      g.gain.exponentialRampToValueAtTime(0.0001, t + at + len);
      o.connect(g).connect(ac.destination);
      o.start(t + at);
      o.stop(t + at + len + 0.05);
    }
  } catch { /* no sound is fine */ }
}

export default function BodyScanOverlay({ frameRef, startedAt, durationMs = SCAN_MS, sound = true }: {
  /** The latest pose (a ref, read every animation frame). */
  frameRef: { current: PoseFrame | null };
  /** When the scan started (performance.now()); null hides it. */
  startedAt: number | null;
  /** How long the scan runs before "scan complete" (v0.24.1: the quick check's hold; may be shortened while running). */
  durationMs?: number;
  sound?: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const durRef = useRef(durationMs);
  durRef.current = durationMs;

  useEffect(() => {
    if (startedAt === null) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    let raf = 0, chimed = false;
    if (sound) tone("start");

    const draw = () => {
      const now = performance.now();
      const t = now - startedAt;
      const SCAN = durRef.current;
      const parent = canvas.parentElement;
      const W = parent?.clientWidth ?? 640, H = parent?.clientHeight ?? 420;
      const dpr = window.devicePixelRatio || 1;
      if (canvas.width !== Math.floor(W * dpr)) { canvas.width = Math.floor(W * dpr); canvas.style.width = `${W}px`; }
      if (canvas.height !== Math.floor(H * dpr)) { canvas.height = Math.floor(H * dpr); canvas.style.height = `${H}px`; }
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      if (t > SCAN + DONE_MS) return; // finished

      const done = t >= SCAN;
      if (done && !chimed) { chimed = true; if (sound) tone("done"); }
      const fade = done ? Math.max(0, 1 - (t - SCAN) / DONE_MS) : Math.min(1, t / 250);

      // Body box from the seen points (mirrored: x -> W - x).
      const lm = (frameRef.current?.landmarks ?? {}) as Record<string, { x: number; y: number; score?: number } | undefined>;
      const pts = Object.entries(lm).filter(([, p]) => p && (p.score ?? 1) >= 0.3)
        .map(([name, p]) => ({ name, x: W - p!.x * W, y: p!.y * H }));
      if (pts.length < 4) { raf = requestAnimationFrame(draw); return; }
      const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
      const pad = 0.06 * H;
      const x0 = Math.max(4, Math.min(...xs) - pad), x1 = Math.min(W - 4, Math.max(...xs) + pad);
      const y0 = Math.max(4, Math.min(...ys) - pad * 2.2), y1 = Math.min(H - 4, Math.max(...ys) + pad);
      const cyan = (a: number) => `rgba(94, 234, 255, ${a * fade})`;

      // Soft tint and scan lines inside the box.
      ctx.fillStyle = cyan(0.07);
      ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
      ctx.strokeStyle = cyan(0.08);
      ctx.lineWidth = 1;
      for (let y = y0; y < y1; y += 6) { ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x1, y); ctx.stroke(); }

      // Corner brackets.
      const c = Math.min(40, (x1 - x0) * 0.18);
      ctx.strokeStyle = cyan(0.95);
      ctx.lineWidth = 4;
      ctx.lineCap = "round";
      for (const [cx, cy, dx, dy] of [[x0, y0, 1, 1], [x1, y0, -1, 1], [x0, y1, 1, -1], [x1, y1, -1, -1]]) {
        ctx.beginPath(); ctx.moveTo(cx, cy + dy * c); ctx.lineTo(cx, cy); ctx.lineTo(cx + dx * c, cy); ctx.stroke();
      }

      // The beam: down then up, a bright line with a glow trailing behind it.
      const phase = (t % (2 * SWEEP_MS)) / SWEEP_MS;            // 0..2
      const down = phase < 1;
      const k = down ? phase : 2 - phase;
      const ease = 0.5 - 0.5 * Math.cos(Math.PI * k);
      const by = y0 + (y1 - y0) * ease;
      if (!done) {
        const trail = (y1 - y0) * 0.22 * (down ? -1 : 1);
        const g = ctx.createLinearGradient(0, by + trail, 0, by);
        g.addColorStop(0, cyan(0));
        g.addColorStop(1, cyan(0.35));
        ctx.fillStyle = g;
        ctx.fillRect(x0, Math.min(by, by + trail), x1 - x0, Math.abs(trail));
        ctx.shadowColor = "rgba(94,234,255,0.9)";
        ctx.shadowBlur = 18;
        ctx.strokeStyle = cyan(1);
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(x0 - 10, by); ctx.lineTo(x1 + 10, by); ctx.stroke();
        ctx.shadowBlur = 0;
      }

      // Joints and bones light up once the beam has passed them (all of them when done).
      const reached = (y: number) => done || t > SWEEP_MS || y <= by + 2;
      const at = new Map(pts.map((p) => [p.name, p]));
      ctx.lineWidth = 3;
      ctx.strokeStyle = cyan(0.85);
      for (const [a, b] of BONES) {
        const pa = at.get(a), pb = at.get(b);
        if (pa && pb && reached(pa.y) && reached(pb.y)) { ctx.beginPath(); ctx.moveTo(pa.x, pa.y); ctx.lineTo(pb.x, pb.y); ctx.stroke(); }
      }
      for (const p of pts) {
        if (!reached(p.y) || /eye|ear/.test(p.name)) continue;
        const pulse = 5 + 2.5 * Math.sin(now / 120 + p.y / 30);
        ctx.fillStyle = done ? `rgba(74, 222, 128, ${0.95 * fade})` : cyan(0.95);
        ctx.shadowColor = done ? "rgba(74,222,128,0.9)" : "rgba(94,234,255,0.9)";
        ctx.shadowBlur = 12;
        ctx.beginPath(); ctx.arc(p.x, p.y, pulse, 0, Math.PI * 2); ctx.fill();
        ctx.shadowBlur = 0;
      }

      // Label above the box.
      const pct = Math.min(100, Math.round((t / SCAN) * 100));
      const label = done ? "✓ SCAN COMPLETE" : `SCANNING… ${pct}%`;
      const fs = Math.max(16, Math.min(28, H * 0.04));
      ctx.font = `800 ${fs}px system-ui, sans-serif`;
      ctx.textAlign = "center";
      const lx = (x0 + x1) / 2, ly = Math.max(fs + 8, y0 - 12);
      const tw = ctx.measureText(label).width + 28;
      ctx.fillStyle = `rgba(8, 17, 31, ${0.75 * fade})`;
      ctx.beginPath(); (ctx as any).roundRect ? (ctx as any).roundRect(lx - tw / 2, ly - fs - 6, tw, fs + 16, 10) : ctx.rect(lx - tw / 2, ly - fs - 6, tw, fs + 16); ctx.fill();
      ctx.fillStyle = done ? `rgba(74, 222, 128, ${fade})` : cyan(1);
      ctx.fillText(label, lx, ly);

      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [startedAt, frameRef, sound]);

  if (startedAt === null) return null;
  return <canvas ref={canvasRef} aria-hidden="true" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", pointerEvents: "none" }} />;
}
