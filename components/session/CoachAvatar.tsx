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
import { COACH, COACH_NAME, GUIDE_FROM_MOVES, blinkAt, captionAt, sentenceAt, gestureAt, pointAt, talkEnvelope, waveAt } from "@/lib/coach/leena";
import { isAudible, mouthLevel, sayingNow } from "@/lib/voice/voice";

/** How long the chair takes to slide in before she sits. */
const CHAIR_MS = 1100;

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
export function LeenaCanvas({ waveKey, pointKey, seated = false, fullBody = false, raiseHand = false, style }: {
  waveKey?: number | string; pointKey?: number | string; seated?: boolean;
  /** v0.35.0: she holds her hand up, showing the patient the gesture that answers her question. */
  raiseHand?: boolean;
  /** v0.34.0: the whole figure (the positioning panel), so the chair she sits on shows. */
  fullBody?: boolean; style?: React.CSSProperties;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const waveStartRef = useRef(0);
  // v0.34.0 (the owner: "pulls a chair and sits if the user prefers to sit"): when `seated` turns on, a chair slides in
  // beside her (CHAIR_MS), then she sits on it; standing up again, the chair goes.
  const sitStartRef = useRef<number | null>(null);
  const seatedRef = useRef(seated);
  seatedRef.current = seated;
  const raiseRef = useRef(raiseHand);
  raiseRef.current = raiseHand;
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
    let last = t0, env = 0;
    const tick = (now: number) => {
      // v0.32.0: talking hands while sound plays (lib/coach/leena.ts gestureAt).
      env = talkEnvelope(env, isAudible(), Math.min(100, now - last));
      if (seatedRef.current) sitStartRef.current ??= now; else sitStartRef.current = null;
      const sitT = sitStartRef.current === null ? null : now - sitStartRef.current;
      const sittingNow = sitT !== null && sitT >= CHAIR_MS;
      last = now;
      const cv = canvasRef.current;
      const ctx = cv?.getContext("2d");
      if (cv && ctx) {
        const W = 600, H = 600;
        if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
        const t = now - t0;
        const waved = waveAt(now - waveStartRef.current);
        // Showing the answer gesture: her hand held up, rocking a little so it catches the eye.
        const wave = raiseRef.current ? { lift: 1, swing: 0.25 * Math.sin(t / 380) } : waved;
        ctx.clearRect(0, 0, W, H);
        drawExampleCard({
          ctx, W, H, full: true, character: COACH.character, title: "",
          fromMoves: GUIDE_FROM_MOVES,
          armDeg: 0, targetDeg: 180, seated: sittingNow, side: "right",
          chairIn: sitT !== null && !sittingNow ? sitT / CHAIR_MS : undefined,
          yawDeg: 6 * Math.sin(t / 2300), caption: "", rgb: { r: 96, g: 190, b: 250 },
          showTargetLine: false, closeUp: !fullBody, scale: fullBody ? 1.18 : 1,
          wave: wave.lift > 0 ? wave : undefined,
          point: wave.lift > 0 ? undefined : pointAt(now - pointStartRef.current),
          gesture: wave.lift > 0 ? undefined : gestureAt(t, env),
          talk: mouthLevel(now),
          blink: blinkAt(t),
        });
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [fullBody]);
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
      // v0.108.2 (the owner: the words were behind her voice): the sentence the sound has reached, from the audio's
      // own progress; between lines the last one stays. The guessed pace only when the progress isn't known.
      const heard = sayingNow();
      const c = heard ? sentenceAt(heard.text, heard.at) : isAudible() || !shown ? captionAt(sp.text, sp.ms) : shown;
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
      {/* v0.32.0 (the owner: the greeting showed her words as plain text under her, the positioning screen in a speech
          bubble): the same speech bubble here, its tail pointing up at her. */}
      <LeenaCanvas waveKey={waveKey} seated={seated}
        style={{ width: "100%", flex: "1 1 0", minHeight: isMobile ? 150 : 200, maxHeight: isMobile ? 240 : 400, borderRadius: 16 }} />
      <div aria-live="polite" style={{
        position: "relative", alignSelf: "stretch", maxWidth: 680, margin: "6px auto 0", boxSizing: "border-box", flexShrink: 0,
        minHeight: isMobile ? 64 : 92, display: "flex", alignItems: "center", justifyContent: "center",
        background: "#EEF3FF", color: "#14204A", borderRadius: 22, padding: isMobile ? "12px 16px" : "18px 24px",
        boxShadow: "0 6px 24px rgba(0,0,0,0.25)", opacity: caption ? 1 : 0.0, transition: "opacity 0.25s ease",
      }}>
        <span aria-hidden="true" style={{ position: "absolute", top: -13, left: "50%", marginLeft: -13, width: 0, height: 0,
          borderLeft: "13px solid transparent", borderRight: "13px solid transparent", borderBottom: "14px solid #EEF3FF" }} />
        <span style={{ fontSize: isMobile ? 18 : "clamp(20px, 1.8vw, 28px)", fontWeight: 700, lineHeight: 1.3, textAlign: "center" }}>{caption}</span>
      </div>
      {footer}
    </div>
  );
}
