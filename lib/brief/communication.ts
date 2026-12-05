// ============================================================
// lib/brief/communication.ts
// ============================================================
// The Session Brief, S2 (v0.48.0, docs/LEENA.md): how to talk with this patient. Set by the physio on the patient
// record, stored in `patients.coaching_preferences` (jsonb; it existed, unused). It changes:
//   - the voice's pace (`rateFactor`: slower for a slow pace or hard of hearing);
//   - how the AI words things (`communicationFacts`, in every coaching prompt: short lines, one instruction at a
//     time, movements described in words for low vision, plain words and repetition for memory or understanding);
//   - a tip at the start for the hard of hearing (`hearingTip`).
// Pure: communication.test.ts.
// ============================================================

export type Hearing = "good" | "hard_of_hearing" | "hearing_aid";
export type Vision = "good" | "low";
export type Understanding = "good" | "simple" | "memory";
export type Pace = "normal" | "slow";

export type Communication = { hearing?: Hearing; vision?: Vision; understanding?: Understanding; pace?: Pace };

export const COMMUNICATION_OPTIONS = {
  hearing: { good: "Hears well", hard_of_hearing: "Hard of hearing", hearing_aid: "Wears a hearing aid" },
  vision: { good: "Sees the screen well", low: "Low vision: can't follow the screen well" },
  understanding: { good: "Follows instructions well", simple: "Needs simple, short instructions", memory: "Memory problems: repeat and remind" },
  pace: { normal: "Normal pace", slow: "Needs a slower pace" },
} as const;

const pick = <T extends string>(v: unknown, allowed: Record<T, string>): T | undefined =>
  typeof v === "string" && v in allowed ? (v as T) : undefined;

export function cleanCommunication(raw: unknown): Communication {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const c: Communication = {
    hearing: pick(r.hearing, COMMUNICATION_OPTIONS.hearing),
    vision: pick(r.vision, COMMUNICATION_OPTIONS.vision),
    understanding: pick(r.understanding, COMMUNICATION_OPTIONS.understanding),
    pace: pick(r.pace, COMMUNICATION_OPTIONS.pace),
  };
  return Object.fromEntries(Object.entries(c).filter(([, v]) => v !== undefined)) as Communication;
}

/** Anything set that changes how Leena talks (all "good" / "normal" changes nothing). */
export const needsCare = (c: Communication) =>
  (!!c.hearing && c.hearing !== "good") || c.vision === "low" || (!!c.understanding && c.understanding !== "good") || c.pace === "slow";

/** The voice's speed, as a factor on the clinic's speed: slower for a slow pace, a little slower for hearing. */
export function rateFactor(c: Communication): number {
  if (c.pace === "slow") return 0.85;
  if (c.hearing === "hard_of_hearing" || c.hearing === "hearing_aid" || c.understanding === "memory") return 0.92;
  return 1;
}

/** For the AI's session record (every prompt). */
export function communicationFacts(c: Communication): string[] {
  const out: string[] = [];
  if (c.hearing === "hard_of_hearing" || c.hearing === "hearing_aid")
    out.push("The patient is hard of hearing: short, clear sentences, plain words, no long explanations.");
  if (c.vision === "low")
    out.push("The patient has low vision and can't follow the screen well: describe every movement in words (which arm, which way, how high in body terms like 'to shoulder height'); never say 'watch me' or 'like the picture'.");
  if (c.understanding === "simple")
    out.push("Keep instructions simple: one instruction at a time, everyday words, at most 10 words a line.");
  if (c.understanding === "memory")
    out.push("The patient has memory problems: one instruction at a time, repeat the key instruction now and then, and remind them what to do next.");
  if (c.pace === "slow") out.push("The patient needs a slower pace: never hurry them, and leave time between instructions.");
  return out;
}

/** Said once at the start for the hard of hearing (before the camera turns on). */
export function hearingTip(c: Communication): string | null {
  return c.hearing === "hard_of_hearing" || c.hearing === "hearing_aid"
    ? "If I'm hard to hear, turn the volume up on this computer, or come a little closer to the speakers."
    : null;
}

/** For the physio's view. */
export function communicationSummary(c: Communication): string | null {
  const parts = (Object.keys(COMMUNICATION_OPTIONS) as (keyof Communication)[])
    .filter((k) => c[k]).map((k) => (COMMUNICATION_OPTIONS[k] as Record<string, string>)[c[k] as string]);
  return parts.length ? parts.join("; ") : null;
}
