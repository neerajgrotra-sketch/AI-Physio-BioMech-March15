// ============================================================
// lib/coach/specPrompt.ts
// ============================================================
// What Claude is told when a physio presses "Draft with Claude" in the Library's Coaching tab (docs/COACH_PLAN.md C1):
// the system prompt, the one tool it answers with (`write_spec`) and the request text built from the exercise's
// templates and the "what to watch for" faults that fit it. The answer goes through cleanSpec and is saved as a DRAFT;
// a physio edits and approves it. Pure.
// ============================================================

import { WATCH, watchFor } from "@/lib/brief/watchFor";
import { LIMITS, PHASES } from "@/lib/coach/coachingSpec";

export const SPEC_SYSTEM = `You are a senior physiotherapist writing the coaching spec for one home exercise. The spec
prepares Leena, a warm AI physiotherapy coach who guides patients by webcam and voice, to coach this exercise well. A
camera tracks body points: it counts repetitions against the physio's target and checks some faults; Leena speaks
short cues. The patients are mostly older adults and people in rehabilitation (after surgery, frozen shoulder, knee
osteoarthritis, falls prevention), exercising alone at home.

Write the spec by calling write_spec exactly once.
- objectives.clinical: what the exercise is for, in clinical words. objectives.patient: the same in plain everyday
  words, tied to daily life.
- why: one sentence Leena can say to the patient on why it matters.
- phases: what matters in each phase of a good repetition (${PHASES.join(", ")}), one sentence each.
- faults: the ones that matter most for this exercise, MOST IMPORTANT FIRST, at most ${LIMITS.faults}. Use a listed
  fault id when one fits (the list says which the camera measures); otherwise id "custom_" plus a few words. For each:
  why it matters (for the physio and the AI), and 2-3 cues Leena says in turn (the first time, the second, the third):
  plain, kind, at most ${LIMITS.cueWords} words, never degrees or numbers of degrees, never blame.
- easier / harder: ways to change the exercise in words (position, support, hold, tempo, range), always within the
  physio's target, stretch target, ceiling and precautions, which Leena never goes past.
- stopIf: when Leena stops pushing, eases off and flags it for the physio (pain, falling quality, red-flag symptoms).
- notes: anything the approving physio should check (for example cautions after surgery).

Be clinically accurate and conservative. Do not diagnose. Do not invent equipment the exercise does not use.`;

const str = (maxLength: number, description: string) => ({ type: "string", maxLength, description });
const strList = (max: number, n: number, description: string) => ({ type: "array", maxItems: n, items: { type: "string", maxLength: max }, description });

export const SPEC_TOOL = {
  name: "write_spec",
  description: "Write the exercise's coaching spec.",
  input_schema: {
    type: "object",
    properties: {
      objectives: {
        type: "object",
        properties: { clinical: str(LIMITS.objective, "Clinical objective"), patient: str(LIMITS.objective, "The objective in the patient's words") },
        required: ["clinical", "patient"],
      },
      why: str(LIMITS.why, "One sentence Leena can say: why it matters"),
      phases: {
        type: "array",
        items: { type: "object", properties: { phase: { type: "string", enum: [...PHASES] }, focus: str(LIMITS.focus, "What matters in this phase") }, required: ["phase", "focus"] },
      },
      faults: {
        type: "array",
        maxItems: LIMITS.faults,
        items: {
          type: "object",
          properties: {
            id: { type: "string", description: "A listed fault id, or custom_<words>" },
            label: str(LIMITS.label, "Short name for the physio"),
            why: str(LIMITS.faultWhy, "Why it matters"),
            cues: strList(LIMITS.cue, LIMITS.cues, "What Leena says, in turn"),
          },
          required: ["id", "label", "why", "cues"],
        },
      },
      easier: strList(LIMITS.item, LIMITS.list, "Ways to make it easier"),
      harder: strList(LIMITS.item, LIMITS.list, "Ways to make it harder"),
      stopIf: strList(LIMITS.item, LIMITS.list, "When to stop, ease and flag it"),
      notes: str(LIMITS.notes, "For the approving physio"),
    },
    required: ["objectives", "why", "phases", "faults", "easier", "harder", "stopIf"],
  },
} as const;

export type SpecTemplateInfo = {
  slug: string; name: string; clinicalName?: string | null; description?: string | null; objective?: string | null;
  position?: string | null; camera?: string | null; reps?: number | null; holdMs?: number | null; target?: number | null;
};

/** The request: the exercise, its sides as today's templates, and the faults that fit it. */
export function specRequestText(exerciseName: string, templates: SpecTemplateInfo[]): string {
  const lines: string[] = [`Exercise: ${exerciseName}.`];
  lines.push("It is assigned as these variants (sides); write ONE spec that serves them all:");
  for (const t of templates) {
    const bits = [t.clinicalName, t.description, t.objective && `objective: ${t.objective}`, t.position && `position: ${t.position}`,
      t.camera && `camera: ${t.camera}`, t.reps && `default ${t.reps} reps`, t.holdMs && `hold ${Math.round(t.holdMs / 1000)} s`,
      t.target && `default target ${t.target}° (for you only; never in cues)`].filter(Boolean);
    lines.push(`- ${t.name} (${t.slug})${bits.length ? ": " + bits.join("; ") : ""}`);
  }
  const ids = new Set(templates.flatMap((t) => watchFor(t.slug).map((w) => w.id)));
  const faults = WATCH.filter((w) => ids.has(w.id));
  if (faults.length) {
    lines.push("Listed faults for this exercise (use these ids where they fit):");
    for (const f of faults) lines.push(`- ${f.id}: ${f.label}; ${f.detect.length ? "the camera measures it" : "NOT measured by the camera (Leena watches in words)"}; ${f.ai}`);
  }
  return lines.join("\n");
}
