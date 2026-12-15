"use client";
// v0.116.0 (the owner's request): the coach's own report of placing and calibrating, at the bottom of the summary.
// Built by lib/session/setupReport.ts from the session's log; shown when the coach setting `showSetupReport` is on.
import { useState } from "react";
import type { ItemTone, ReportSection, SetupReport, Verdict } from "@/lib/session/setupReport";

const VERDICT: Record<Verdict, { label: string; color: string }> = {
  smooth: { label: "Went smoothly", color: "#3fb950" },
  struggled: { label: "Struggled", color: "#d29922" },
  gave_up: { label: "Gave up", color: "#f85149" },
  unfinished: { label: "Not finished", color: "#f85149" },
};
const TONE: Record<ItemTone, { icon: string; color: string }> = {
  said: { icon: "💬", color: "#adbac7" },
  saw: { icon: "👁", color: "#79c0ff" },
  problem: { icon: "⚠", color: "#e3b341" },
  good: { icon: "✓", color: "#3fb950" },
  info: { icon: "•", color: "#7d8590" },
};
const ICON: Record<ReportSection["kind"], string> = { placing: "📐", calibration: "🎯", exercise: "🏋" };
const clock = (ms: number) => { const s = Math.max(0, Math.round(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };

function Section({ s }: { s: ReportSection }) {
  const v = VERDICT[s.verdict];
  const [open, setOpen] = useState(s.verdict !== "smooth");
  return (
    <div data-testid="setup-report-section" style={{ background: "#161b22", border: `1px solid ${v.color}40`, borderRadius: 10, overflow: "hidden" }}>
      <button onClick={() => setOpen((o) => !o)} style={{ all: "unset", cursor: "pointer", display: "flex", gap: 10, alignItems: "center", width: "100%", padding: "12px 14px", boxSizing: "border-box" }}>
        <span style={{ fontSize: 18 }}>{ICON[s.kind]}</span>
        <span style={{ flex: 1 }}>
          <span style={{ display: "block", fontSize: 15, fontWeight: 700, color: "#e6edf3" }}>{s.title}</span>
          <span style={{ display: "block", fontSize: 13, color: "#adbac7", marginTop: 2, lineHeight: 1.4 }}>{s.summary}</span>
        </span>
        <span style={{ fontSize: 12, fontWeight: 700, color: v.color, whiteSpace: "nowrap" }}>{v.label}</span>
        <span style={{ fontSize: 12, color: "#7d8590" }}>{open ? "▲" : "▼"}</span>
      </button>
      {open && (
        <div style={{ padding: "0 14px 12px 14px", display: "flex", flexDirection: "column", gap: 6 }}>
          {!!s.blockers.length && (
            <div style={{ fontSize: 13, color: "#e3b341", lineHeight: 1.5 }}>
              In the way: {s.blockers.map((b) => `${b.what} (${b.seconds} s)`).join(", ")}
            </div>
          )}
          {s.items.map((i, k) => (
            <div key={k} style={{ display: "flex", gap: 8, fontSize: 13, lineHeight: 1.45 }}>
              <span style={{ color: "#484f58", fontVariantNumeric: "tabular-nums", minWidth: 36 }}>{clock(i.t)}</span>
              <span style={{ width: 16, textAlign: "center" }}>{TONE[i.tone].icon}</span>
              <span style={{ flex: 1, color: TONE[i.tone].color }}>{i.text}</span>
            </div>
          ))}
          {!s.items.length && !s.blockers.length && <div style={{ fontSize: 13, color: "#7d8590" }}>Nothing to note.</div>}
        </div>
      )}
    </div>
  );
}

export function SetupReportCard({ report, coach, male = false }: { report: SetupReport; coach: string; male?: boolean }) {
  return (
    <div data-testid="setup-report" style={{ background: "#0d1117", border: "1px solid #30363d", borderRadius: 14, padding: "16px 16px", display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ fontSize: 13, color: "#7d8590", textTransform: "uppercase", letterSpacing: "0.06em", fontWeight: 700 }}>
        {coach}&apos;s set-up report: placing and calibration
      </div>
      <div style={{ fontSize: 16, color: "#e6edf3", lineHeight: 1.5 }}>{report.headline}</div>
      {!!report.struggles.length && (
        <div style={{ background: "#d2992214", border: "1px solid #d2992240", borderRadius: 10, padding: "10px 12px" }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: "#e3b341", marginBottom: 4 }}>Where {coach} struggled</div>
          {report.struggles.map((s, i) => <div key={i} style={{ fontSize: 13, color: "#e6edf3", lineHeight: 1.5 }}>• {s}</div>)}
        </div>
      )}
      {report.sections.map((s, i) => <Section key={i} s={s} />)}
      <div style={{ fontSize: 12, color: "#484f58" }}>💬 said · 👁 what {male ? "his" : "her"} look at the picture saw · ⚠ a problem she noticed · times from the start of the session</div>
    </div>
  );
}
