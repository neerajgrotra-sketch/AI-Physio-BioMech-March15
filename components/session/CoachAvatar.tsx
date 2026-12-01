"use client";
// ============================================================
// components/session/CoachAvatar.tsx
// ============================================================
// Leena, the coach, on screen (v0.27.0, the owner's request): the guide figure as a
// character who waves hello and talks. Her mouth moves while the voice speaks, she
// blinks and sways a little, and she waves when she appears and whenever `waveKey`
// changes. Under her, one sentence at a time of what she is saying (`text`), roughly
// with the voice, instead of the whole paragraph. Timing rules: lib/coach/leena.ts.
// ============================================================

import { useEffect, useRef, useState } from "react";
import { drawExampleCard } from "@/lib/pose/exampleCard";
import { COACH_NAME, blinkAt, captionAt, pointAt, waveAt } from "@/lib/coach/leena";
import { isAudible, mouthLevel } from "@/lib/voice/voice";

type Props = {
  /** What she is saying (the full text); shown a sentence at a time. */
  text: string;
  /** Change it to make her wave again. */
  waveKey?: number | string;
  seated?: boolean;
  isMobile?: boolean;
  /** A line shown under the caption (a streak, last time). */
  footer?: React.ReactNode;
};

/**
 * v0.28.6: Leena alone, animated (waves when she appears and when `waveKey` changes, points toward the camera
 * picture for a moment when `pointKey` changes, talks with the voice, blinks, sways). Used by CoachAvatar and by the
 * positioning panel, where she stands beside a speech bubble with the instruction.
 */
export function LeenaCanvas({ waveKey, pointKey, seated = false, style }: {
  waveKey?: number | string; pointKey?: number | string; seated?: boolean; style?: React.CSSProperties;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const waveStartRef = useRef(0);
  const pointStartRef = useRef(-1e9);
  const firstPoint = useRef(true);
  useEffect(() => { waveStartRef.current = performance.now(); }, [waveKey]);
  useEffect(() => {
    if (firstPoint.current) { firstPoint.current = false; if (pointKey === undefined) return; }
    pointStartRef.current = performance.now();
  }, [pointKey]);
  useEffect(() => {
    let raf = 0;
    const t0 = performance.now();
    const tick = (now: number) => {
      const cv = canvasRef.current;
      const ctx = cv?.getContext("2d");
      if (cv && ctx) {
        const W = 600, H = 600;
        if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
        const t = now - t0;
        const wave = waveAt(now - waveStartRef.current);
        ctx.clearRect(0, 0, W, H);
        drawExampleCard({
          ctx, W, H, full: true, character: "woman", title: "",
          armDeg: 0, targetDeg: 180, seated, side: "right",
          yawDeg: 6 * Math.sin(t / 2300), caption: "", rgb: { r: 96, g: 190, b: 250 },
          showTargetLine: false, closeUp: true,
          wave: wave.lift > 0 ? wave : undefined,
          point: wave.lift > 0 ? undefined : pointAt(now - pointStartRef.current),
          talk: mouthLevel(now),
          blink: blinkAt(t),
        });
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [seated]);
  return <canvas ref={canvasRef} aria-label={`${COACH_NAME}, your coach`} style={{ objectFit: "contain", ...style }} />;
}

export default function CoachAvatar({ text, waveKey, seated = false, isMobile = false, footer }: Props) {
  const [caption, setCaption] = useState("");
  const spokenRef = useRef({ ms: 0, text: "" });
  const textRef = useRef(text);
  textRef.current = text;

  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    let shown = "";
    const tick = (now: number) => {
      const dt = Math.min(100, now - last);
      last = now;
      // The caption follows the voice, only while sound really plays: time spent speaking this text (a longer text
      // that starts with the old one carries on where it was).
      const sp = spokenRef.current;
      if (!textRef.current.startsWith(sp.text)) sp.ms = 0;
      sp.text = textRef.current;
      if (isAudible()) sp.ms += dt;
      const c = captionAt(sp.text, sp.ms);
      if (c !== shown) { shown = c; setCaption(c); }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: isMobile ? 8 : 12, width: "100%", height: "100%", minHeight: 0 }}>
      <div style={{ fontSize: isMobile ? 13 : 16, fontWeight: 700, letterSpacing: "0.08em", color: "#9DB8FF", alignSelf: "flex-start" }}>
        {COACH_NAME.toUpperCase()} · YOUR COACH
      </div>
      <LeenaCanvas waveKey={waveKey} seated={seated}
        style={{ width: "100%", flex: "1 1 auto", minHeight: isMobile ? 160 : 220, maxHeight: isMobile ? 260 : 460, borderRadius: 16 }} />
      <div aria-live="polite" style={{ minHeight: isMobile ? 48 : 70, fontSize: isMobile ? 18 : "clamp(20px, 1.8vw, 28px)", fontWeight: 600, color: "#E6ECFF", lineHeight: 1.35, textAlign: "center", maxWidth: 640 }}>
        {caption}
      </div>
      {footer}
    </div>
  );
}
