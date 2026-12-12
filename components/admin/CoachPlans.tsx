"use client";
// ============================================================
// components/admin/CoachPlans.tsx — "Leena's plan for each exercise" on a run's result (v0.85.0, docs/COACH_PLAN.md C2)
// ============================================================
// The plan Claude made before Begin from each exercise's approved coaching spec, the physio's settings and the
// patient's history (`session_results.coach_plans`, lib/coach/exercisePlan.ts): the aim she said, what she worked on
// first and the cue she started with, the order she'd ease things, what success looked like and why.
// ============================================================

import { C } from "@/components/admin/ui";
import { EASE_WORDS, cleanSavedPlans } from "@/lib/coach/exercisePlan";
import { clinicalName } from "@/lib/library/clinicalNames";

export default function CoachPlans({ raw }: { raw: unknown }) {
  const plans = cleanSavedPlans(raw);
  if (!plans) return null;
  const small = { fontSize: 11, color: C.textMuted, textTransform: "uppercase" as const, letterSpacing: "0.06em" };
  return (
    <div style={{ background: C.bg, border: `1px solid ${C.border}`, borderRadius: 12, padding: "16px 20px", marginTop: 14 }}>
      <div style={{ ...small, marginBottom: 8 }}>Leena's plan for each exercise · made before the session</div>
      {plans.map((p, i) => (
        <div key={i} style={{ fontSize: 13, color: C.text, padding: "8px 0", borderTop: i ? `1px solid ${C.border}` : "none" }}>
          <div style={{ fontWeight: 700 }}>
            {clinicalName(p.slug) ?? p.name}
            {p.specVersion != null && <span style={{ fontWeight: 400, color: C.textDim }}> · coaching spec v{p.specVersion}</span>}
          </div>
          <div style={{ marginTop: 3 }}><span style={{ color: C.textMuted }}>Aim (said): </span>"{p.aim}"</div>
          {p.focus.length > 0 && (
            <div style={{ marginTop: 3 }}><span style={{ color: C.textMuted }}>Worked on first: </span>
              {p.focus.map((f, j) => <span key={j}>{j ? "; then " : ""}{f.label || f.faultId} ("{f.cue}")</span>)}
            </div>
          )}
          {p.ease.length > 0 && <div style={{ marginTop: 3 }}><span style={{ color: C.textMuted }}>If they struggle: </span>{p.ease.map((e) => EASE_WORDS[e]).join(", then ")}</div>}
          {p.success && <div style={{ marginTop: 3 }}><span style={{ color: C.textMuted }}>Success today: </span>{p.success}</div>}
          {p.why && <div style={{ marginTop: 3, color: C.textMuted }}>Why: {p.why}</div>}
        </div>
      ))}
    </div>
  );
}
