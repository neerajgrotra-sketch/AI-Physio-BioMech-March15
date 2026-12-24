// ============================================================
// lib/positioning/positioningSpec.ts
// ============================================================
// v0.100.0 (the owner: "for each exercise … a user positioning … how much body needs to be visible, how much head and
// space on top of the frame, the arms cannot be cut off … attached in the coaching section … carried over to the coach
// and used to calibrate the position prior to each exercise or for the whole session"): what the camera must see for an
// exercise, per movement (coachingSpec.ts specKeyOf, so every side shares it), per clinic (positioning_specs).
//
// Two parts:
//   - the FLOOR: the joints the measurement itself reads (measurable.ts for arm raises and side bends; assessPosition's
//     rules for knees and sit to stand). Set in code, shown, never editable: a spec can only ask for MORE.
//   - the editable part: more body points that must be in the picture, the room above the target, how sure the camera
//     must be of a joint, how far from the edge, how big the arm, and whether framing complaints are only advice.
// The defaults are exactly the rules before v0.100.0 (the opening scorecard is unchanged with them).
//
// A station (several exercises in one position, lib/plan/sessionPlan.ts) is placed once for the strictest of its
// exercises: `mergePositioning` takes the union of the points and the highest of each number.
// ============================================================

import type { PoseFrame } from "@/lib/types/pose";

/** Body points a physio can ask to be in the picture, on top of the floor. */
export const POINT_GROUPS = ["head", "hips", "knees", "ankles", "other_arm"] as const;
export type PointGroup = typeof POINT_GROUPS[number];

export const POINT_WORDS: Record<PointGroup, string> = {
  head: "your head",
  hips: "your hips",
  knees: "your knees",
  ankles: "your feet",
  other_arm: "your other arm",
};
export const POINT_LABEL: Record<PointGroup, string> = {
  head: "Head (the face)",
  hips: "Both hips",
  knees: "Both knees",
  ankles: "Both feet (ankles)",
  other_arm: "The other arm too (for one-arm raises: the isolation check reads it)",
};

export type PositioningSpec = {
  /** Points that must be in the picture as well as the floor. */
  mustSee: PointGroup[];
  /** Room above the target (or the stretch) for the hand, degrees. */
  reachMarginDeg: number;
  /** A joint counts as seen at this score. */
  minScore: number;
  /** A joint this close to the picture's edge (share of width / height) counts as out of it. */
  edge: number;
  /** The upper arm must be at least this long (picture heights). */
  minUpperArm: number;
  /** Framing complaints (too close, off centre, tilt) are advice once the exercise can be measured. Off: they hold. */
  framingAdvice: boolean;
  /** For the physio only. */
  note?: string;
};

export const POSITIONING_DEFAULTS: PositioningSpec = {
  mustSee: [], reachMarginDeg: 15, minScore: 0.5, edge: 0.02, minUpperArm: 0.065, framingAdvice: true,
};

/** The ranges each number is kept within (a saved value can never break a session). */
export const RANGES = {
  reachMarginDeg: { min: 0, max: 40, step: 5 },
  minScore: { min: 0.5, max: 0.8, step: 0.05 },
  edge: { min: 0.02, max: 0.1, step: 0.01 },
  minUpperArm: { min: 0.04, max: 0.12, step: 0.005 },
} as const;

export type Field = "mustSee" | "reachMarginDeg" | "minScore" | "edge" | "minUpperArm" | "framingAdvice";

/** Which parts of the spec act for a movement (the others are kept but not used). */
export function fieldsFor(key: string | null): Field[] {
  if (key === "shoulder_flexion" || key === "shoulder_abduction")
    return ["mustSee", "reachMarginDeg", "minScore", "edge", "minUpperArm", "framingAdvice"];
  if (key === "side_bend") return ["mustSee", "minScore", "edge", "framingAdvice"];
  if (key === "knee_extension" || key === "sit_to_stand") return ["mustSee"];
  return [];
}

/** The floor, in words: what the measurement itself needs (not editable). */
export function floorOf(key: string | null): string[] {
  switch (key) {
    case "shoulder_flexion":
    case "shoulder_abduction":
      return ["Both shoulders", "The working arm's elbow and wrist", "Room for the hand at the target (or the stretch) plus the margin"];
    case "side_bend":
      return ["Both shoulders", "Both hips", "Room above the shoulders for the lean"];
    case "knee_extension":
      return ["Side on", "The hips and the lap below them", "Room in front for the leg to straighten"];
    case "sit_to_stand":
      return ["Side on", "The whole body, head to feet", "Room above the head to stand up"];
    default:
      return [];
  }
}

export function defaultPositioning(): PositioningSpec {
  return { ...POSITIONING_DEFAULTS, mustSee: [] };
}

const num = (v: unknown, r: { min: number; max: number }, d: number) =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(r.max, Math.max(r.min, v)) : d;

/** A saved (or typed) spec, tidied: unknown points dropped, numbers clamped, missing parts from the defaults. */
export function cleanPositioning(v: unknown): PositioningSpec {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const d = POSITIONING_DEFAULTS;
  const must = Array.isArray(o.mustSee) ? o.mustSee.filter((x): x is PointGroup => (POINT_GROUPS as readonly string[]).includes(x as string)) : [];
  const note = typeof o.note === "string" ? o.note.replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, 500) : "";
  return {
    mustSee: POINT_GROUPS.filter((g) => must.includes(g)),
    reachMarginDeg: Math.round(num(o.reachMarginDeg, RANGES.reachMarginDeg, d.reachMarginDeg)),
    minScore: num(o.minScore, RANGES.minScore, d.minScore),
    edge: num(o.edge, RANGES.edge, d.edge),
    minUpperArm: num(o.minUpperArm, RANGES.minUpperArm, d.minUpperArm),
    framingAdvice: typeof o.framingAdvice === "boolean" ? o.framingAdvice : d.framingAdvice,
    ...(note ? { note } : {}),
  };
}

/** Only what differs from the defaults, for saving and the log. */
export function changedPositioning(s: PositioningSpec): Partial<PositioningSpec> {
  const out: Partial<PositioningSpec> = {};
  const d = POSITIONING_DEFAULTS;
  if (s.mustSee.length) out.mustSee = s.mustSee;
  for (const k of ["reachMarginDeg", "minScore", "edge", "minUpperArm", "framingAdvice"] as const)
    if (s[k] !== d[k]) (out as Record<string, unknown>)[k] = s[k];
  if (s.note) out.note = s.note;
  return out;
}

export function isDefault(s: PositioningSpec | null | undefined): boolean {
  if (!s) return true;
  const c = changedPositioning(s);
  delete c.note;
  return Object.keys(c).length === 0;
}

/** One station, several exercises: the strictest of each (the union of the points, the highest numbers, advice only if
 *  every exercise allows it). Nothing set: null (the defaults). */
export function mergePositioning(specs: Array<PositioningSpec | null | undefined>): PositioningSpec | null {
  const set = specs.filter((s): s is PositioningSpec => !!s);
  if (!set.length) return null;
  return {
    mustSee: POINT_GROUPS.filter((g) => set.some((s) => s.mustSee.includes(g))),
    reachMarginDeg: Math.max(...set.map((s) => s.reachMarginDeg)),
    minScore: Math.max(...set.map((s) => s.minScore)),
    edge: Math.max(...set.map((s) => s.edge)),
    minUpperArm: Math.max(...set.map((s) => s.minUpperArm)),
    framingAdvice: set.every((s) => s.framingAdvice),
  };
}

/** The spec in a short line, for the log and the admin ("reach margin 20°, must see your head"). */
export function positioningWords(s: PositioningSpec, key: string | null = null): string {
  const f = key ? new Set(fieldsFor(key)) : null;
  const on = (k: Field) => !f || f.has(k);
  const d = POSITIONING_DEFAULTS;
  const parts: string[] = [];
  if (on("mustSee") && s.mustSee.length) parts.push(`must see ${s.mustSee.map((g) => POINT_WORDS[g].replace("your ", "the ")).join(", ")}`);
  if (on("reachMarginDeg") && s.reachMarginDeg !== d.reachMarginDeg) parts.push(`room ${s.reachMarginDeg}° above the target`);
  if (on("minScore") && s.minScore !== d.minScore) parts.push(`joints seen at ${s.minScore.toFixed(2)}`);
  if (on("edge") && s.edge !== d.edge) parts.push(`${Math.round(s.edge * 100)}% from the edge`);
  if (on("minUpperArm") && s.minUpperArm !== d.minUpperArm) parts.push(`upper arm at least ${Math.round(s.minUpperArm * 1000) / 10}% of the picture`);
  if (on("framingAdvice") && s.framingAdvice !== d.framingAdvice) parts.push("framing must be right too (not only advice)");
  return parts.length ? parts.join(", ") : "the usual rules";
}

// ── One frame: the extra points ─────────────────────────────

const POINTS: Record<Exclude<PointGroup, "other_arm">, string[]> = {
  head: ["nose"],
  hips: ["left_hip", "right_hip"],
  knees: ["left_knee", "right_knee"],
  ankles: ["left_ankle", "right_ankle"],
};

/** The landmarks a group needs. The other arm is the one not exercising (none for both-arm or non-arm exercises). */
export function landmarksOf(g: PointGroup, side?: string): string[] {
  if (g === "other_arm") return side === "right" ? ["left_elbow", "left_wrist"] : side === "left" ? ["right_elbow", "right_wrist"] : [];
  return POINTS[g];
}

/** Which of the spec's extra points are not in the picture (empty: all seen). */
/** v0.152.0 (the run on 2026-12-24: Sit to Stand side on, "I can't see your knees and your feet" for two minutes with
 *  the patient in full view): side on, the far leg is hidden behind the near one, so a pair (hips, knees, feet) is seen
 *  when either of its points is. */
export function missingPoints(frame: PoseFrame | null, spec: PositioningSpec | null | undefined, side?: string, sideOn = false): PointGroup[] {
  if (!spec?.mustSee.length || !frame?.personDetected) return [];
  const lm = frame.landmarks as Record<string, { x: number; y: number; score?: number } | undefined>;
  const e = spec.edge;
  const inside = (k: string) => {
    const p = lm[k];
    return !!p && (p.score ?? 0) >= spec.minScore && p.x >= e && p.x <= 1 - e && p.y >= e && p.y <= 1 - e;
  };
  return spec.mustSee.filter((g) => {
    const pts = landmarksOf(g, side);
    return !(sideOn && pts.length === 2 ? pts.some(inside) : pts.every(inside));
  });
}

/** Leena's words when an extra point is missing ("I need to see your head and your feet in the picture…"). */
export function needLine(missing: PointGroup[]): { say: string; retry: string } {
  const w = missing.map((g) => POINT_WORDS[g]);
  const list = w.length <= 1 ? w.join("") : `${w.slice(0, -1).join(", ")} and ${w[w.length - 1]}`;
  return {
    // v0.150.0: short, the part first ("I can't see your feet. …").
    say: `I can't see ${list}. Move back a little, or tilt the camera, until I can.`,
    retry: `I still can't see ${list}.`,
  };
}
