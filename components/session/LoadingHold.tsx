"use client";
// ============================================================
// components/session/LoadingHold.tsx
// ============================================================
// v0.28.5 (the owner: "users can hardly see the Rehably animation, and sometimes the session loads very fast"):
// keeps the loading screen up for at least `MIN_MS` since the page started loading, then fades it out over
// `FADE_MS`, over the session screen that is already there underneath. The server's loading.tsx shows it first; this
// carries it on seamlessly once the page arrives, so a fast load still shows the brand for a moment instead of a flash.
// Skipped for anyone who prefers reduced motion (they get the page straight away).
// ============================================================

import { useEffect, useState } from "react";
import SessionLoading from "@/components/session/SessionLoading";
import { FADE_MS, holdFor } from "@/lib/session/loadingHold";

export default function LoadingHold() {
  const [phase, setPhase] = useState<"show" | "fade" | "gone">("show");
  useEffect(() => {
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) { setPhase("gone"); return; }
    const t1 = window.setTimeout(() => setPhase("fade"), holdFor(performance.now()));
    return () => window.clearTimeout(t1);
  }, []);
  useEffect(() => {
    if (phase !== "fade") return;
    const t2 = window.setTimeout(() => setPhase("gone"), FADE_MS);
    return () => window.clearTimeout(t2);
  }, [phase]);
  if (phase === "gone") return null;
  return (
    <div aria-hidden={phase === "fade"} style={{
      position: "fixed", inset: 0, zIndex: 9999, transition: `opacity ${FADE_MS}ms ease`,
      opacity: phase === "fade" ? 0 : 1, pointerEvents: phase === "fade" ? "none" : "auto",
    }}>
      <SessionLoading />
    </div>
  );
}
