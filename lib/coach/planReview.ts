// ============================================================
// lib/coach/planReview.ts
// ============================================================
// How the plan went, after the session (docs/COACH_PLAN.md C4, v0.86.0). When a run is saved (finished, ended early or
// walked away from), app/api/coach/plan/review reads the plans (C2), how each went live (C3, planTrack.ts) and the
// results, and Claude writes a review: per exercise met / partly / not met / not reached, what worked, what to change
// next time and the focus for the next plan; and the session overall. Without an answer, `fallbackReview` says the same
// from the numbers. Saved in session_results.plan_cycle.review, shown to the physio, and read by the next session's plan
// (`reviewFacts`). Pure: planReview.test.ts.
// ============================================================

import type { SavedPlan } from "@/lib/coach/exercisePlan";
import { EASE_WORDS } from "@/lib/coach/planFacts";
import { VERDICT_WORDS, type ExerciseTrack } from "@/lib/coach/planTrack";

export const OUTCOMES = ["met", "partly", "not_met", "not_reached"] as const;
export type Outcome = (typeof OUTCOMES)[number];
export const OUTCOME_WORDS: Record<Outcome, string> = { met: "Met", partly: "Partly met", not_met: "Not met", not_reached: "Not reached" };

export type ExerciseReview = { slug: string; name: string; outcome: Outcome; worked: string; change: string; nextFocus: string };
export type PlanReview = {
  outcome: Outcome; summary: string; nextTime: string;
  exercises: ExerciseReview[];
  by: "claude" | "numbers"; model: string | null; at: string;
};

/** What the review reads about the run's results, per exercise (from exercise_results). */
export type RunNumbers = { slug: string; counted: number; prescribed: number; attempted: number };

const cut = (v: unknown, n: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, n) : "");

// ── The request ─────────────────────────────────────────────

export const REVIEW_SYSTEM = `You are a senior physiotherapist reviewing how an AI coach (Leena) delivered today's plan
in a camera-guided home session. Before the session she wrote a plan per exercise (aim, the faults to correct first and
their cues, the order to ease things, what success looks like). During it she tracked each focus fault (seen, cued,
fixed after the cue), her eases, and a running verdict. Judge each exercise's plan against what happened, and the
session overall, by calling write_review exactly once.

- outcome per exercise: met (the success described was reached), partly, not_met, or not_reached (never started).
- worked: one sentence on what worked (which cue fixed what), plain clinical English for the physio.
- change: one sentence on what to do differently next time (a different cue, an earlier ease, a different first focus).
- nextFocus: the fault or idea the next plan should start with, a few words.
- outcome / summary / nextTime for the whole session: how well the plans served the patient and the one thing to
  change next session. Say if the session ended early.
Be specific and honest; never invent numbers that are not given; no diagnosis.
The app does not record pain, symptoms or how the patient felt during exercises: never say pain was or wasn't reported,
felt or absent, and never infer comfort from the counts.`;

const OUT = { type: "string", enum: [...OUTCOMES] };
export const REVIEW_TOOL = {
  name: "write_review",
  description: "Write the review of how each exercise's plan went, and the session overall.",
  input_schema: {
    type: "object",
    properties: {
      outcome: OUT, summary: { type: "string", maxLength: 500 }, nextTime: { type: "string", maxLength: 300 },
      exercises: {
        type: "array",
        items: {
          type: "object",
          properties: { slug: { type: "string" }, outcome: OUT, worked: { type: "string", maxLength: 300 }, change: { type: "string", maxLength: 300 }, nextFocus: { type: "string", maxLength: 100 } },
          required: ["slug", "outcome", "worked", "change", "nextFocus"],
        },
      },
    },
    required: ["outcome", "summary", "nextTime", "exercises"],
  },
} as const;

export function reviewRequestText(plans: SavedPlan[], tracks: ExerciseTrack[], numbers: RunNumbers[], ended: string): string {
  const lines = [`How the session ended: ${ended}.`];
  for (const p of plans) {
    const t = tracks.find((x) => x.slug === p.slug);
    const n = numbers.find((x) => x.slug === p.slug);
    lines.push("", `EXERCISE ${p.slug}: ${p.name}`);
    lines.push(`- Plan: aim "${p.aim}"; first ${p.focus.map((f) => `${f.label || f.faultId} (cue "${f.cue}")`).join(", then ")}; ease order ${p.ease.map((e) => EASE_WORDS[e]).join(", then ")}.`);
    if (p.success) lines.push(`- Success was to be: ${p.success}`);
    if (!t) { lines.push("- Never started."); continue; }
    lines.push(`- Result: ${n ? `${n.counted} counted of ${n.prescribed} prescribed, ${n.attempted} tried` : `${t.counted} counted of ${t.reps} tried`}; ended ${t.ended ?? "without finishing"}.`);
    for (const f of t.focus) lines.push(`- ${f.label}: ${f.measured ? `seen in ${f.seen} reps, ` : "not measured, "}cued ${f.cued} (the plan's own cue ${f.planCue}), fixed after a cue ${f.fixed}.`);
    if (t.eases.length) lines.push(`- Eased: ${t.eases.map((e) => `${e.detail}${e.asPlanned ? "" : " (out of the plan's order)"}`).join("; ")}.`);
    lines.push(`- Live verdict at the end: ${VERDICT_WORDS[t.verdict]} (${t.why}).`);
    const tl = t.events.filter((e) => e.kind !== "start").slice(-12).map((e) => `${Math.round(e.t / 1000)}s ${e.text}`);
    if (tl.length) lines.push(`- Timeline: ${tl.join(" | ")}`);
  }
  return lines.join("\n");
}

export function cleanReview(raw: unknown, plans: SavedPlan[], model: string | null, at: string): PlanReview | null {
  const r = (raw && typeof raw === "object" ? raw : null) as Record<string, any> | null;
  if (!r || !OUTCOMES.includes(r.outcome)) return null;
  const summary = cut(r.summary, 500);
  if (!summary) return null;
  const exercises: ExerciseReview[] = [];
  for (const p of plans) {
    const e = (Array.isArray(r.exercises) ? r.exercises : []).find((x: any) => x?.slug === p.slug);
    if (!e || !OUTCOMES.includes(e.outcome)) continue;
    exercises.push({ slug: p.slug, name: p.name, outcome: e.outcome, worked: cut(e.worked, 300), change: cut(e.change, 300), nextFocus: cut(e.nextFocus, 100) });
  }
  return { outcome: r.outcome, summary, nextTime: cut(r.nextTime, 300), exercises, by: "claude", model, at };
}

/** The same judgement from the numbers alone (no AI answer). */
export function fallbackReview(plans: SavedPlan[], tracks: ExerciseTrack[], numbers: RunNumbers[], ended: string, at: string): PlanReview {
  const exercises: ExerciseReview[] = plans.map((p) => {
    const t = tracks.find((x) => x.slug === p.slug);
    const n = numbers.find((x) => x.slug === p.slug);
    if (!t) return { slug: p.slug, name: p.name, outcome: "not_reached", worked: "", change: "Not reached this session.", nextFocus: p.focus[0]?.label ?? "" };
    const counted = n?.counted ?? t.counted, of = n?.prescribed ?? Math.max(t.reps, 1);
    const outcome: Outcome = counted >= of && t.verdict !== "off_track" ? "met" : counted * 2 >= of ? "partly" : "not_met";
    const fixed = t.focus.filter((f) => f.fixed > 0);
    const stuck = t.focus.find((f) => f.measured && f.seen > 0 && f.fixed === 0 && f.cued > 0);
    return {
      slug: p.slug, name: p.name, outcome,
      worked: fixed.length ? `The cue fixed ${fixed.map((f) => f.label.toLowerCase()).join(" and ")}.` : counted ? `${counted} of ${of} counted.` : "",
      change: stuck ? `${stuck.label} stayed after ${stuck.cued} cue${stuck.cued === 1 ? "" : "s"}: try another cue or ease sooner.` : outcome === "met" ? "Keep the plan." : "Ease sooner.",
      nextFocus: (stuck ?? t.focus.find((f) => f.seen > 0) ?? t.focus[0])?.label ?? "",
    };
  });
  const met = exercises.filter((e) => e.outcome === "met").length;
  const outcome: Outcome = met === exercises.length ? "met" : met > 0 || exercises.some((e) => e.outcome === "partly") ? "partly" : exercises.every((e) => e.outcome === "not_reached") ? "not_reached" : "not_met";
  return {
    outcome, summary: `${met} of ${exercises.length} exercise plan${exercises.length === 1 ? "" : "s"} met; the session ${ended}.`,
    nextTime: exercises.find((e) => e.outcome !== "met")?.change ?? "Keep the plans.", exercises, by: "numbers", model: null, at,
  };
}

/** For the next session's plan request: how the last session's plans went. */
export function reviewFacts(review: PlanReview | null | undefined): string[] {
  if (!review) return [];
  return [
    `Last session's plans: ${OUTCOME_WORDS[review.outcome].toLowerCase()}. ${review.summary}${review.nextTime ? ` Next time: ${review.nextTime}` : ""}`,
    ...review.exercises.map((e) => `Last time, ${e.name}: ${OUTCOME_WORDS[e.outcome].toLowerCase()}.${e.worked ? ` Worked: ${e.worked}` : ""}${e.change ? ` Change: ${e.change}` : ""}${e.nextFocus ? ` Start with: ${e.nextFocus}.` : ""}`),
  ].map((s) => s.slice(0, 300));
}

export function readReview(raw: unknown): PlanReview | null {
  const r = (raw && typeof raw === "object" ? raw : null) as any;
  if (!r || !OUTCOMES.includes(r.outcome) || typeof r.summary !== "string") return null;
  return {
    outcome: r.outcome, summary: cut(r.summary, 500), nextTime: cut(r.nextTime, 300), by: r.by === "claude" ? "claude" : "numbers",
    model: typeof r.model === "string" ? r.model : null, at: typeof r.at === "string" ? r.at : "",
    exercises: (Array.isArray(r.exercises) ? r.exercises : []).filter((e: any) => OUTCOMES.includes(e?.outcome)).slice(0, 30).map((e: any) => ({
      slug: cut(e.slug, 80), name: cut(e.name, 120), outcome: e.outcome, worked: cut(e.worked, 300), change: cut(e.change, 300), nextFocus: cut(e.nextFocus, 100) })),
  };
}
