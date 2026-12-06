// ============================================================
// lib/brief/precautions.ts
// ============================================================
// The Session Brief, S2 (v0.48.0, docs/LEENA.md; the owner's decision 2): precautions with a ceiling, set by the
// physio per patient and movement ("right shoulder forward, no higher than 120° until 15 January, after the repair").
// Stored as `patients.precautions` (jsonb list), cleaned here. A precaution limits the COACHING, it doesn't stop the
// exercise:
//   - the exercise's counting target and the stretch target are capped at the ceiling (app/session/page.tsx);
//   - Leena never encourages past it (the AI's session record, the brain's guardrails);
//   - going past it in a rep: she says that's high enough, the rep still counts, and the session record flags it for
//     the physio (`overCeiling`, read every frame in SessionRunner).
// Covers the movements measured as an angle that rises: shoulder forward, shoulder out to the side, side bend.
// Pure: precautions.test.ts.
// ============================================================

import type { MovementFeatures } from "@/lib/types/movement";

export type PrecautionMovement = "shoulder_flexion" | "shoulder_abduction" | "side_bend";
export type PrecautionSide = "left" | "right" | "both";

export type Precaution = {
  movement: PrecautionMovement;
  side: PrecautionSide;
  /** The ceiling, in the app's measured degrees (0 = arm down / upright). */
  maxDeg: number;
  /** The last day it applies (YYYY-MM-DD), else until the physio removes it. */
  until?: string;
  /** Why, in the physio's words (for the physio and the AI; never read out). */
  note?: string;
};

export const PRECAUTION_MOVEMENTS: Record<PrecautionMovement, string> = {
  shoulder_flexion: "Shoulder, arm forward",
  shoulder_abduction: "Shoulder, arm out to the side",
  side_bend: "Side bend",
};
export const PRECAUTION_SIDES: Record<PrecautionSide, string> = { right: "Right", left: "Left", both: "Both sides" };

export const MAX_PRECAUTIONS = 8;
export const MAX_PRECAUTION_NOTE = 160;
/** A ceiling must leave room to move: at least this many degrees. */
export const MIN_CEILING = 20;
/** The ceiling as the patient hears it: "that's high enough" once they are this far past it. */
export const OVER_BY_DEG = 3;
/** Encouraging more makes no sense once the target is this close to the ceiling. */
export const NEAR_CEILING_DEG = 5;

const maxFor = (m: PrecautionMovement) => (m === "side_bend" ? 60 : 180);

export function cleanPrecautions(raw: unknown): Precaution[] {
  if (!Array.isArray(raw)) return [];
  const out: Precaution[] = [];
  for (const x of raw.slice(0, MAX_PRECAUTIONS * 2)) {
    if (!x || typeof x !== "object") continue;
    const r = x as Record<string, unknown>;
    if (typeof r.movement !== "string" || !(r.movement in PRECAUTION_MOVEMENTS)) continue;
    if (typeof r.side !== "string" || !(r.side in PRECAUTION_SIDES)) continue;
    const movement = r.movement as PrecautionMovement;
    const deg = typeof r.maxDeg === "number" ? r.maxDeg : typeof r.maxDeg === "string" ? parseFloat(r.maxDeg) : NaN;
    if (!isFinite(deg)) continue;
    const p: Precaution = { movement, side: r.side as PrecautionSide, maxDeg: Math.round(Math.min(maxFor(movement), Math.max(MIN_CEILING, deg))) };
    if (typeof r.until === "string" && /^\d{4}-\d{2}-\d{2}$/.test(r.until)) p.until = r.until;
    if (typeof r.note === "string" && r.note.trim()) p.note = r.note.replace(/\s+/g, " ").trim().slice(0, MAX_PRECAUTION_NOTE);
    out.push(p);
    if (out.length >= MAX_PRECAUTIONS) break;
  }
  return out;
}

/** The movement and side an exercise works, when a precaution can apply to it. */
export function movementOfSlug(slug: string): { movement: PrecautionMovement; side: PrecautionSide } | null {
  const side: PrecautionSide | null = /_(right)$/.test(slug) ? "right" : /_(left)$/.test(slug) ? "left" : /_(bilateral|both|alternating)$/.test(slug) ? "both" : null;
  if (!side) return null;
  if (slug.startsWith("shoulder_flexion")) return { movement: "shoulder_flexion", side };
  if (slug.startsWith("shoulder_abduction")) return { movement: "shoulder_abduction", side };
  if (slug.startsWith("standing_side_bend")) return { movement: "side_bend", side };
  return null;
}

/** Still in force on `today` (YYYY-MM-DD)? */
export const isActive = (p: Precaution, today: string) => !p.until || p.until >= today;

/** The lowest ceiling of the precautions in force for an exercise; null when none applies. A both-sides precaution
 *  applies to either arm; a one-side precaution applies to that side's exercise and to both-arms exercises. */
export function ceilingFor(precautions: Precaution[], slug: string, today: string): { maxDeg: number; note: string | null } | null {
  const m = movementOfSlug(slug);
  if (!m) return null;
  let best: { maxDeg: number; note: string | null } | null = null;
  for (const p of precautions) {
    if (p.movement !== m.movement || !isActive(p, today)) continue;
    if (!(p.side === "both" || m.side === "both" || p.side === m.side)) continue;
    if (!best || p.maxDeg < best.maxDeg) best = { maxDeg: p.maxDeg, note: p.note ?? null };
  }
  return best;
}

/** The highest reading of the side(s) the ceiling guards (both-arms: the higher arm). Null when nothing is seen. */
export function ceilingReading(f: Partial<MovementFeatures> | null | undefined, slug: string): number | null {
  const m = movementOfSlug(slug);
  if (!m || !f) return null;
  const keys: (keyof MovementFeatures)[] =
    m.movement === "shoulder_flexion" ? ["rightArmElevationDeg", "leftArmElevationDeg"]
      : m.movement === "shoulder_abduction" ? ["rightShoulderAbductionDeg", "leftShoulderAbductionDeg"]
      : ["sideBendRightDeg", "sideBendLeftDeg"];
  const pick = m.side === "right" ? [keys[0]] : m.side === "left" ? [keys[1]] : keys;
  const vals = pick.map((k) => f[k]).filter((v): v is number => typeof v === "number" && isFinite(v));
  return vals.length ? Math.max(...vals) : null;
}

/** Past the ceiling now (by more than OVER_BY_DEG, so the line isn't said for a reading on the line). */
export function overCeiling(f: Partial<MovementFeatures> | null | undefined, slug: string, ceiling: number | null | undefined): boolean {
  if (typeof ceiling !== "number") return false;
  const v = ceilingReading(f, slug);
  return v !== null && v > ceiling + OVER_BY_DEG;
}

/** The counting target under the ceiling: kept when it is under it, else the ceiling (when that still leaves room
 *  above the start line). */
export function cappedTarget(target: number | null, start: number | null, ceiling: number | null): number | null {
  if (target === null || ceiling === null || target <= ceiling) return target;
  if (start !== null && ceiling <= start + 10) return target;
  return ceiling;
}

/** Said in a rep that goes past the ceiling. */
export const HIGH_ENOUGH_LINE = "That's high enough. No higher than that, please.";
export const HIGH_ENOUGH_LINES = [HIGH_ENOUGH_LINE, "That's high enough for now. Stay just there."];

/** For the physio: the precaution in one line. */
export function precautionLine(p: Precaution): string {
  const side = p.side === "both" ? "both sides" : p.side;
  return `${PRECAUTION_MOVEMENTS[p.movement]} (${side}): no higher than ${p.maxDeg}°${p.until ? ` until ${p.until}` : ""}${p.note ? `, ${p.note}` : ""}`;
}
