"use client";
// ============================================================
// components/session/StopCheckCard.tsx
// ============================================================
// The stop signal (v0.83.0, lib/conductor/goals/stop.ts): arms crossed and held paused the session; the coach panel
// asks "Do you want to stop?", shows the crossed arms filling toward ending, and offers End session and Carry on
// (Enter / space carry on, Escape ends).
// ============================================================

import { useEffect } from "react";

export default function StopCheckCard({ confirm, onAnswer, isMobile }: {
  confirm: number; onAnswer: (c: "end" | "carry") => void; isMobile: boolean;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === " " || e.key === "Enter") { e.preventDefault(); onAnswer("carry"); }
      else if (e.key === "Escape") { e.preventDefault(); onAnswer("end"); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onAnswer]);
  const btn = (bg: string, fg: string) => ({
    background: bg, color: fg, border: "none", borderRadius: 16, cursor: "pointer", fontWeight: 800,
    padding: isMobile ? "14px 22px" : "18px 34px", fontSize: isMobile ? 19 : 24,
  });
  return (
    <div role="alertdialog" aria-label="Do you want to stop?" style={{
      position: "absolute", inset: 0, zIndex: 6, borderRadius: 16, background: "#141A2E",
      display: "flex", flexDirection: "column", justifyContent: "center", gap: isMobile ? 12 : 20, padding: isMobile ? 16 : 28,
    }}>
      <div style={{ fontSize: isMobile ? 13 : 16, fontWeight: 700, letterSpacing: "0.08em", color: "#9DB8FF" }}>YOUR COACH · SESSION PAUSED</div>
      <div style={{ background: "#9DB8FF", color: "#0B1430", borderRadius: 20, padding: isMobile ? "14px 16px" : "22px 24px" }}>
        <div style={{ fontSize: isMobile ? 24 : "clamp(28px, 2.6vw, 42px)", fontWeight: 800, lineHeight: 1.15 }}>Do you want to stop?</div>
        <div style={{ fontSize: isMobile ? 17 : 22, marginTop: 8, lineHeight: 1.3 }}>
          Keep your arms crossed to end the session, or put them down to carry on.
        </div>
      </div>
      <div aria-label="Arms kept crossed" style={{ height: 10, borderRadius: 5, background: "rgba(255,255,255,0.12)", overflow: "hidden", opacity: confirm > 0 ? 1 : 0.4 }}>
        <div style={{ width: `${Math.round(confirm * 100)}%`, height: "100%", background: "#F0B429", transition: "width 0.1s linear" }} />
      </div>
      <div style={{ display: "flex", gap: 14, flexWrap: "wrap" }}>
        <button autoFocus onClick={() => onAnswer("carry")} style={btn("#3FB950", "#08240F")}>Carry on</button>
        <button onClick={() => onAnswer("end")} style={btn("rgba(255,255,255,0.12)", "#E6ECFF")}>End session</button>
      </div>
      <div style={{ fontSize: isMobile ? 15 : 18, color: "#C9D2EE", lineHeight: 1.35 }}>
        Ending saves your session, so you can finish it another time.
      </div>
    </div>
  );
}
