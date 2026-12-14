// ============================================================
// lib/session/patientSummary.ts
// ============================================================
// v0.64.0 (the owner: "when the session completes, the clinical summary also shows up for the patient, which is super
// complicated"). Until now the end screen showed the AI's clinical report ("write as if handing this to the treating
// physiotherapist") under "Your Coach Says", and `session_results.summary_patient` was never written. Now each run has
// two summaries: the clinical one for the physio (`summary_clinical`, and `claude_summary` as before) and this one for
// the patient, built to be read in a few seconds:
//   - a headline from the numbers ("Well done, Leena: every exercise done."),
//   - each exercise with its reps (the screens show them from the results),
//   - one thing that went well and one thing to try next time, in at most ~16 words each, written by the AI
//     (`patientPrompt`, `parsePatientAi`) or, if it doesn't answer or slips in degrees or medical words, by
//     `fallbackSummary` from the reps and the failure reasons.
// No degrees, no clinical terms. The session score stays (the owner: it may prompt the patient to strive for better).
// Saved as JSON text in `summary_patient` (`encodePatientSummary`); `readPatientSummary` reads it back. Pure, tested by
// patientSummary.test.ts.
// ============================================================

import { COACH_NAME } from "@/lib/coach/leena";

export type SummaryExercise = {
  name: string;
  slug: string | null;
  successful: number;
  prescribed: number;
  /** Every failed rep's reason (failed_height, failed_hold, …). */
  fails: string[];
};

export type SummaryInput = {
  firstName?: string | null;
  exercises: SummaryExercise[];
  /** Exercises of the protocol not reached in this run. */
  notDone: string[];
  feedback?: "great" | "okay" | "hard" | null;
};

export type PatientSummary = { v: 1; well: string; next: string; ai: boolean };

/** At most this many characters for each line (about 16 words). */
export const MAX_LINE = 120;

/** What to try next time, per failure reason, in the patient's words. */
export function tipFor(reason: string, slug: string | null): string | null {
  const s = slug ?? "";
  switch (reason) {
    case "failed_height":
      return s.startsWith("knee_extension") ? "Try to straighten your leg a little more, if it's comfortable."
        : s.startsWith("sit_to_stand") ? "Try to stand all the way up, nice and tall."
        : s.includes("side_bend") ? "Try to lean a little further, if it's comfortable."
        : "Try to lift a little higher, if it's comfortable.";
    case "failed_hold": return "Hold each one for the full count before you lower.";
    case "failed_balance": return "Keep your body steady and upright as you move.";
    case "failed_isolation": return "Keep your other arm resting while one arm works.";
    case "failed_straight_arm": return "Keep your arm straight, and lift it from the shoulder.";
    case "failed_bilateral_participation": return "Move both sides together, at the same time.";
    case "failed_form":
      return s.startsWith("shoulder_abduction") ? "Lift your arm out to the side, not in front of you."
        : s.startsWith("shoulder_flexion") ? "Lift your arm straight in front of you, not out to the side."
        : s.includes("side_bend") ? "Lean the way your coach shows, then come back to the middle."
        : "Watch your coach first, then copy the movement.";
    default: return null;
  }
}

const reps = (n: number) => `${n} rep${n === 1 ? "" : "s"}`;

/** One line at the top, from the numbers. */
export function headline(i: SummaryInput): string {
  const name = i.firstName ? `, ${i.firstName}` : "";
  const done = i.exercises.length;
  const counted = i.exercises.reduce((a, e) => a + e.successful, 0);
  const total = done + i.notDone.length;
  if (counted === 0) return `Thanks for getting set up${name}. Next time, we'll get moving together.`;
  if (i.notDone.length === 0) return `Well done${name}: every exercise done, ${reps(counted)} counted.`;
  return `Good work${name}: ${done} of ${total} exercises, ${reps(counted)} counted.`;
}

/** The two lines from the numbers alone (when the AI doesn't answer, or answers badly). */
export function fallbackSummary(i: SummaryInput): { well: string; next: string } {
  const tried = i.exercises.filter((e) => e.prescribed > 0);
  const counted = tried.reduce((a, e) => a + e.successful, 0);
  let well: string;
  const full = tried.filter((e) => e.successful >= e.prescribed);
  if (counted === 0) well = "You got set up in front of the camera, which is the first step.";
  else if (full.length === tried.length) well = "You did every rep of every exercise you did today.";
  else if (full.length) well = `You did every rep of ${full[0].name}.`;
  else {
    const best = [...tried].sort((a, b) => b.successful / b.prescribed - a.successful / a.prescribed)[0];
    well = `You kept going with ${best.name}: ${reps(best.successful)} counted.`;
  }
  // The commonest failure across the session, with the exercise it happened most in.
  const count = new Map<string, { n: number; slug: string | null }>();
  for (const e of tried) for (const f of e.fails) {
    const c = count.get(f) ?? { n: 0, slug: e.slug };
    c.n++;
    count.set(f, c);
  }
  const top = Array.from(count.entries()).sort((a, b) => b[1].n - a[1].n)[0];
  let next = top ? tipFor(top[0], top[1].slug) : null;
  if (!next && i.notDone.length) next = "Finish the exercises that are left when you're ready.";
  if (!next) next = i.feedback === "hard" ? "Go gently, and take your time with each one." : "Keep it up: the same again next time.";
  return { well, next };
}

/** Exercise facts for the AI, in plain words (no degrees). */
function factsFor(i: SummaryInput): string {
  const lines = i.exercises.map((e) => {
    const fails = Array.from(new Set(e.fails)).map((f) => f.replace(/^failed_/, "").replace(/_/g, " ")).join(", ");
    return `- ${e.name}: ${e.successful} of ${e.prescribed} reps counted${fails ? `; missed reps were: ${fails}` : ""}`;
  });
  for (const n of i.notDone) lines.push(`- ${n}: not done today`);
  return lines.join("\n");
}

/** The prompt for the patient's two lines. The answer must be JSON: { "well": "...", "next": "..." }. */
export function patientPrompt(i: SummaryInput): string {
  const fb = i.feedback === "hard" ? "They said it felt hard." : i.feedback === "great" ? "They said it felt good." : "";
  return `You are ${COACH_NAME}, a warm physiotherapy coach, writing two short lines for your patient${i.firstName ? ` ${i.firstName}` : ""} to read after today's exercise session. ${fb}

TODAY:
${factsFor(i)}

Write:
- "well": one specific thing that went well today (at most 14 words).
- "next": one simple, practical thing to try next time (at most 14 words). If nothing needs fixing, encourage them to keep going.

Rules: everyday words a 10-year-old understands; no numbers of degrees, no medical terms (no "ROM", "flexion", "abduction", "compliance"); never blame; never ask them to do less. Answer with JSON only: {"well": "...", "next": "..."}`;
}

/** Words that don't belong in a patient's summary. */
const CLINICAL = /°|\bdeg(rees?)?\b|\brom\b|range of motion|flexion|extension|abduction|adduction|compliance|isolation|bilateral|compensat|patholog|diagnos/i;

/** The AI's answer, or null when it is missing, too long or clinical. */
export function parsePatientAi(text: string | null | undefined): { well: string; next: string } | null {
  if (!text) return null;
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) return null;
  try {
    const o = JSON.parse(m[0]);
    const ok = (s: unknown): s is string => typeof s === "string" && s.trim().length > 3 && s.trim().length <= MAX_LINE && !CLINICAL.test(s);
    if (!ok(o.well) || !ok(o.next)) return null;
    return { well: o.well.trim(), next: o.next.trim() };
  } catch { return null; }
}

/** The summary to show and save: the AI's lines when good, else the fallback. */
export function patientSummary(i: SummaryInput, aiText: string | null | undefined): PatientSummary {
  const ai = parsePatientAi(aiText);
  return ai ? { v: 1, ...ai, ai: true } : { v: 1, ...fallbackSummary(i), ai: false };
}

export const encodePatientSummary = (s: PatientSummary) => JSON.stringify(s);

/** Reads `summary_patient` back (null when empty or not ours). */
export function readPatientSummary(raw: string | null | undefined): { well: string; next: string } | null {
  if (!raw) return null;
  try {
    const o = JSON.parse(raw);
    if (o && typeof o.well === "string" && typeof o.next === "string") return { well: o.well, next: o.next };
  } catch { /* not ours */ }
  return null;
}
