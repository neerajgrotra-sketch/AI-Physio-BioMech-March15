// ============================================================
// lib/coach/exercisePlan.ts
// ============================================================
// Today's plan for each exercise (docs/COACH_PLAN.md step C2, v0.85.0). While the patient reads the welcome screen,
// one Claude call (app/api/coach/plan) reads each exercise's APPROVED coaching spec (C1), what the physio set for this
// patient (target, stretch, ceiling and precaution, note, what to watch for) and the patient's history, and writes a
// short plan per exercise: today's aim in the patient's words (said after the intro), the one or two faults to work on
// first and the cue to start each with, the order to ease things if they struggle, and what success looks like today.
//
// The plan only chooses words and what to coach first: it never changes what counts, the target or the physio's limits
// (the brain's guardrails still decide every ease). Only exercises with an approved spec get one; without an answer in
// time, or with one that fails the checks, the exercise runs as before. Pure: exercisePlan.test.ts.
// ============================================================

import { forSlug, LIMITS, specFacts, type CoachingSpec } from "@/lib/coach/coachingSpec";
import { exerciseFacts, type BriefExercise } from "@/lib/brief/brief";
import { EASE_STEPS, type EaseStep, type ExercisePlan, type PlanFocus } from "@/lib/coach/planFacts";

export * from "@/lib/coach/planFacts";

export const PLAN_LIMITS = { aimWords: 16, aim: 120, success: 200, why: 300, focus: 2 };
const DEGREES = /\d\s*(°|deg|degree)/i;
const words = (s: string) => s.split(/\s+/).filter(Boolean).length;

function text(v: unknown, max: number): string | null {
  if (typeof v !== "string") return null;
  const t = v.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
  if (!t) return null;
  return t.length > max ? t.slice(0, max).replace(/\s+\S*$/, "") + "…" : t;
}

/** Checks one plan against the exercise's spec. Returns null when it can't be used (no aim, a degree in what Leena
 *  says, a focus fault not in the spec); otherwise the tidied plan. */
export function cleanPlan(raw: unknown, spec: CoachingSpec): ExercisePlan | null {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, any>;
  const aim = text(r.aim, PLAN_LIMITS.aim);
  if (!aim || DEGREES.test(aim) || words(aim) > PLAN_LIMITS.aimWords) return null;
  const focus: PlanFocus[] = [];
  for (const f of Array.isArray(r.focus) ? r.focus : []) {
    const fault = spec.faults.find((x) => x.id === f?.faultId);
    if (!fault || focus.some((x) => x.faultId === fault.id)) continue;
    let cue = text(f?.cue, LIMITS.cue) ?? fault.cues[0] ?? null;
    if (!cue || DEGREES.test(cue) || words(cue) > LIMITS.cueWords) cue = fault.cues[0] ?? null;
    if (!cue) continue;
    focus.push({ faultId: fault.id, label: fault.label, cue });
    if (focus.length >= PLAN_LIMITS.focus) break;
  }
  if (!focus.length && spec.faults[0]?.cues[0]) focus.push({ faultId: spec.faults[0].id, label: spec.faults[0].label, cue: spec.faults[0].cues[0] });
  const ease = Array.from(new Set((Array.isArray(r.ease) ? r.ease : []).filter((s: unknown): s is EaseStep => EASE_STEPS.includes(s as EaseStep))));
  return {
    aim: /[.!?]$/.test(aim) ? aim : `${aim}.`,
    focus,
    ease: ease.length ? ease : ["demonstrate", "hold", "reps", "target"],
    success: text(r.success, PLAN_LIMITS.success) ?? "",
    why: text(r.why, PLAN_LIMITS.why) ?? "",
  };
}

/** A line for the log and the physio. */
export function planLine(name: string, plan: ExercisePlan): string {
  return `${name}: "${plan.aim}" · first ${plan.focus.map((f) => f.label.toLowerCase()).join(", then ")} · ease ${plan.ease.join(" > ")}`;
}

// ── The request ─────────────────────────────────────────────

export const PLAN_SYSTEM = `You are a senior physiotherapist preparing today's plan for each exercise in a home session.
Leena, a warm AI coach, will guide the patient by webcam and voice; the camera counts repetitions against the physio's
target. For each exercise you get its approved coaching spec (faults most important first, with cues), what the physio
set for this patient, and the patient's history. Write a plan per exercise by calling write_plans exactly once.

For each exercise:
- aim: ONE short sentence Leena says to the patient after introducing the exercise: what today is about for THEM,
  plain and warm, at most ${PLAN_LIMITS.aimWords} words, never degrees or numbers of degrees, never blame, never a
  greeting ("Welcome back", "Hi"): the patient has already been greeted and calibrated when it is said. Tie it to
  their goal or progress when that helps ("Let's keep that arm nice and straight today, like last time.").
- focus: the 1-2 faults (ids from the spec) to work on first for this patient today, and the cue to start each with
  (from the spec, or a variation of it in the same spirit, at most ${LIMITS.cueWords} words). Prefer what the physio
  asked to watch for and what the history suggests; the spec's order otherwise.
- ease: what to try first if they struggle, in order, from: ${EASE_STEPS.join(", ")} (a lower target only within the
  physio's limits; after surgery or with a precaution, prefer showing it again and a shorter hold).
- success: one sentence on what a good result looks like today (for the review afterwards).
- why: one or two sentences for the physio on why this plan.

Never go past the physio's target, stretch or precaution, never diagnose, and keep every patient-facing line kind.`;

export const PLAN_TOOL = {
  name: "write_plans",
  description: "Write today's plan for each exercise.",
  input_schema: {
    type: "object",
    properties: {
      plans: {
        type: "array",
        items: {
          type: "object",
          properties: {
            index: { type: "integer", description: "The exercise's number in the request" },
            aim: { type: "string", maxLength: PLAN_LIMITS.aim },
            focus: {
              type: "array", maxItems: PLAN_LIMITS.focus,
              items: { type: "object", properties: { faultId: { type: "string" }, cue: { type: "string", maxLength: LIMITS.cue } }, required: ["faultId", "cue"] },
            },
            ease: { type: "array", items: { type: "string", enum: [...EASE_STEPS] } },
            success: { type: "string", maxLength: PLAN_LIMITS.success },
            why: { type: "string", maxLength: PLAN_LIMITS.why },
          },
          required: ["index", "aim", "focus", "ease", "success", "why"],
        },
      },
    },
    required: ["plans"],
  },
} as const;

export type PlanItem = { index: number; name: string; brief: BriefExercise; spec: CoachingSpec };

/** The exercises that can get a plan: those whose Brief carries an approved spec. */
export function planItems(briefs: (BriefExercise | null | undefined)[], names: string[]): PlanItem[] {
  const out: PlanItem[] = [];
  briefs.forEach((b, index) => { if (b?.spec) out.push({ index, name: names[index] ?? b.name, brief: b, spec: forSlug(b.spec, b.slug) }); });
  return out;
}

/** The request text: the session, then each exercise with its spec and what the physio set. Degrees here are for
 *  Claude only (the checks keep them out of what Leena says). */
export function planRequestText(items: PlanItem[], session: { history: string[]; goal?: string | null; profile?: string | null }): string {
  const lines: string[] = [];
  if (session.goal) lines.push(`The patient's goal: ${session.goal}`);
  if (session.profile) lines.push(`The patient: ${session.profile}`);
  if (session.history.length) lines.push("History:", ...session.history.map((h) => `- ${h}`));
  for (const it of items) {
    const { spec: _s, ...rest } = it.brief;
    lines.push("", `EXERCISE ${it.index}: ${it.name}`);
    lines.push(...exerciseFacts({ ...rest, spec: null }).map((f) => `- ${f}`));
    lines.push(...specFacts(it.spec).map((f) => `- ${f}`));
    lines.push(`- Fault ids in this spec: ${it.spec.faults.map((f) => f.id).join(", ")}.`);
  }
  return lines.join("\n");
}

/** What each plan was built from, for the physio's full-cycle view: the session's facts, and per exercise the facts
 *  given about it (the physio's settings, the spec's version). Same words as the request. */
export type PlanBasis = { session: string[]; exercises: { index: number; lines: string[] }[] };

export function planBasis(items: PlanItem[], session: { history: string[]; goal?: string | null; profile?: string | null }): PlanBasis {
  const s: string[] = [];
  if (session.goal) s.push(`Goal: ${session.goal}`);
  if (session.profile) s.push(`Profile: ${session.profile}`);
  s.push(...session.history);
  return {
    session: s.slice(0, 40).map((x) => x.slice(0, 300)),
    exercises: items.map((it) => {
      const { spec: _s, plan: _p, ...rest } = it.brief;
      return { index: it.index, lines: [
        `Coaching spec v${it.brief.specVersion ?? "?"}: ${it.spec.faults.map((f) => f.label).join(", ")}`,
        ...exerciseFacts({ ...rest, spec: null }),
      ].slice(0, 20).map((x) => x.slice(0, 400)) };
    }),
  };
}

/** Matches Claude's answer to the exercises, checking each plan. */
export function plansFrom(raw: unknown, items: PlanItem[]): Map<number, ExercisePlan> {
  const out = new Map<number, ExercisePlan>();
  const list = Array.isArray((raw as any)?.plans) ? (raw as any).plans : [];
  for (const p of list) {
    const it = items.find((x) => x.index === p?.index);
    if (!it || out.has(it.index)) continue;
    const plan = cleanPlan(p, it.spec);
    if (plan) out.set(it.index, plan);
  }
  return out;
}

/** Plans as saved with the run (session_results.coach_plans): a list, cleaned again on the server. */
export type SavedPlan = ExercisePlan & { slug: string; name: string; specVersion: number | null; index?: number };

export function cleanSavedPlans(raw: unknown): SavedPlan[] | null {
  if (!Array.isArray(raw)) return null;
  const out: SavedPlan[] = [];
  for (const p of raw.slice(0, 30)) {
    const slug = text(p?.slug, 80), name = text(p?.name, 120), aim = text(p?.aim, PLAN_LIMITS.aim);
    if (!slug || !name || !aim) continue;
    const focus = (Array.isArray(p.focus) ? p.focus : []).slice(0, PLAN_LIMITS.focus)
      .map((f: any) => ({ faultId: text(f?.faultId, 60) ?? "", label: text(f?.label, LIMITS.label) ?? "", cue: text(f?.cue, LIMITS.cue) ?? "" }))
      .filter((f: PlanFocus) => f.faultId && f.cue);
    const ease = (Array.isArray(p.ease) ? p.ease : []).filter((s: unknown): s is EaseStep => EASE_STEPS.includes(s as EaseStep));
    out.push({ slug, name, aim, focus, ease, success: text(p.success, PLAN_LIMITS.success) ?? "", why: text(p.why, PLAN_LIMITS.why) ?? "",
      specVersion: typeof p.specVersion === "number" ? p.specVersion : null, ...(typeof p.index === "number" ? { index: Math.round(p.index) } : {}) });
  }
  return out.length ? out : null;
}
