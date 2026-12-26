// ============================================================
// lib/brief/brief.ts
// ============================================================
// The Session Brief, S1 (docs/LEENA.md Part 2; v0.47.0, the owner: "what next for smart Leena").
// What the physio already enters but Leena never heard: the patient's goal, the note on each exercise, the stretch
// ("encourage") target, the session's objective and the protocol's coaching context, why each exercise is done (the
// template's clinical objective) and the rest after each exercise. Compiled once on the server when the session opens
// (app/session/page.tsx), cleaned here, and read by the AI's session record (SessionLedger.setBrief: every coaching
// prompt and the brain), the exercise intro (the physio's note is said as written), the greeting (the goal) and the
// rests. `knows` is the same Brief in plain words for the physio ("What Leena knows" on Assign Protocol), with the gaps
// and what each one means. Pure: brief.test.ts.
// ============================================================

import { heightPhrase } from "@/lib/coaching/plainHeight";
import { cleanWatch, watchFacts, watchItems } from "@/lib/brief/watchFor";
import { specFacts, type CoachingSpec } from "@/lib/coach/coachingSpec";
import { planFacts, type ExercisePlan } from "@/lib/coach/planFacts";
import { cleanCommunication, communicationFacts, communicationSummary, type Communication } from "@/lib/brief/communication";
import { ruleFor } from "@/lib/exercises/rulebook";

export type BriefExercise = {
  slug: string;
  name: string;
  /** Why the exercise is done (the template's clinical objective). AI colour only. */
  why: string | null;
  /** The physio's note for this exercise in this assignment: said to the patient as written. */
  note: string | null;
  /** The physio's stretch ("encourage") target, in the app's measured units, only when above the target. */
  stretch: number | null;
  /** The counting target in the app's measured units (for the preview's words). */
  target: number | null;
  /** Rest after this exercise (ms), from the assignment. */
  restAfterMs: number | null;
  /** v0.48.0 (S2): the precaution's ceiling for this exercise (measured degrees), and the physio's reason. */
  ceiling?: number | null;
  precaution?: string | null;
  /** v0.48.0 (S2): what the physio asked Leena to watch for (lib/brief/watchFor.ts ids). */
  watch?: string[];
  /** v0.84.0 (docs/COACH_PLAN.md C1): the clinic's APPROVED coaching spec for this exercise, for this side
   *  (coachingSpec.ts forSlug), and its version. Attached by app/session/page.tsx; never in captures. */
  spec?: CoachingSpec | null;
  specVersion?: number | null;
  /** v0.85.0 (C2): today's plan for this exercise, made by Claude before Begin (lib/coach/exercisePlan.ts). Set in the
   *  browser when it arrives; null when there is none. */
  plan?: ExercisePlan | null;
};

export type SessionBrief = {
  patient: { firstName: string | null; goal: string | null; communication?: Communication; caregiver?: boolean };
  session: { objective: string | null; context: string | null; minutes: number | null };
  exercises: BriefExercise[];
  /** v0.86.0 (C4): how the last session's plans went (planReview.ts reviewFacts), read by today's plan request. */
  lastReview?: string[];
};

export const MAX_GOAL = 400; // v0.66.0: the profile goals and the goals set in patient_goals
export const MAX_NOTE = 160;
export const MAX_WHY = 200;
export const MAX_CONTEXT = 600;

/** One line of plain text: no line breaks or runs of spaces, cut at a word under `max`, trailing punctuation kept. */
export function clean(s: unknown, max: number): string | null {
  if (typeof s !== "string") return null;
  let t = s.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
  if (!t) return null;
  if (t.length > max) {
    const cut = t.slice(0, max);
    const sp = cut.lastIndexOf(" ");
    t = (sp > max * 0.6 ? cut.slice(0, sp) : cut).replace(/[\s,;:–-]+$/, "") + "…";
  }
  return t;
}

/** The stretch target in the app's units, when it is really above the counting target. Knees: flexion (0 straight)
 *  as the templates store it, or an interior angle above 90 (kneeThresholds.ts' rule). Sit to stand has none. */
export function stretchFor(slug: string, encourage: number | null | undefined, target: number | null | undefined): number | null {
  // Streamlining step 2b: the movement's file says whether it takes a stretch target and how it reads.
  const rule = ruleFor(slug);
  if (typeof encourage !== "number" || !isFinite(encourage) || (rule && rule.brief.stretch === null)) return null;
  const v = rule?.brief.stretch === "straight_leg" && encourage <= 90 ? 180 - encourage : encourage;
  if (typeof target === "number" && v <= target + 2) return null;
  return v;
}

export type BriefInput = {
  patientName?: string | null;
  goals?: unknown;
  objective?: unknown;          // the session's, else the protocol's
  context?: unknown;            // protocols.session_coaching_context
  minutes?: number | null;
  exercises: { slug: string; name: string; clinicalObjective?: unknown; note?: unknown; encourage?: number | null; target?: number | null; restAfterMs?: number | null;
    ceiling?: number | null; precautionNote?: unknown; watch?: unknown }[];
  /** v0.48.0: patients.coaching_preferences, and whether a caregiver is with them (the mobility profile's aids). */
  communication?: unknown;
  caregiver?: boolean;
};

export function compileBrief(i: BriefInput): SessionBrief {
  const first = clean(i.patientName, 80)?.split(" ")[0] ?? null;
  return {
    patient: { firstName: first, goal: clean(i.goals, MAX_GOAL), communication: cleanCommunication(i.communication), caregiver: !!i.caregiver },
    session: {
      objective: clean(i.objective, MAX_WHY),
      context: clean(i.context, MAX_CONTEXT),
      minutes: typeof i.minutes === "number" && i.minutes > 0 ? Math.round(i.minutes) : null,
    },
    exercises: i.exercises.map((e) => {
      const ceiling = typeof e.ceiling === "number" && isFinite(e.ceiling) ? e.ceiling : null;
      let stretch = stretchFor(e.slug, e.encourage, e.target);
      // Never encourage past the ceiling: the stretch stops at it, or goes when the ceiling leaves nothing to stretch to.
      if (stretch !== null && ceiling !== null && stretch > ceiling) stretch = typeof e.target === "number" && ceiling <= e.target + 2 ? null : ceiling;
      return {
        slug: e.slug,
        name: e.name,
        why: clean(e.clinicalObjective, MAX_WHY),
        note: clean(e.note, MAX_NOTE),
        stretch,
        target: typeof e.target === "number" ? e.target : null,
        restAfterMs: typeof e.restAfterMs === "number" && e.restAfterMs > 0 ? e.restAfterMs : null,
        ceiling,
        precaution: ceiling !== null ? clean(e.precautionNote, MAX_NOTE) : null,
        watch: cleanWatch(e.watch, e.slug),
      };
    }),
  };
}

export const emptyBrief = (): SessionBrief => ({ patient: { firstName: null, goal: null }, session: { objective: null, context: null, minutes: null }, exercises: [] });

/** The physio's note as Leena says it, after the exercise's intro. */
export function noteLine(note: string): string {
  const n = note.replace(/[.!?…]+$/, "");
  return `Your physio's note: ${n}.`;
}

/** The stretch in the words the patient hears (never degrees). */
export function stretchWords(slug: string, stretch: number): string {
  const how = ruleFor(slug)?.brief.stretch;
  if (how === "height") return heightPhrase(stretch);
  if (how === "straight_leg") return stretch >= 172 ? "to a fully straight leg" : "a little straighter";
  if (how === "lean") return "a little further over";
  return "a little further";
}

/** For the AI's session record (SessionLedger.summary): the patient and session parts, every prompt. */
export function sessionFacts(b: SessionBrief): string[] {
  const out: string[] = [];
  if (b.patient.goal) out.push(`The patient's own goal (from their physio; use it to motivate, in a few words, now and then, never every line): "${b.patient.goal}".`);
  if (b.session.objective) out.push(`Today's objective (from the physio): ${b.session.objective}.`);
  if (b.session.context) out.push(`The physio's coaching brief for this session: ${b.session.context}`);
  if (b.patient.communication) out.push(...communicationFacts(b.patient.communication));
  if (b.patient.caregiver) out.push("A caregiver is with the patient: you may ask them to stand close by or help the patient get set up, but always speak to the patient.");
  return out;
}

/** For the AI's session record: the current exercise's part. */
export function exerciseFacts(e: BriefExercise | null | undefined): string[] {
  if (!e) return [];
  const out: string[] = [];
  if (e.why) out.push(`Why this exercise (the clinical objective; for you, not to recite): ${e.why}.`);
  if (e.note) out.push(`The physio's note for this exercise (already said to the patient; follow it in your coaching): "${e.note}".`);
  out.push(...watchFacts(e.watch ?? []));
  out.push(...specFacts(e.spec, e.plan?.focus.map((f) => f.faultId)));
  out.push(...planFacts(e.plan));
  if (e.ceiling != null) out.push(`PRECAUTION from the physio${e.precaution ? ` (${e.precaution})` : ""}: the patient must not go higher than ${ceilingWords(e.slug, e.ceiling)}. Never encourage them higher than that; if they go past it, tell them that's high enough.`);
  if (e.stretch !== null) out.push(`Stretch target set by the physio: ${stretchWords(e.slug, e.stretch)}. Once the patient is reaching the target comfortably, you may encourage them toward it, only if it's comfortable, never past it, and never call missing it a failure.`);
  return out;
}

/** The ceiling in the words the patient (and the AI) uses. */
export function ceilingWords(slug: string, ceiling: number): string {
  const how = ruleFor(slug)?.brief.stretch;
  if (how === "height") return heightPhrase(ceiling);
  if (how === "lean") return "a gentle lean";
  return "the limit set by the physio";
}

export type KnowsGap = { what: string; effect: string };

/** "What Leena knows": the Brief in the physio's words, and the gaps with what each one means. */
export function knows(b: SessionBrief, o: { affectedSide?: string | null; seatedOrStanding?: string | null } = {}): { lines: string[]; gaps: KnowsGap[] } {
  const name = b.patient.firstName ?? "the patient";
  const lines: string[] = [];
  const n = b.exercises.length;
  lines.push(`Leena will greet ${name}` + (b.patient.goal ? ` and remind them of their goal ("${b.patient.goal}") now and then.` : "."));
  lines.push(`${n} exercise${n === 1 ? "" : "s"}${b.session.minutes ? `, about ${b.session.minutes} minutes` : ""}${o.seatedOrStanding ? `, ${o.seatedOrStanding}` : ""}.`);
  if (b.session.objective) lines.push(`Objective: ${b.session.objective}.`);
  if (b.session.context) lines.push(`Your coaching brief goes to her AI: ${b.session.context}`);
  for (const e of b.exercises) {
    const bits: string[] = [];
    if (e.stretch !== null) bits.push(`encourages going ${stretchWords(e.slug, e.stretch)} once the target is easy`);
    if (e.note) bits.push(`says your note: "${e.note}"`);
    if (e.watch?.length) bits.push(`watches for ${watchItems(e.watch).map((w) => w.label.toLowerCase()).join(", ")}`);
    if (e.ceiling != null) bits.push(`never coaches above ${Math.round(e.ceiling)}° (precaution); says "that's high enough" past it, and flags it for you`);
    if (e.restAfterMs) bits.push(`then rests ${Math.round(e.restAfterMs / 1000)} s`);
    if (bits.length) lines.push(`${e.name}: ${bits.join("; ")}.`);
  }
  const talk = b.patient.communication ? communicationSummary(b.patient.communication) : null;
  if (talk) lines.push(`She adjusts how she talks: ${talk.toLowerCase()}.`);
  if (b.patient.caregiver) lines.push("She knows a caregiver is with them.");
  const gaps: KnowsGap[] = [];
  if (!b.patient.goal) gaps.push({ what: "No goal on the patient", effect: "Leena can't tie the exercises to what matters to them." });
  if (!o.affectedSide) gaps.push({ what: "No affected side set", effect: "Leena treats both sides the same." });
  if (!talk) gaps.push({ what: "No communication needs set", effect: "Leena assumes they hear and see well and follow instructions easily." });
  if (n && b.exercises.every((e) => !e.note)) gaps.push({ what: "No notes on the exercises", effect: "Leena uses only her standard cues." });
  return { lines, gaps };
}
