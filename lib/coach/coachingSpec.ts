// ============================================================
// lib/coach/coachingSpec.ts
// ============================================================
// The coaching spec (docs/COACH_PLAN.md step C1, v0.84.0): for each exercise, what Leena is coaching towards, written
// once, drafted by Claude and approved by a physio. Objectives (clinical and in the patient's words), one sentence on
// why it matters, what matters in each phase of a good rep, the faults most important first, each with why it matters
// and a ladder of cues (said in turn: the first time, the second, the third), easier and harder versions in words, and
// when to stop or ease.
//
// One spec per exercise, shared by its sides (`specKeyOf`: today's slugs shoulder_flexion_right / _left / _bilateral are
// one exercise, "shoulder_flexion"; after T1 the key becomes the exercise's id). A fault that names a "what to watch for"
// item (lib/brief/watchFor.ts) is measured when that item is (`measuredFault`); any other fault is watched by the AI
// in words. `forSlug` drops the faults that don't apply to a side (uneven arms on a one-arm exercise).
//
// The spec never changes what counts or goes past the physio's limits: it is coaching words only. Only an APPROVED spec
// reaches a session (`specFacts`, in the AI's session record, lib/brief/brief.ts `exerciseFacts`). Pure: coachingSpec.test.ts.
// ============================================================

import { WATCH, watchFor } from "@/lib/brief/watchFor";

export const PHASES = ["start", "lift", "top", "hold", "lower"] as const;
export type Phase = (typeof PHASES)[number];
export const PHASE_LABEL: Record<Phase, string> = { start: "Starting position", lift: "On the way up", top: "At the top", hold: "The hold", lower: "Coming down" };

export type SpecFault = {
  /** A "what to watch for" id (measured where that item is), or `custom_<words>` (watched in words only). */
  id: string;
  label: string;
  /** For the AI and the physio: why it matters. */
  why: string;
  /** What Leena says, in turn: the first time, the second, the third. Short, plain, never degrees. */
  cues: string[];
};

export type CoachingSpec = {
  format: 1;
  objectives: { clinical: string; patient: string };
  /** One sentence Leena can say: why this exercise matters. */
  why: string;
  /** What matters in each phase of a good rep (phases with nothing to say are left out). */
  phases: { phase: Phase; focus: string }[];
  /** Most important first. */
  faults: SpecFault[];
  /** Ways to make it easier / harder, in words, always within the physio's target, stretch, ceiling and precautions. */
  easier: string[];
  harder: string[];
  /** When Leena stops pushing, eases or flags it for the physio. */
  stopIf: string[];
  /** For the physio only. */
  notes?: string;
};

export type SpecStatus = "draft" | "approved";

export const LIMITS = {
  objective: 240, why: 200, focus: 200, label: 60, faultWhy: 240, cue: 90, cueWords: 16, item: 160, notes: 800,
  faults: 8, cues: 3, list: 5,
};

/** Today's slugs to the exercise a spec belongs to (one per movement until T1 adds more exercises). */
export function specKeyOf(slug: string): string | null {
  if (slug.startsWith("shoulder_flexion")) return "shoulder_flexion";
  if (slug.startsWith("shoulder_abduction")) return "shoulder_abduction";
  if (slug.startsWith("knee_extension")) return "knee_extension";
  if (slug.startsWith("standing_side_bend")) return "side_bend";
  if (slug === "sit_to_stand") return "sit_to_stand";
  return null;
}

/** The exercise's name in the Library (until T1 names the exercises). */
export const SPEC_KEY_NAME: Record<string, string> = {
  shoulder_flexion: "Active forward arm raise",
  shoulder_abduction: "Active side arm raise",
  knee_extension: "Seated knee straightening",
  side_bend: "Side bend",
  sit_to_stand: "Sit to stand",
};

const DEGREES = /\d\s*(°|deg|degree)/i;
const CONTROL = /[\u0000-\u001f\u007f]+/g;

function text(v: unknown, max: number): string | null {
  if (typeof v !== "string") return null;
  const t = v.replace(CONTROL, " ").replace(/\s+/g, " ").trim();
  if (!t) return null;
  return t.length > max ? t.slice(0, max).replace(/\s+\S*$/, "") + "…" : t;
}

function list(v: unknown, max: number, n: number): string[] {
  return Array.isArray(v) ? v.map((x) => text(x, max)).filter((x): x is string => !!x).slice(0, n) : [];
}

const words = (s: string) => s.split(/\s+/).filter(Boolean).length;
const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 40);

/** Checks and tidies a spec (from the editor, Claude's draft or the database). Returns the spec and what was wrong;
 *  `ok` is false when something a session needs is missing or a cue breaks the rules (degrees, too long). */
export function cleanSpec(raw: unknown): { spec: CoachingSpec; problems: string[]; ok: boolean } {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, any>;
  const problems: string[] = [];
  const objectives = {
    clinical: text(r.objectives?.clinical, LIMITS.objective) ?? "",
    patient: text(r.objectives?.patient, LIMITS.objective) ?? "",
  };
  if (!objectives.clinical) problems.push("The clinical objective is missing.");
  if (!objectives.patient) problems.push("The objective in the patient's words is missing.");
  const why = text(r.why, LIMITS.why) ?? "";
  if (!why) problems.push("Why it matters (one sentence Leena can say) is missing.");

  const seenPhase = new Set<Phase>();
  const phases: CoachingSpec["phases"] = [];
  for (const p of Array.isArray(r.phases) ? r.phases : []) {
    const phase = PHASES.find((k) => k === p?.phase);
    const focus = text(p?.focus, LIMITS.focus);
    if (phase && focus && !seenPhase.has(phase)) { seenPhase.add(phase); phases.push({ phase, focus }); }
  }
  phases.sort((a, b) => PHASES.indexOf(a.phase) - PHASES.indexOf(b.phase));

  const ids = new Set<string>();
  const faults: SpecFault[] = [];
  for (const f of Array.isArray(r.faults) ? r.faults : []) {
    const label = text(f?.label, LIMITS.label);
    if (!label) continue;
    const known = WATCH.find((w) => w.id === f?.id);
    let id = known ? known.id : `custom_${slugify(typeof f?.id === "string" && f.id.startsWith("custom_") ? f.id.slice(7) : label)}`;
    if (ids.has(id)) continue;
    ids.add(id);
    const cues = list(f?.cues, LIMITS.cue, LIMITS.cues);
    for (const c of cues) {
      if (DEGREES.test(c)) problems.push(`"${label}": a cue names degrees ("${c}"). Leena never says degrees to patients.`);
      if (words(c) > LIMITS.cueWords) problems.push(`"${label}": a cue is over ${LIMITS.cueWords} words ("${c}").`);
    }
    if (!cues.length) problems.push(`"${label}" has no cue.`);
    faults.push({ id, label, why: text(f?.why, LIMITS.faultWhy) ?? "", cues });
    if (faults.length >= LIMITS.faults) break;
  }
  if (!faults.length) problems.push("No faults: list the ones that matter most, most important first.");

  const easier = list(r.easier, LIMITS.item, LIMITS.list);
  const harder = list(r.harder, LIMITS.item, LIMITS.list);
  const stopIf = list(r.stopIf, LIMITS.item, LIMITS.list);
  if (!stopIf.length) problems.push("When to stop or ease is missing.");
  for (const line of [why, objectives.patient]) if (line && DEGREES.test(line)) problems.push(`"${line}" names degrees; Leena may say it to the patient.`);

  const spec: CoachingSpec = { format: 1, objectives, why, phases, faults, easier, harder, stopIf };
  const notes = text(r.notes, LIMITS.notes);
  if (notes) spec.notes = notes;
  return { spec, problems, ok: problems.length === 0 };
}

/** Whether the camera checks this fault (a "what to watch for" item the engine detects). */
export function measuredFault(id: string): boolean {
  return (WATCH.find((w) => w.id === id)?.detect.length ?? 0) > 0;
}

/** The spec for one side of the exercise: faults that are "what to watch for" items not fitting the slug are dropped
 *  (uneven arms on a one-arm raise, the other arm joining in on a both-arms raise). Custom faults always stay. */
export function forSlug(spec: CoachingSpec, slug: string): CoachingSpec {
  const fits = new Set(watchFor(slug).map((w) => w.id));
  return { ...spec, faults: spec.faults.filter((f) => f.id.startsWith("custom_") || fits.has(f.id)) };
}

/** For the AI's session record: an approved spec, in every prompt for its exercise. */
/** `focus`: the fault ids today's plan works on (v0.87.2). With them, only those faults are given in full and the rest as
 *  one line with their first cue: the whole spec (8 faults, 3 cues each, about 6,000 characters for the forward raise)
 *  pushed the brain's view past its limit in run A-25DE63B1, so the brain was never heard on a planned exercise. */
export function specFacts(spec: CoachingSpec | null | undefined, focus?: string[]): string[] {
  if (!spec) return [];
  const out: string[] = [];
  const inFocus = (id: string) => !focus?.length || focus.includes(id);
  out.push(`COACHING SPEC (approved by the clinic's physio; coach to it): objective ${spec.objectives.clinical}; in the patient's words: "${spec.objectives.patient}". Why it matters (you may say it once): "${spec.why}"`);
  if (spec.phases.length) out.push(`A good rep: ${spec.phases.map((p) => `${PHASE_LABEL[p.phase].toLowerCase()}: ${p.focus}`).join("; ")}.`);
  spec.faults.forEach((f, i) => {
    if (!inFocus(f.id)) return;
    out.push(`Fault ${i + 1} (${i === 0 ? "most important" : "then"}), ${f.label}${measuredFault(f.id) ? " (the camera checks it)" : " (not measured: watch the reps in words)"}: ${f.why} Cues, in turn: ${f.cues.map((c) => `"${c}"`).join(", then ")}.`);
  });
  const rest = spec.faults.filter((f) => !inFocus(f.id));
  if (rest.length) out.push(`Also in the spec, after today's focus: ${rest.map((f) => `${f.label.toLowerCase()} ("${f.cues[0] ?? ""}")`).join("; ")}.`);
  if (spec.easier.length) out.push(`If they struggle, easier (only within what the physio set): ${spec.easier.join("; ")}.`);
  if (spec.harder.length) out.push(`If it is easy, harder (never past the physio's target, stretch or precaution): ${spec.harder.join("; ")}.`);
  if (spec.stopIf.length) out.push(`Stop pushing, ease off and flag it for the physio if: ${spec.stopIf.join("; ")}.`);
  return out;
}

/** A short line for the log and "What Leena knows". */
export function specLine(spec: CoachingSpec, version: number): string {
  return `coaching spec v${version}: ${spec.faults.length} fault${spec.faults.length === 1 ? "" : "s"} (${spec.faults.map((f) => f.label.toLowerCase()).join(", ")})`;
}

/** An empty spec for the editor. */
export const emptySpec = (): CoachingSpec => ({
  format: 1, objectives: { clinical: "", patient: "" }, why: "", phases: [], faults: [], easier: [], harder: [], stopIf: [],
});
