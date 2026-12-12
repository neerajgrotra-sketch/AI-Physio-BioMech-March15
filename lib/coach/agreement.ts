// ============================================================
// lib/coach/agreement.ts
// ============================================================
// Does the physio agree with how Leena coached an exercise? (docs/COACH_PLAN.md C5, v0.87.0.) On a run's full cycle
// (components/admin/CoachPlans.tsx) the physio marks each planned exercise: agree, partly or disagree, with a short note.
// Saved as session_results.coach_agreement ({ exercises: { "<index>": Mark } }) with the physio's own client (RLS: the
// clinic's staff). The coaching scoreboard counts them. Pure: agreement.test.ts.
// ============================================================

export type AgreeChoice = "agree" | "partly" | "disagree";
export const AGREE_WORDS: Record<AgreeChoice, string> = { agree: "Agree", partly: "Partly", disagree: "Disagree" };
/** For the scoreboard: agree counts 1, partly a half, disagree 0. */
export const AGREE_SCORE: Record<AgreeChoice, number> = { agree: 1, partly: 0.5, disagree: 0 };
export const MAX_AGREE_NOTE = 300;

export type AgreeMark = { choice: AgreeChoice; note: string; by: string | null; at: string };
export type Agreement = { exercises: Record<string, AgreeMark> };

const CHOICES: AgreeChoice[] = ["agree", "partly", "disagree"];

export function cleanMark(raw: unknown): AgreeMark | null {
  const r = raw as any;
  if (!r || !CHOICES.includes(r.choice)) return null;
  return {
    choice: r.choice,
    note: typeof r.note === "string" ? r.note.replace(/\s+/g, " ").trim().slice(0, MAX_AGREE_NOTE) : "",
    by: typeof r.by === "string" ? r.by.slice(0, 60) : null,
    at: typeof r.at === "string" ? r.at.slice(0, 40) : "",
  };
}

export function readAgreement(raw: unknown): Agreement {
  const out: Agreement = { exercises: {} };
  const ex = (raw as any)?.exercises;
  if (!ex || typeof ex !== "object") return out;
  for (const [k, v] of Object.entries(ex).slice(0, 40)) {
    if (!/^\d{1,3}$/.test(k)) continue;
    const m = cleanMark(v);
    if (m) out.exercises[k] = m;
  }
  return out;
}

/** The run's agreement with one exercise's mark set (or cleared with null). */
export function withMark(current: unknown, index: number, mark: AgreeMark | null): Agreement {
  const a = readAgreement(current);
  const key = String(Math.max(0, Math.round(index)));
  if (mark) { const m = cleanMark(mark); if (m) a.exercises[key] = m; }
  else delete a.exercises[key];
  return a;
}
