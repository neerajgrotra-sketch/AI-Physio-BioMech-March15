"use client";

// ============================================================
// components/session/AngleCheck.tsx: check the app's angle against an instrument (v0.76.0)
// ============================================================
// Shown on the camera with the measured angles (Coach Lab `showAnglesLive`, for testing and validation, not patients),
// only in a real session. "📏 Check" (or the C key) keeps the app's readings at that very moment (lib/review/
// angleChecks.ts `snapshotOf`: every joint shown, the number counted, view, posture, rep stage, the 17 body points);
// the session carries on. A small card then asks which joint was measured (the counted one first), the instrument's
// reading and which instrument, with an optional note: Enter saves (app/api/session/angle-check), Esc drops it.
// After saving it says the difference ("App 92° · goniometer 95° · −3.0°") and how many checks this session.
// ============================================================

import { useCallback, useEffect, useRef, useState } from "react";
import type { PoseFrame } from "@/lib/types/pose";
import type { ExercisePrescription } from "@/lib/types/exercise";
import type { RuntimeRepState } from "@/lib/engine/runtimeTypes";
import { getEffectiveActiveMetricValue } from "@/lib/interpreter/movementInterpreter";
import { REC_LANDMARKS } from "@/lib/testing/recording";
import {
  defaultJoint, diffOf, INSTRUMENT_WORDS, INSTRUMENTS, MAX_NOTE, signed, snapshotOf, type Instrument, type Snapshot,
} from "@/lib/review/angleChecks";

type Arm = { elbowDeg: number | null } | null;
const INSTRUMENT_KEY = "rb-angle-instrument";

export default function AngleCheck({ sessionId, frameRef, getFeatures, getWorld3D, getPrescription, getView, getCoachState, onLog }: {
  sessionId: string;
  frameRef: { current: PoseFrame | null };
  getFeatures: () => unknown;
  getWorld3D: () => { right: Arm; left: Arm };
  getPrescription: () => ExercisePrescription | null;
  getView: () => string | null;
  getCoachState: () => { rep: RuntimeRepState | null };
  onLog?: (line: string) => void;
}) {
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [joint, setJoint] = useState<string | null>(null);
  const [value, setValue] = useState("");
  const [instrument, setInstrument] = useState<Instrument>("goniometer");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const [count, setCount] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    try { const v = localStorage.getItem(INSTRUMENT_KEY); if (v && (INSTRUMENTS as readonly string[]).includes(v)) setInstrument(v as Instrument); } catch { /* none */ }
  }, []);

  const take = useCallback(() => {
    const p = getPrescription(); const slug = p?.id;
    if (!p || !slug) return;
    const frame = frameRef.current;
    const seen = !!frame?.personDetected;
    const f = seen ? (getFeatures() as Record<string, unknown> | null) : null;
    const w3 = seen ? getWorld3D() : null;
    const lm = frame?.landmarks as Record<string, { x: number; y: number; score?: number | null } | undefined> | undefined;
    const points = seen && lm ? REC_LANDMARKS.map((n) => { const l = lm[n]; return [l?.x ?? 0, l?.y ?? 0, l?.score ?? 0] as [number, number, number]; }) : null;
    const s = snapshotOf(slug, Date.now(), f, w3, {
      counted: f ? getEffectiveActiveMetricValue(f as never, p) : null, view: getView(),
      posture: typeof f?.posture === "string" ? (f.posture as string) : null, phase: getCoachState().rep?.phase ?? null, points,
    });
    setSnap(s); setJoint(defaultJoint(s)); setValue(""); setNote(""); setMsg(null);
    setTimeout(() => inputRef.current?.focus(), 0);
  }, [frameRef, getFeatures, getWorld3D, getPrescription, getView, getCoachState]);

  const save = useCallback(async () => {
    if (!snap || !joint || saving) return;
    const deg = Number(value.replace(",", "."));
    if (!value.trim() || !Number.isFinite(deg)) { setMsg({ text: "Type the instrument's reading in degrees.", ok: false }); return; }
    setSaving(true);
    try { localStorage.setItem(INSTRUMENT_KEY, instrument); } catch { /* none */ }
    const r = snap.readings.find((x) => x.key === joint);
    try {
      const res = await fetch("/api/session/angle-check", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, check: { ...snap, joint, instrument, instrumentDeg: deg, note: note.trim() || null } }),
      });
      if (!res.ok) {
        const e = await res.json().catch(() => ({}));
        setMsg({ text: `Not saved: ${e.error ?? res.status}`, ok: false });
      } else {
        const d = r?.deg == null ? null : diffOf(r.deg, deg, r.trunk);
        const text = `${r?.label ?? joint}: app ${r?.deg == null ? "not seen" : `${Math.round(r.deg)}°`} · ${INSTRUMENT_WORDS[instrument].toLowerCase()} ${deg}°${d == null ? "" : ` · ${signed(Math.round(d * 10) / 10)}`}`;
        setCount((n) => n + 1);
        setMsg({ text: `Saved. ${text}`, ok: true });
        onLog?.(`CHECK ${snap.slug} ${text}`);
        setSnap(null);
      }
    } catch {
      setMsg({ text: "Not saved: no connection.", ok: false });
    }
    setSaving(false);
  }, [snap, joint, value, instrument, note, saving, sessionId, onLog]);

  // C takes a snapshot (not while typing); Esc drops it.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const typing = !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable);
      if (e.key === "Escape" && snap) { setSnap(null); return; }
      if (!typing && !e.metaKey && !e.ctrlKey && !e.altKey && (e.key === "c" || e.key === "C")) { e.preventDefault(); take(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [snap, take]);

  // The saved message fades after a while.
  useEffect(() => {
    if (!msg?.ok) return;
    const t = setTimeout(() => setMsg(null), 8000);
    return () => clearTimeout(t);
  }, [msg]);

  const box: React.CSSProperties = { background: "rgba(15,23,42,0.94)", color: "#e2e8f0", borderRadius: 12, border: "1px solid rgba(148,163,184,0.35)", fontSize: 14 };
  return (
    <div style={{ position: "absolute", left: 10, bottom: 10, zIndex: 6, display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 8, maxWidth: "min(380px, 80%)" }}>
      {snap && (
        <form onSubmit={(e) => { e.preventDefault(); void save(); }} style={{ ...box, padding: 12, display: "flex", flexDirection: "column", gap: 8, width: "100%" }}>
          <div style={{ fontWeight: 700 }}>📏 Check against an instrument</div>
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            {snap.readings.map((r) => (
              <label key={r.key} style={{ display: "flex", gap: 8, alignItems: "center", opacity: r.deg == null ? 0.5 : 1, cursor: "pointer" }}>
                <input type="radio" name="joint" checked={joint === r.key} onChange={() => setJoint(r.key)} />
                <span style={{ flex: 1 }}>{r.label}{r.counted ? " · counted" : ""}</span>
                <b>{r.deg == null ? "not seen" : `${Math.round(r.trunk ? Math.abs(r.deg) : r.deg)}°`}</b>
              </label>
            ))}
          </div>
          <div style={{ display: "flex", gap: 6 }}>
            <input ref={inputRef} inputMode="decimal" placeholder="Instrument °" value={value} onChange={(e) => setValue(e.target.value)}
              style={{ width: 110, padding: "6px 8px", borderRadius: 8, border: "1px solid #475569", background: "#0f172a", color: "#fff", fontSize: 15 }} />
            <select value={instrument} onChange={(e) => setInstrument(e.target.value as Instrument)}
              style={{ flex: 1, padding: "6px 8px", borderRadius: 8, border: "1px solid #475569", background: "#0f172a", color: "#fff" }}>
              {INSTRUMENTS.map((k) => <option key={k} value={k}>{INSTRUMENT_WORDS[k]}</option>)}
            </select>
          </div>
          <input placeholder="Note (optional)" value={note} maxLength={MAX_NOTE} onChange={(e) => setNote(e.target.value)}
            style={{ padding: "6px 8px", borderRadius: 8, border: "1px solid #475569", background: "#0f172a", color: "#fff" }} />
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <button type="submit" disabled={saving || !joint} style={{ padding: "6px 14px", borderRadius: 8, border: 0, background: "#22c55e", color: "#052e16", fontWeight: 700, cursor: "pointer" }}>
              {saving ? "Saving…" : "Save"}
            </button>
            <button type="button" onClick={() => setSnap(null)} style={{ padding: "6px 12px", borderRadius: 8, border: "1px solid #475569", background: "transparent", color: "#e2e8f0", cursor: "pointer" }}>Cancel</button>
            <span style={{ fontSize: 12, color: "#94a3b8" }}>Enter saves · Esc cancels</span>
          </div>
          {msg && !msg.ok && <div style={{ color: "#f87171", fontSize: 13 }}>{msg.text}</div>}
        </form>
      )}
      {!snap && msg && <div style={{ ...box, padding: "6px 10px", color: msg.ok ? "#86efac" : "#f87171", fontSize: 13 }}>{msg.text}</div>}
      {!snap && (
        <button type="button" onClick={take} title="Keep the readings now, then type the instrument's (key C)"
          style={{ ...box, padding: "6px 12px", cursor: "pointer", fontWeight: 700 }}>
          📏 Check{count ? ` · ${count} saved` : ""} <span style={{ fontWeight: 400, color: "#94a3b8" }}>(C)</span>
        </button>
      )}
    </div>
  );
}
