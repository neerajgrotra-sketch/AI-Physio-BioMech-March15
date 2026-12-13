"use client";
// ============================================================
// components/admin/CalibrationChecks.tsx — "Calibration" on a run's result (v0.71.0)
// ============================================================
// The owner: "calibration results should be recorded as part of session logs so that the physio can verify". Each arm
// check of the run (`session_results.calibration_checks`, lib/session/calibrationRecord.ts): learned or not, the rest
// step, every lift with what it was judged (a refused lift in amber), the references kept or refused, and what the AI
// saw in the calibration picture, flagged when it disagrees with what was asked.
// ============================================================

import { C } from "@/components/admin/ui";
import { checkLines, cleanChecks } from "@/lib/session/calibrationRecord";

export default function CalibrationChecks({ raw }: { raw: unknown }) {
  const checks = cleanChecks(raw) ?? [];
  if (!checks.length) return null;
  const doubt = checks.filter((c) => c.outcome === "standard" || c.outcome === "stuck" || c.outcome === "time" || c.look?.agrees === false).length;
  return (
    <div style={{ background: C.bg, border: `1px solid ${C.border}`, borderRadius: 12, padding: "16px 20px", marginTop: 14 }}>
      <div style={{ fontSize: 11, color: C.textMuted, textTransform: "uppercase" as const, letterSpacing: "0.06em", marginBottom: 4 }}>
        Calibration · {checks.length} arm check{checks.length === 1 ? "" : "s"}{doubt ? ` · ${doubt} to look at` : ""}
      </div>
      <div style={{ fontSize: 12, color: C.textDim, marginBottom: 10 }}>
        Leena only learns from a lift that follows her: the asked arm only, the right direction, a straight elbow, held still, lowered to rest. Otherwise she asks again, and after two tries uses the standard settings.
      </div>
      {checks.map((c, i) => {
        const [head, ...rest] = checkLines(c);
        const bad = c.outcome === "standard" || c.outcome === "stuck" || c.outcome === "time" || c.look?.agrees === false;
        return (
          <div key={i} style={{ padding: "10px 0", borderTop: i ? `1px solid ${C.border}` : "none" }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: bad ? C.orange : c.outcome === "learned" ? C.green : C.text }}>
              {bad ? "⚠ " : c.outcome === "learned" ? "✓ " : ""}{head}
              {c.at && <span style={{ fontWeight: 400, color: C.textMuted }}> · {new Date(c.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>}
            </div>
            {rest.map((l, k) => (
              <div key={k} style={{ fontSize: 12, color: /DISAGREES|Refused|refused|not all the way|never still/.test(l) ? C.orange : C.textMuted, marginTop: 3, lineHeight: 1.5 }}>{l}</div>
            ))}
          </div>
        );
      })}
    </div>
  );
}
