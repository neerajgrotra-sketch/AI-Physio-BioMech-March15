// ============================================================
// lib/session/questionnaire.ts — the after-session questions (v0.92.0, the owner: "after the session ends, a 3-5
// questionnaire with a simple scale to select from … and include a question about the coach")
// ============================================================
// Five questions, each a simple scale tapped on screen, asked one at a time after the closing words: pain during the
// exercises (0-10, the numeric pain rating scale), pain now against before the session, how hard it was, and two about
// Leena (easy to follow, helpful). Any may be skipped. Saved as session_results.questionnaire; `feelingOf` keeps the old
// patient_feedback (great / okay / hard) filled for what already reads it. Pure, tested (questionnaire.test.ts).
// ============================================================

export type QuestionId = "pain" | "pain_change" | "effort" | "clear" | "helpful";
export type Choice = { value: number; label: string; emoji?: string };
export type Question = { id: QuestionId; text: string; spoken: string; physio: string; choices: Choice[]; about: "patient" | "coach" };

const PAIN_WORDS: Record<number, string> = { 0: "No pain", 5: "Moderate", 10: "Worst pain" };

export const QUESTIONS: Question[] = [
  { id: "pain", about: "patient", text: "How much pain did you have during the exercises?", spoken: "How much pain did you have during the exercises? Tap a number, from zero for no pain, to ten for the worst pain.",
    physio: "Pain during the exercises (0-10)",
    choices: Array.from({ length: 11 }, (_, v) => ({ value: v, label: PAIN_WORDS[v] ?? "" })) },
  { id: "pain_change", about: "patient", text: "How is your pain now, compared with before the session?", spoken: "How is your pain now, compared with before the session?",
    physio: "Pain now, against before the session",
    choices: [{ value: -1, label: "Better", emoji: "🙂" }, { value: 0, label: "The same", emoji: "😐" }, { value: 1, label: "Worse", emoji: "😣" }] },
  { id: "effort", about: "patient", text: "How hard was today's session?", spoken: "How hard was today's session?",
    physio: "How hard the session was",
    choices: [{ value: 1, label: "Too easy", emoji: "😌" }, { value: 2, label: "Easy", emoji: "🙂" }, { value: 3, label: "About right", emoji: "👍" },
      { value: 4, label: "Hard", emoji: "😓" }, { value: 5, label: "Too hard", emoji: "🥵" }] },
  { id: "clear", about: "coach", text: "Were Leena's instructions easy to follow?", spoken: "Were my instructions easy to follow?",
    physio: "Leena's instructions were easy to follow",
    choices: [{ value: 1, label: "Not at all" }, { value: 2, label: "A little" }, { value: 3, label: "Mostly" }, { value: 4, label: "Yes" }, { value: 5, label: "Completely" }] },
  { id: "helpful", about: "coach", text: "How helpful was Leena as your coach?", spoken: "And how helpful was I as your coach?",
    physio: "How helpful Leena was as a coach",
    choices: [{ value: 1, label: "Not helpful" }, { value: 2, label: "A little" }, { value: 3, label: "Helpful" }, { value: 4, label: "Very" }, { value: 5, label: "Extremely" }] },
];

export type Answers = Partial<Record<QuestionId, number>>;
/** v0.93.0 (the owner): an overall thumbs up or down, and the patient's own words, on the last screen. */
export type Overall = "up" | "down";
export type Questionnaire = { v: 1; answers: Answers; skipped: QuestionId[]; at: string | null; overall?: Overall; comment?: string };

/** The last screen: Leena's words, and the longest comment kept. */
export const OVERALL_SPOKEN = "Last one. Overall, was today a thumbs up, or a thumbs down? And if you'd like, type a message for your physio.";
export const MAX_COMMENT = 1000;

const byId = new Map(QUESTIONS.map((q) => [q.id, q]));

export function choiceOf(id: QuestionId, value: number | undefined): Choice | null {
  if (value === undefined) return null;
  return byId.get(id)?.choices.find((c) => c.value === value) ?? null;
}

/** The answer in words, for the physio ("7/10", "Worse", "About right"). */
export function answerWords(id: QuestionId, value: number | undefined): string | null {
  const c = choiceOf(id, value);
  if (!c) return null;
  if (id === "pain") return `${c.value}/10${c.label ? ` (${c.label.toLowerCase()})` : ""}`;
  if (id === "clear" || id === "helpful") return `${c.label} (${c.value}/5)`;
  return c.label;
}

/** Only known questions with one of their own values; null when nothing was answered or skipped. */
export function cleanQuestionnaire(raw: unknown): Questionnaire | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as any;
  const answers: Answers = {};
  for (const q of QUESTIONS) {
    const v = r.answers?.[q.id];
    if (typeof v === "number" && q.choices.some((c) => c.value === v)) answers[q.id] = v;
  }
  const skipped = Array.isArray(r.skipped) ? QUESTIONS.map((q) => q.id).filter((id) => r.skipped.includes(id) && answers[id] === undefined) : [];
  const overall: Overall | undefined = r.overall === "up" || r.overall === "down" ? r.overall : undefined;
  const comment = typeof r.comment === "string" ? r.comment.replace(/[\u0000-\u0008\u000B-\u001F]/g, "").trim().slice(0, MAX_COMMENT) : "";
  if (!Object.keys(answers).length && !skipped.length && !overall && !comment) return null;
  const t = typeof r.at === "string" ? Date.parse(r.at) : NaN;
  return { v: 1, answers, skipped, at: Number.isNaN(t) ? null : new Date(t).toISOString(),
    ...(overall ? { overall } : {}), ...(comment ? { comment } : {}) };
}

/** The old three-way answer, for what already reads patient_feedback (greeting, scoreboard, portal). */
export function feelingOf(a: Answers): "great" | "okay" | "hard" | null {
  if (a.effort === undefined && a.pain === undefined && a.pain_change === undefined) return null;
  if ((a.effort ?? 0) >= 4 || a.pain_change === 1 || (a.pain ?? 0) >= 5) return "hard";
  if ((a.effort === 2 || a.effort === 3) && (a.pain ?? 0) <= 2 && a.pain_change !== 1) return "great";
  return "okay";
}

/** Pain at or above this is a safety flag, from `PAIN_ATTENTION` one for attention. */
export const PAIN_SAFETY = 7;
export const PAIN_ATTENTION = 4;
/** A rating of Leena at or under this (of 5) is worth a look. */
export const LOW_COACH = 2;

/** The answers as facts for the next session's greeting (the patient's own words, gently). */
export function questionnaireFacts(q: Questionnaire | null): string[] {
  if (!q) return [];
  const a = q.answers, out: string[] = [];
  if (a.pain !== undefined && a.pain >= PAIN_ATTENTION) out.push(`Last time the patient rated their pain during the exercises ${a.pain} out of 10: ask how they are feeling before starting, gently.`);
  if (a.pain_change === 1) out.push("Last time the patient said their pain was worse after the session: check in gently.");
  if (a.clear !== undefined && a.clear <= LOW_COACH) out.push("Last time the patient found the instructions hard to follow: keep each instruction short and clear.");
  return out;
}
