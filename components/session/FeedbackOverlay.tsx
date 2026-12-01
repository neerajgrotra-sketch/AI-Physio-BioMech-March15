"use client";

// ============================================================
// components/session/FeedbackOverlay.tsx
// ============================================================
// "How was your session?" at the end (v0.24.2, the physio's request): three
// faces on the camera beside the patient (lib/session/handChoice.ts), picked by
// holding a hand on one until its ring fills, or by a click / touch, which fills
// the same ring (a touch screen in a clinic works the same way). Drawn on a
// canvas over the camera in display coordinates, mirrored like the preview.
// ============================================================

import { useEffect, useRef, useState } from "react";
import type { PoseFrame } from "@/lib/types/pose";
import { HandChoice } from "@/lib/session/handChoice";
// v0.28.3: a touch or click picks the face after a short fill that further taps never restart.
const TOUCH_FILL_MS = 400;

export type Feedback = "great" | "okay" | "hard";
export const FEEDBACK: Array<{ id: Feedback; emoji: string; label: string }> = [
  { id: "great", emoji: "😊", label: "Great" },
  { id: "okay", emoji: "😐", label: "Okay" },
  { id: "hard", emoji: "😞", label: "Hard" },
];

export default function FeedbackOverlay({ frameRef, side, onPick }: {
  frameRef: { current: PoseFrame | null };
  side: "left" | "right";
  onPick: (f: Feedback, how: "hand" | "touch") => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const choiceRef = useRef(new HandChoice(FEEDBACK.length, side));
  const clickRef = useRef<{ i: number; at: number } | null>(null);
  const doneRef = useRef<number | null>(null);
  const [, setTick] = useState(0);

  useEffect(() => {
    let raf = 0;
    const draw = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const parent = canvas.parentElement;
      const Wd = parent?.clientWidth ?? 640, Hd = parent?.clientHeight ?? 420;
      const dpr = window.devicePixelRatio || 1;
      if (canvas.width !== Math.floor(Wd * dpr)) canvas.width = Math.floor(Wd * dpr);
      if (canvas.height !== Math.floor(Hd * dpr)) canvas.height = Math.floor(Hd * dpr);
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, Wd, Hd);
      const now = performance.now();
      const hand = choiceRef.current.update(now, frameRef.current);
      const click = clickRef.current;
      const progress = hand.progress.map((p, i) => (click && click.i === i ? Math.max(p, Math.min(1, (now - click.at) / TOUCH_FILL_MS)) : p));
      const picked = doneRef.current ?? (hand.picked ?? (click && progress[click.i] >= 1 ? click.i : null));
      if (picked !== null && doneRef.current === null) {
        doneRef.current = picked;
        onPick(FEEDBACK[picked].id, hand.picked !== null ? "hand" : "touch");
      }
      const buttons = choiceRef.current.buttons;
      if (buttons) {
        buttons.forEach((b, i) => {
          // Buttons are in the frame's display coordinates; the canvas maps them like PoseCanvasOverlay.
          const cx = b.x * Wd, cy = b.y * Hd, r = Math.max(26, b.r * Hd);
          const chosen = doneRef.current === i;
          ctx.fillStyle = chosen ? "rgba(74,222,128,0.35)" : "rgba(8,17,31,0.78)";
          ctx.strokeStyle = "#9DB8FF";
          ctx.lineWidth = 4;
          ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
          ctx.strokeStyle = "rgba(255,255,255,0.28)";
          ctx.lineWidth = 10;
          ctx.beginPath(); ctx.arc(cx, cy, r + 9, 0, Math.PI * 2); ctx.stroke();
          const p = chosen ? 1 : progress[i];
          if (p > 0) {
            ctx.strokeStyle = "#4ADE80";
            ctx.lineCap = "round";
            ctx.beginPath(); ctx.arc(cx, cy, r + 9, -Math.PI / 2, -Math.PI / 2 + p * Math.PI * 2); ctx.stroke();
          }
          ctx.textAlign = "center";
          ctx.font = `${Math.round(r * 0.95)}px system-ui, sans-serif`;
          ctx.fillText(FEEDBACK[i].emoji, cx, cy + r * 0.33);
          ctx.font = `700 ${Math.max(14, Math.round(r * 0.36))}px system-ui, sans-serif`;
          ctx.fillStyle = "#fff";
          // The label sits on the inside of each button (towards the patient).
          const outward = (b.side ?? side) === "right" ? 1 : -1;
          const lx = cx - outward * (r + 22);
          ctx.textAlign = outward > 0 ? "right" : "left";
          ctx.fillText(FEEDBACK[i].label, lx, cy + 6);
        });
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [frameRef, onPick, side]);

  // A click or touch near a face starts its ring.
  const onPointer = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const buttons = choiceRef.current.buttons;
    if (!buttons || doneRef.current !== null || clickRef.current) return; // the first touch counts; more taps don't restart it
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left, y = e.clientY - rect.top;
    const i = buttons.findIndex((b) => Math.hypot(x - b.x * rect.width, y - b.y * rect.height) <= Math.max(26, b.r * rect.height) * 1.6);
    if (i >= 0) { clickRef.current = { i, at: performance.now() }; setTick((t) => t + 1); }
  };

  return (
    <div style={{ position: "absolute", inset: 0 }}>
      <div style={{ position: "absolute", top: 14, left: 0, right: 0, textAlign: "center", pointerEvents: "none" }}>
        <span style={{ display: "inline-block", padding: "10px 18px", borderRadius: 14, background: "rgba(8,17,31,0.78)", border: "2px solid #9DB8FF",
          color: "#fff", fontWeight: 800, fontFamily: "system-ui, sans-serif", fontSize: "clamp(18px, 2.4vw, 28px)" }}>How was today&apos;s session? Touch a face</span>
      </div>
      <canvas ref={canvasRef} onPointerDown={onPointer} aria-label="How was today's session? Great, okay or hard"
        style={{ position: "absolute", inset: 0, width: "100%", height: "100%", cursor: "pointer" }} />
    </div>
  );
}
