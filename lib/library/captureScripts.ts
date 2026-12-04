// ============================================================
// lib/library/captureScripts.ts
// ============================================================
// "Record new" (docs/ARCHITECTURE.md D4, step 0b PR 3): the scripts a capture can follow, what the screen tells the
// person for each attempt, and how the operator's check afterwards turns into labels (lib/testing/labels.ts: what was
// DONE, relative to the person's own target, never a verdict).
//
// Scripts: "clean" (every attempt a good one, any exercise), the owner's round 1 abduction scripts ("abduction",
// "abduction_limited", from SCRIPTS in labels.ts: one-arm and both-arms abduction only), and free movement (no script,
// not labelled). On a both-arms exercise the "other arm" attempt is left out, as labelsFromScript does.
// Pure. Tested by captureScripts.test.ts.
// ============================================================

import { SCRIPTS, type Attempt, type Fault } from "@/lib/testing/labels";

export type ScriptId = "clean" | "abduction" | "abduction_limited";
export type ScriptChoice = ScriptId | "free";

export type ScriptInfo = { id: ScriptChoice; name: string; about: string; target?: "default" | "limited" };

const isAbduction = (slug: string) => slug.startsWith("shoulder_abduction_");
export const isBothSides = (slug: string) => /_bilateral$/.test(slug);

/** The scripts offered for a template. */
export function scriptsFor(slug: string): ScriptInfo[] {
  const list: ScriptInfo[] = [
    { id: "clean", name: "Clean reps", about: "Every attempt a good one: up to the target, held, good form." },
  ];
  if (isAbduction(slug)) {
    list.push(
      { id: "abduction", name: "Abduction, round 1", about: "Eight attempts moving freely: clean ones and one of each common fault.", target: "default" },
      { id: "abduction_limited", name: "Abduction, limited", about: "Eight attempts as a stiff, weak shoulder: slow, a lower target (about 65°), the compensations patients use.", target: "limited" },
    );
  }
  list.push({ id: "free", name: "Free movement", about: "No script: the recording is saved unlabelled." });
  return list;
}

/** The target suggested for a script (the template's own, or about 65° for the limited script). */
export function suggestedTarget(script: ScriptChoice, templateTarget: number | null): number | null {
  return script === "abduction_limited" ? 65 : templateTarget;
}

/** The attempts a script plans, for this exercise. `reps` is used by "clean". */
export function scriptAttempts(script: ScriptChoice, slug: string, reps: number): Attempt[] {
  if (script === "free") return [];
  if (script === "clean") return Array.from({ length: Math.max(1, Math.min(30, Math.round(reps))) }, () => ({ reached: true, held: true, faults: [] }));
  const both = isBothSides(slug);
  return SCRIPTS[script].filter((a) => !(both && a.faults.includes("other_arm"))).map((a) => ({ ...a, faults: [...a.faults] }));
}

/** How each fault is asked for on screen. */
const FAULT_ASK: Record<Fault, string> = {
  in_front: "lift it forward, in front of you, not out to the side",
  bent_elbow: "lift it with the elbow bent",
  too_low: "stop well short of the target",
  hold: "reach the target, then drop straight back down",
  other_arm: "lift the other arm a little too",
  one_side: "lift one side only",
  trunk_lean: "lean your body away to get higher",
  shoulder_hitch: "shrug the shoulder up as you lift",
  other: "do something different",
};

/** What the screen says for one attempt, e.g. "Lift it with the elbow bent". */
export function stepText(a: Attempt): string {
  const asks: string[] = [];
  if (!a.reached) asks.push(a.note ? `stop short of the target (${a.note})` : FAULT_ASK.too_low);
  else if (!a.held) asks.push(FAULT_ASK.hold);
  for (const f of a.faults) if (f !== "too_low" && f !== "hold") asks.push(FAULT_ASK[f]);
  if (!asks.length) return a.note ? `A good one (${a.note}): up to the target and hold` : "A good one: up to the target and hold";
  const s = asks.join(", and ");
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** The short label of a planned attempt, for the check list ("Clean", "Bent elbow"…). */
export function attemptTag(a: Attempt): string {
  const bits: string[] = [];
  if (!a.reached) bits.push("Short of target");
  else if (!a.held) bits.push("Not held");
  for (const f of a.faults) if (f !== "too_low" && f !== "hold") bits.push(FAULT_TAG[f]);
  return bits.length ? bits.join(" + ") : "Clean";
}

export const FAULT_TAG: Record<Fault, string> = {
  in_front: "Forward, not out", bent_elbow: "Bent elbow", too_low: "Short of target", hold: "Not held",
  other_arm: "Other arm", one_side: "One side", trunk_lean: "Leaning", shoulder_hitch: "Shrug", other: "Other",
};

/** Faults the operator can mark on an attempt that went differently. */
export const MARKABLE: Fault[] = ["in_front", "bent_elbow", "other_arm", "one_side", "trunk_lean", "shoulder_hitch", "other"];

/** The operator's check of one attempt. */
export type Check =
  | { kind: "planned" }
  | { kind: "skipped" }
  | { kind: "different"; reached: boolean; held: boolean; faults: Fault[]; note?: string };

/** One label row as app/api/session/labels saves it (source "script"). */
export type LabelRow = {
  attempt: number; reached: boolean; held: boolean; faults: Fault[]; note: string | null; as_planned: boolean;
};

/**
 * The labels for a capture: each planned attempt with the operator's check. A skipped attempt (not done) is left out, and
 * the attempts are numbered as done. Extra attempts the operator added come after, as checked ("different").
 */
export function labelRows(planned: Attempt[], checks: Check[]): LabelRow[] {
  const rows: LabelRow[] = [];
  const n = Math.max(planned.length, checks.length);
  for (let i = 0; i < n; i++) {
    const c = checks[i] ?? { kind: "planned" };
    const p = planned[i];
    if (c.kind === "skipped") continue;
    if (c.kind === "planned") {
      if (!p) continue;
      rows.push({ attempt: rows.length, reached: p.reached, held: p.reached && p.held, faults: clean(p.faults), note: trimNote(p.note), as_planned: true });
    } else {
      rows.push({ attempt: rows.length, reached: c.reached, held: c.reached && c.held, faults: clean(c.faults), note: trimNote(c.note), as_planned: false });
    }
  }
  return rows;
}

const FAULTS = new Set<Fault>(["in_front", "bent_elbow", "too_low", "hold", "other_arm", "one_side", "trunk_lean", "shoulder_hitch", "other"]);
/** Only known faults, once each; "too_low" and "hold" are carried by reached and held. */
function clean(fs: readonly string[]): Fault[] {
  return Array.from(new Set(fs.filter((f): f is Fault => FAULTS.has(f as Fault) && f !== "too_low" && f !== "hold")));
}
const trimNote = (s: string | undefined | null) => {
  const t = (s ?? "").trim().replace(/\s+/g, " ").slice(0, 300);
  return t || null;
};

/** Label rows from untrusted input (the labels route): anything malformed is refused, so returns null. */
export function parseLabelRows(input: unknown): LabelRow[] | null {
  if (!Array.isArray(input) || input.length === 0 || input.length > 60) return null;
  const rows: LabelRow[] = [];
  for (const [i, r] of input.entries()) {
    if (!r || typeof r !== "object") return null;
    const o = r as Record<string, unknown>;
    if (o.attempt !== i || typeof o.reached !== "boolean" || typeof o.held !== "boolean" || typeof o.as_planned !== "boolean") return null;
    if (!Array.isArray(o.faults) || o.faults.some((f) => typeof f !== "string" || !FAULTS.has(f as Fault))) return null;
    if (o.note != null && typeof o.note !== "string") return null;
    rows.push({ attempt: i, reached: o.reached, held: o.reached && o.held, faults: clean(o.faults as string[]), note: trimNote(o.note as string | null), as_planned: o.as_planned });
  }
  return rows;
}

export const isScript = (s: unknown): s is ScriptId => s === "clean" || s === "abduction" || s === "abduction_limited";

/** What the session screen is told about a capture (app/session/page.tsx): the person by code, and the script. */
export type CaptureInfo = {
  subjectCode: string; script: ScriptChoice;
  /** v0.43.0: film this capture (video consent active, the clinic films captures): quality and limits. */
  video?: { quality: "480" | "360" | "240"; maxSeconds: number; awaySeconds: number };
};
