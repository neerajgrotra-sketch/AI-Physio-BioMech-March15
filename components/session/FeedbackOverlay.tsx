"use client";

// ============================================================
// components/session/FeedbackOverlay.tsx
// ============================================================
// "How was today's session?" at the end (v0.24.2, the physio's request). v0.35.0 (the owner: the on-screen faces
// tested poorly; voice raises privacy and noise problems; two choices are better): answered with the body, from
// where the patient sits or stands: raise a hand = it felt good; keep both hands down = it felt hard
// (lib/session/handRaise.ts TwoChoiceRaise). Nothing counts until `listen` (the question has been asked). Each
// choice's tile fills as it is being chosen; a click or touch on a tile picks it too (a touch screen in a clinic).
// ============================================================

import { useEffect, useRef, useState } from "react";
import type { PoseFrame } from "@/lib/types/pose";
import { TwoChoiceRaise, type TwoChoice } from "@/lib/session/handRaise";

export type Feedback = "great" | "okay" | "hard";
const SAVED: Record<TwoChoice, Feedback> = { good: "great", hard: "hard" };

export default function FeedbackOverlay({ frameRef, listen, onPick }: {
  frameRef: { current: PoseFrame | null };
  listen: boolean;
  onPick: (f: Feedback, how: "hand" | "touch") => void;
}) {
  const choiceRef = useRef(new TwoChoiceRaise());
  const listenRef = useRef(listen);
  listenRef.current = listen;
  const doneRef = useRef<TwoChoice | null>(null);
  const [view, setView] = useState({ good: 0, hard: 0, picked: null as TwoChoice | null });

  useEffect(() => {
    let raf = 0, lastShown = 0;
    const tick = (now: number) => {
      const step = choiceRef.current.update(now, frameRef.current, listenRef.current);
      if (step.picked && !doneRef.current) {
        doneRef.current = step.picked;
        onPick(SAVED[step.picked], "hand");
      }
      if (now - lastShown > 80 || step.picked) {
        lastShown = now;
        setView({ good: step.good, hard: step.hard, picked: doneRef.current });
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [frameRef, onPick]);

  const touch = (c: TwoChoice) => {
    if (doneRef.current) return;
    doneRef.current = c;
    setView((v) => ({ ...v, picked: c }));
    onPick(SAVED[c], "touch");
  };

  const tile = (c: TwoChoice, emoji: string, title: string, how: string, p: number, color: string) => {
    const chosen = view.picked === c;
    const fill = chosen ? 1 : p;
    return (
      <button type="button" onClick={() => touch(c)} aria-label={`${title}: ${how}`} style={{
        position: "relative", overflow: "hidden", flex: "1 1 0", minWidth: 0, cursor: "pointer",
        display: "flex", flexDirection: "column", alignItems: "center", gap: 6, padding: "16px 14px",
        borderRadius: 22, border: `3px solid ${chosen ? color : "rgba(157,184,255,0.7)"}`,
        background: "rgba(8,17,31,0.84)", color: "#fff", fontFamily: "system-ui, sans-serif",
        opacity: view.picked && !chosen ? 0.45 : 1,
      }}>
        {/* How far this choice has been made: the tile fills from the bottom. */}
        <span aria-hidden="true" style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: `${Math.round(fill * 100)}%`,
          background: color, opacity: 0.32, transition: "height 0.1s linear" }} />
        <span style={{ position: "relative", fontSize: "clamp(40px, 5vw, 64px)", lineHeight: 1 }}>{emoji}</span>
        <span style={{ position: "relative", fontSize: "clamp(20px, 2.2vw, 30px)", fontWeight: 800 }}>{title}</span>
        <span style={{ position: "relative", fontSize: "clamp(15px, 1.5vw, 20px)", color: "#C9D2EE", fontWeight: 600 }}>{how}</span>
      </button>
    );
  };

  return (
    <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", justifyContent: "space-between", padding: 14, pointerEvents: "none" }}>
      <div style={{ textAlign: "center" }}>
        <span style={{ display: "inline-block", padding: "10px 20px", borderRadius: 14, background: "rgba(8,17,31,0.82)", border: "2px solid #9DB8FF",
          color: "#fff", fontWeight: 800, fontFamily: "system-ui, sans-serif", fontSize: "clamp(18px, 2.4vw, 30px)" }}>
          {view.picked ? "Thank you!" : "How was today's session?"}
        </span>
      </div>
      <div style={{ display: "flex", gap: 14, pointerEvents: "auto" }}>
        {tile("good", "🙌", "Felt good", "Raise a hand", view.good, "#4ADE80")}
        {tile("hard", "😮‍💨", "Felt hard", "Keep your hands down", view.hard, "#F0B429")}
      </div>
    </div>
  );
}
