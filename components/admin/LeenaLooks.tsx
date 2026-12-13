"use client";
// ============================================================
// components/admin/LeenaLooks.tsx — "How Leena saw the space" on a run's result (v0.67.0)
// ============================================================
// The owner: "a Claude AI analysis of the patient's space and surroundings, stored as part of the session summary …
// to see how the AI sees the patient and surroundings; we can learn a lot from it". Each of Leena's looks in the run
// (`session_results.looks`, lib/vision/look.ts LookRecord): when and why, her notes on the space, the set-up in fixed
// choices (amber where it may get in the way), the issues and what she said. Text only: the picture is never stored.
// ============================================================

import { C } from "@/components/admin/ui";
import { SPACE_WARN, choiceWords, poseLine, type LookRecord, type SpaceField } from "@/lib/vision/look";

const WHY: Record<string, string> = {
  station: "New position",
  poor_scan: "Poor scan",
  cant_place: "Placing took long",
  misses: "Reps not counting",
  calibration: "Calibration lift",
  posture: "Sitting or standing?",
};
const FIELDS: { key: SpaceField; label: string }[] = [
  { key: "room", label: "Room" },
  { key: "seating", label: "Seating" },
  { key: "clear_space", label: "Space" },
  { key: "floor", label: "Floor" },
  { key: "lighting", label: "Light" },
  { key: "camera_height", label: "Camera height" },
  { key: "camera_distance", label: "Camera distance" },
  { key: "camera_tilt", label: "Camera tilt" },
  { key: "body_in_view", label: "In view" },
  { key: "clothing", label: "Clothing" },
];

export default function LeenaLooks({ looks }: { looks: LookRecord[] }) {
  if (!looks.length) return null;
  return (
    <div style={{ background: C.bg, border: `1px solid ${C.border}`, borderRadius: 12, padding: "16px 20px", marginTop: 14 }}>
      <div style={{ fontSize: 11, color: C.textMuted, textTransform: "uppercase" as const, letterSpacing: "0.06em", marginBottom: 4 }}>
        How Leena saw the space · {looks.length} look{looks.length === 1 ? "" : "s"}
      </div>
      <div style={{ fontSize: 12, color: C.textDim, marginBottom: 10 }}>Claude's reading of a still picture (face blurred, never stored). The room and set-up only, not the patient.</div>
      {looks.map((l, i) => (
        <div key={i} style={{ padding: "10px 0", borderTop: i ? `1px solid ${C.border}` : "none" }}>
          <div style={{ display: "flex", gap: 8, alignItems: "baseline", flexWrap: "wrap" as const }}>
            <span style={{ fontSize: 12, fontWeight: 700, color: l.ok ? C.green : C.orange }}>{l.ok ? "✓ Set-up fine" : `⚠ ${l.issues.length} to fix`}</span>
            <span style={{ fontSize: 12, color: C.textMuted }}>
              {new Date(l.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} · {WHY[l.why] ?? l.why}{l.exercise ? ` · ${l.exercise}` : ""}
            </span>
          </div>
          {l.pose && <div style={{ fontSize: 13, color: C.text, marginTop: 6 }}><b>The lift as Claude saw it:</b> {poseLine(l.pose)}</div>}
          {(l.space?.notes || l.scene) && <div style={{ fontSize: 13, color: C.text, lineHeight: 1.55, marginTop: 6 }}>{l.space?.notes || l.scene}</div>}
          {l.space && (
            <div style={{ display: "flex", gap: 4, flexWrap: "wrap" as const, marginTop: 8 }}>
              {FIELDS.filter((f) => l.space![f.key] !== "unclear").map((f) => {
                const v = l.space![f.key] as string;
                const warn = SPACE_WARN.has(v);
                return (
                  <span key={f.key} style={{ fontSize: 11, padding: "2px 8px", borderRadius: 10, background: warn ? C.orangeDim : C.surface, border: `1px solid ${warn ? C.orange + "55" : C.border}`, color: warn ? C.orange : C.textMuted }}>
                    {f.label}: {choiceWords(v)}
                  </span>
                );
              })}
              {l.space.aids_seen.map((a) => <span key={a} style={{ fontSize: 11, padding: "2px 8px", borderRadius: 10, background: C.blueDim, color: C.blue }}>Aid: {choiceWords(a)}</span>)}
              {l.space.others.map((o) => <span key={o} style={{ fontSize: 11, padding: "2px 8px", borderRadius: 10, background: C.orangeDim, color: C.orange }}>{o === "pet" ? "A pet in view" : "Someone else in view"}</span>)}
            </div>
          )}
          {l.issues.length > 0 && (
            <div style={{ fontSize: 12, color: C.orange, marginTop: 6 }}>{l.issues.map((x) => x.detail || choiceWords(x.kind)).join(" · ")}</div>
          )}
          {l.said && <div style={{ fontSize: 12, color: C.textMuted, marginTop: 4, fontStyle: "italic" as const }}>Leena said: "{l.said}"</div>}
        </div>
      ))}
    </div>
  );
}
