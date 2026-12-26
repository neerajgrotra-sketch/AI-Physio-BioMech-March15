// ============================================================
// lib/patient/mobility.ts
// ============================================================
// The patient's mobility profile (v0.21.0, the physio's recommendation): can
// they sit unsupported, stand, keep their balance, and how does the physio want
// them to exercise. Set on the patient record (admin), stored as
// `patients.mobility` (jsonb). It decides:
//   - seated or standing for arm exercises (`armPosture`), which the
//     positioning coach then asks for (standing: the whole body, feet included);
//   - which exercises suit the patient (`exerciseCheck`): standing exercises
//     are not for someone who can't stand, and come with a warning for those
//     who need support or are at risk of falling;
//   - a safety line said before standing exercises (`supportLine`);
//   - a plain summary for the AI coach (`mobilitySummary`), so it never pushes
//     a seated-only patient to stand.
// Pure. Tested by mobility.test.ts.
// ============================================================

import { ruleFor } from "@/lib/exercises/rulebook";

export type Sitting = "unsupported" | "back_support" | "wheelchair";
export type Standing = "independent" | "with_support" | "cannot";
export type Balance = "good" | "needs_support" | "fall_risk";
export type ExercisePosture = "seated" | "standing_when_able" | "standing";
export type AffectedSide = "left" | "right" | "both";
export type DominantHand = "right" | "left";
export type Sex = "female" | "male";
/** v0.48.0 (the Session Brief, S2): what the patient has with them. */
export type Aid = "walker" | "cane" | "chair_arms" | "caregiver";

export type Mobility = {
  sitting?: Sitting;
  standing?: Standing;
  balance?: Balance;
  exercisePosture?: ExercisePosture;
  affectedSide?: AffectedSide;
  /** v0.24.2 (the owner): on-screen hand buttons sit on this side, within easy reach. */
  dominantHand?: DominantHand;
  /** v0.42.0: only to pick the age and sex norms the physio's result screen compares with (lib/clinical/referenceValues.ts);
   *  never sent to the AI coach. */
  sex?: Sex;
  limits?: string;
  aids?: Aid[];
};

export const MOBILITY_OPTIONS = {
  sitting: { unsupported: "Sits without support", back_support: "Needs back support to sit", wheelchair: "Wheelchair user" },
  standing: { independent: "Stands without help", with_support: "Stands holding support (chair, frame, cane)", cannot: "Can't stand" },
  balance: { good: "Good balance", needs_support: "Needs something to hold", fall_risk: "Fall risk" },
  exercisePosture: { seated: "Seated only", standing_when_able: "Standing when able", standing: "Standing" },
  affectedSide: { left: "Left side", right: "Right side", both: "Both sides" },
  dominantHand: { right: "Right-handed", left: "Left-handed" },
  sex: { female: "Female", male: "Male" },
} as const;

export const AID_OPTIONS: Record<Aid, string> = {
  walker: "Uses a walker",
  cane: "Uses a cane",
  chair_arms: "Has a chair with arms",
  caregiver: "A caregiver is with them",
};

const pick = <T extends string>(v: unknown, allowed: Record<T, string>): T | undefined =>
  typeof v === "string" && v in allowed ? (v as T) : undefined;

/** A stored profile, checked: unknown values are dropped. */
export function cleanMobility(raw: unknown): Mobility {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const m: Mobility = {
    sitting: pick(r.sitting, MOBILITY_OPTIONS.sitting),
    standing: pick(r.standing, MOBILITY_OPTIONS.standing),
    balance: pick(r.balance, MOBILITY_OPTIONS.balance),
    exercisePosture: pick(r.exercisePosture, MOBILITY_OPTIONS.exercisePosture),
    affectedSide: pick(r.affectedSide, MOBILITY_OPTIONS.affectedSide),
    dominantHand: pick(r.dominantHand, MOBILITY_OPTIONS.dominantHand),
    sex: pick(r.sex, MOBILITY_OPTIONS.sex),
    limits: typeof r.limits === "string" && r.limits.trim() ? r.limits.trim().slice(0, 300) : undefined,
    aids: Array.isArray(r.aids) ? (Object.keys(AID_OPTIONS) as Aid[]).filter((a) => (r.aids as unknown[]).includes(a)) : undefined,
  };
  if (m.aids && !m.aids.length) m.aids = undefined;
  return Object.fromEntries(Object.entries(m).filter(([, v]) => v !== undefined)) as Mobility;
}

export const isEmpty = (m: Mobility) => Object.keys(m).length === 0;

/** Can the patient stand for an exercise at all? */
export const canStand = (m: Mobility) => m.standing !== "cannot" && m.sitting !== "wheelchair";

/**
 * Seated or standing for arm exercises: "seated", "standing", or "either" (the
 * patient chooses; "standing when able" invites standing but accepts seated).
 * Without a profile, the exercise template's posture stands.
 */
/** v0.58.0: exercises whose posture follows the profile and the stand question: arm raises and side bends. */
// Streamlining step 2e: the movements whose camera posture is the prescribed one (lib/exercises/movements, `camera`).
export const choosesPosture = (slug: string | null | undefined) => ruleFor(slug)?.camera.posture === "prescribed";

export function armPosture(m: Mobility, templatePosture: string | null | undefined): "seated" | "standing" | "either" {
  if (!canStand(m) || m.exercisePosture === "seated") return "seated";
  if (m.exercisePosture === "standing") return "standing";
  if (m.exercisePosture === "standing_when_able") return "either";
  return templatePosture === "seated" || templatePosture === "standing" ? templatePosture : "either";
}

/**
 * Whether the session asks the patient to stand for the arm exercises (v0.22.0, the owner's
 * decision): once a session, "firm" when the physio set standing, "soft" for standing when able;
 * never when they can't stand. The patient may always choose to sit.
 */
export function standAsk(m: Mobility): "firm" | "soft" | null {
  if (!canStand(m)) return null;
  if (m.exercisePosture === "standing") return "firm";
  if (m.exercisePosture === "standing_when_able") return "soft";
  return null;
}

/** Exercises done standing up (now: sit to stand; later step-ups, calf raises, single-leg stance). */
export const STANDING_EXERCISES = new Set(["sit_to_stand"]);

/** Whether an exercise suits the patient, with a warning for the physio when it needs care. */
export function exerciseCheck(slug: string, m: Mobility): { allowed: boolean; warning: string | null } {
  if (!STANDING_EXERCISES.has(slug)) return { allowed: true, warning: null };
  if (!canStand(m)) return { allowed: false, warning: "Not suitable: the patient can't stand." };
  if (m.balance === "fall_risk") return { allowed: true, warning: "Fall risk: only with someone nearby or a sturdy support." };
  if (m.standing === "with_support" || m.balance === "needs_support") return { allowed: true, warning: "Needs support: a sturdy chair or frame to hold." };
  return { allowed: true, warning: null };
}

/** Said before an exercise done standing, when the patient needs something to hold. */
export function supportLine(m: Mobility): string | null {
  if (m.standing === "with_support" || m.balance === "needs_support" || m.balance === "fall_risk") {
    const helper = m.aids?.includes("caregiver") ? " If someone is with you, ask them to stand close by." : "";
    const walker = m.aids?.includes("walker") ? "your walker" : "a sturdy chair or support";
    return `Before you stand, have ${walker} beside you, and hold it with your free hand.${helper}`;
  }
  return null;
}

/** The profile in plain words, for the AI coach and the physio's view. */
export function mobilitySummary(m: Mobility): string | null {
  if (isEmpty(m)) return null;
  const parts = [
    m.sitting && MOBILITY_OPTIONS.sitting[m.sitting],
    m.standing && MOBILITY_OPTIONS.standing[m.standing],
    m.balance && MOBILITY_OPTIONS.balance[m.balance],
    m.exercisePosture && `exercises: ${MOBILITY_OPTIONS.exercisePosture[m.exercisePosture].toLowerCase()}`,
    m.affectedSide && `affected: ${MOBILITY_OPTIONS.affectedSide[m.affectedSide].toLowerCase()}`,
    m.dominantHand && MOBILITY_OPTIONS.dominantHand[m.dominantHand].toLowerCase(),
    m.limits && `limits: ${m.limits}`,
    m.aids?.length && `aids: ${m.aids.map((a) => AID_OPTIONS[a].toLowerCase()).join(", ")}`,
  ].filter(Boolean);
  const rule = !canStand(m) || m.exercisePosture === "seated" ? " Keep every exercise seated; never ask them to stand." : "";
  if (!parts.length) return null;
  return `Mobility: ${parts.join("; ")}.${rule}`;
}

/**
 * Which side of the (mirrored) screen hand buttons go (v0.24.2): the patient's dominant hand, or the
 * other hand when that side is affected; right-handed when unknown. On a mirrored preview the patient's
 * right is the screen's right.
 */
export function buttonSide(m: Mobility): "right" | "left" {
  const hand = m.dominantHand ?? "right";
  if (m.affectedSide === hand) return hand === "right" ? "left" : "right";
  return hand;
}
