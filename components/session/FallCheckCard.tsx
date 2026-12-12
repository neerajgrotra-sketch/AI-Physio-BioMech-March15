"use client";
// ============================================================
// components/session/FallCheckCard.tsx
// ============================================================
// After a possible fall (v0.82.0, lib/conductor/goals/fall.ts): the coach panel asks "Are you all right?", with a big
// I'm okay button (or the space bar / Enter), the raised hand's progress, and who to call if they need help. The
// owner's decision 4: pause and ask on screen only; Rehably never calls anyone and is not a safety device.
// ============================================================

import { useEffect } from "react";

export default function FallCheckCard({ raise, onOkay, isMobile }: { raise: number; onOkay: () => void; isMobile: boolean }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === " " || e.key === "Enter") { e.preventDefault(); onOkay(); } };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onOkay]);
  return (
    <div role="alertdialog" aria-label="Are you all right?" style={{
      position: "absolute", inset: 0, zIndex: 6, borderRadius: 16, background: "#141A2E",
      display: "flex", flexDirection: "column", justifyContent: "center", gap: isMobile ? 12 : 20, padding: isMobile ? 16 : 28,
    }}>
      <div style={{ fontSize: isMobile ? 13 : 16, fontWeight: 700, letterSpacing: "0.08em", color: "#9DB8FF" }}>YOUR COACH · SESSION PAUSED</div>
      <div style={{ background: "#F0B429", color: "#1A1200", borderRadius: 20, padding: isMobile ? "14px 16px" : "22px 24px" }}>
        <div style={{ fontSize: isMobile ? 24 : "clamp(28px, 2.6vw, 42px)", fontWeight: 800, lineHeight: 1.15 }}>Are you all right?</div>
        <div style={{ fontSize: isMobile ? 17 : 22, marginTop: 8, lineHeight: 1.3 }}>If you're okay, raise a hand, or press I'm okay.</div>
      </div>
      <div aria-label="Raised hand" style={{ height: 10, borderRadius: 5, background: "rgba(255,255,255,0.12)", overflow: "hidden", opacity: raise > 0 ? 1 : 0.4 }}>
        <div style={{ width: `${Math.round(raise * 100)}%`, height: "100%", background: "#3FB950", transition: "width 0.1s linear" }} />
      </div>
      <button onClick={onOkay} autoFocus style={{
        alignSelf: "flex-start", background: "#3FB950", color: "#08240F", border: "none", borderRadius: 16,
        padding: isMobile ? "14px 28px" : "18px 40px", fontSize: isMobile ? 20 : 26, fontWeight: 800, cursor: "pointer",
      }}>
        I'm okay
      </button>
      <div style={{ fontSize: isMobile ? 16 : 20, color: "#C9D2EE", lineHeight: 1.35 }}>
        If you're hurt or need help, call someone you trust, or call 911. Don't get up until you feel ready.
      </div>
    </div>
  );
}
