// ============================================================
// lib/pose/moves.ts
// ============================================================
// Moves for Leena's skeleton (docs/LEENA_SKELETON.md, PR B). A move is a few key poses with times, blended smoothly
// and looped. Moves are data (JSON), made in the move lab (components/admin/MoveLab.tsx), never written by hand in
// code: the owner, 28 Dec 2026, "ideally we should build the move lab and refrain from hard coding".
// Pure: no DOM, no state.
// ============================================================

import { LIMITS, SEATED, STANDING, clampPose, plantLegs, pointsOf, type Pose } from "./skeleton";

export type MoveKey = { at: number; pose: Pose };
export type Move = {
  /** The format's version, for later changes. */
  v: 1;
  name: string;
  posture: "standing" | "seated";
  /** Key poses in time order (ms from the start); the last key's time is the loop's length. */
  keys: MoveKey[];
  /** The feet stay where the first key has them while the hips move (sit to stand): the legs are worked out. */
  plant?: boolean;
};

/** Every angle the lab has a slider for: where it lives in a pose, its label and range. */
export type AngleDef = { path: string; group: string; label: string; min: number; max: number; /** "torso": torso lengths, not degrees. */ unit?: "torso" };

const side = (k: "r" | "l", name: string): AngleDef[] => [
  { path: `${k}.shoulderFlex`, group: `${name} arm`, label: "Shoulder forward (−back)", min: LIMITS.shoulderFlex[0], max: LIMITS.shoulderFlex[1] },
  { path: `${k}.shoulderAbd`, group: `${name} arm`, label: "Shoulder out (−across)", min: LIMITS.shoulderAbd[0], max: LIMITS.shoulderAbd[1] },
  { path: `${k}.shoulderER`, group: `${name} arm`, label: "Rotation out (−in)", min: LIMITS.shoulderER[0], max: LIMITS.shoulderER[1] },
  { path: `${k}.elbowFlex`, group: `${name} arm`, label: "Elbow bend", min: LIMITS.elbowFlex[0], max: LIMITS.elbowFlex[1] },
  { path: `${k}.hipFlex`, group: `${name} leg`, label: "Hip forward (−back)", min: LIMITS.hipFlex[0], max: LIMITS.hipFlex[1] },
  { path: `${k}.hipAbd`, group: `${name} leg`, label: "Hip out (−across)", min: LIMITS.hipAbd[0], max: LIMITS.hipAbd[1] },
  { path: `${k}.hipER`, group: `${name} leg`, label: "Hip rotation out (−in)", min: LIMITS.hipER[0], max: LIMITS.hipER[1] },
  { path: `${k}.kneeFlex`, group: `${name} leg`, label: "Knee bend", min: LIMITS.kneeFlex[0], max: LIMITS.kneeFlex[1] },
];

export const ANGLES: AngleDef[] = [
  ...side("r", "Right"), ...side("l", "Left"),
  { path: "trunk.lean", group: "Trunk and head", label: "Trunk lean forward", min: LIMITS.lean[0], max: LIMITS.lean[1] },
  { path: "trunk.side", group: "Trunk and head", label: "Side bend (right +)", min: LIMITS.side[0], max: LIMITS.side[1] },
  { path: "trunk.turn", group: "Trunk and head", label: "Trunk turn (right +)", min: LIMITS.turn[0], max: LIMITS.turn[1] },
  { path: "trunk.curl", group: "Trunk and head", label: "Spine curl forward (−arch back)", min: LIMITS.curl[0], max: LIMITS.curl[1] },
  { path: "neck.nod", group: "Trunk and head", label: "Head nod down", min: LIMITS.nod[0], max: LIMITS.nod[1] },
  { path: "neck.turn", group: "Trunk and head", label: "Head turn (right +)", min: LIMITS.neckTurn[0], max: LIMITS.neckTurn[1] },
  // v0.161.0 (remaking sit to stand in the lab): where the hips are, moving the whole body.
  { path: "pelvis.y", group: "Hips (whole body)", label: "Hips up (−) / down (+)", min: LIMITS.pelvisY[0], max: LIMITS.pelvisY[1], unit: "torso" },
  { path: "pelvis.z", group: "Hips (whole body)", label: "Hips forward (+) / back (−)", min: LIMITS.pelvisZ[0], max: LIMITS.pelvisZ[1], unit: "torso" },
  { path: "pelvis.x", group: "Hips (whole body)", label: "Hips to the right (+)", min: LIMITS.pelvisX[0], max: LIMITS.pelvisX[1], unit: "torso" },
];

/** An angle's value in a pose (0 when missing). */
export function getAngle(p: Pose, path: string): number {
  const [a, b] = path.split(".");
  const part = (p as Record<string, Record<string, number> | undefined>)[a];
  return part?.[b] ?? 0;
}

/** A copy of the pose with one angle set, held inside its limits. */
export function setAngle(p: Pose, path: string, v: number): Pose {
  const def = ANGLES.find((d) => d.path === path);
  const val = def ? Math.max(def.min, Math.min(def.max, v)) : v;
  const [a, b] = path.split(".");
  const rec = p as Record<string, Record<string, number> | undefined>;
  return { ...p, [a]: { ...(rec[a] ?? {}), [b]: val } } as Pose;
}

/** The pose every move starts from. */
export const startPose = (posture: Move["posture"]): Pose => structuredClone(posture === "seated" ? SEATED : STANDING);

export function newMove(name = "New move", posture: Move["posture"] = "standing"): Move {
  return { v: 1, name, posture, keys: [{ at: 0, pose: startPose(posture) }] };
}

/** Smooth in and out between two keys. */
const ease = (t: number) => t * t * (3 - 2 * t);

/** Every angle of a pose, filled in, as one flat list (so poses can be blended). */
const flat = (p: Pose) => ANGLES.map((d) => getAngle(p, d.path));

/** The pose `t` of the way from a to b (0..1), eased. */
export function blend(a: Pose, b: Pose, t: number): Pose {
  const k = ease(Math.max(0, Math.min(1, t)));
  const fa = flat(a), fb = flat(b);
  let out: Pose = {};
  ANGLES.forEach((d, i) => { out = setAngle(out, d.path, fa[i] + (fb[i] - fa[i]) * k); });
  return out;
}

/** The move's length (ms): the last key's time. */
export const lengthOf = (m: Move) => (m.keys.length ? m.keys[m.keys.length - 1].at : 0);

/** The pose to draw: with `plant`, the legs worked out so the feet stay where the first key has them. */
export function shown(m: Move, p: Pose): Pose {
  if (!m.plant || !m.keys.length) return p;
  const a = pointsOf(m.keys[0].pose).ankle;
  return plantLegs(p, a);
}

/** The pose at `ms` from the start, looping: back to the first key after the last (planted feet applied). */
export function poseAt(m: Move, ms: number, loop = true): Pose {
  return shown(m, rawPoseAt(m, ms, loop));
}

function rawPoseAt(m: Move, ms: number, loop: boolean): Pose {
  const keys = m.keys;
  if (!keys.length) return startPose(m.posture);
  const len = lengthOf(m);
  if (keys.length === 1 || len <= 0) return keys[0].pose;
  // A loop ends on its last key and starts again on its first: a move that should return makes its last key the rest.
  const t = loop ? ((ms % len) + len) % len : Math.max(0, Math.min(len, ms));
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i], b = keys[i + 1];
    if (t <= b.at) return b.at === a.at ? b.pose : blend(a.pose, b.pose, (t - a.at) / (b.at - a.at));
  }
  return keys[keys.length - 1].pose;
}

/** Keys kept in time order, the first at 0. */
function tidy(keys: MoveKey[]): MoveKey[] {
  const s = [...keys].sort((a, b) => a.at - b.at);
  if (s.length) s[0] = { ...s[0], at: 0 };
  return s;
}

/** A new key `gap` ms after key i (or at the end), a copy of key i's pose. Returns the move and the new key's index. */
export function addKey(m: Move, i: number, gap = 1000): { move: Move; index: number } {
  const src = m.keys[i] ?? m.keys[m.keys.length - 1];
  const next = m.keys[i + 1];
  const at = next ? Math.round((src.at + next.at) / 2) : src.at + gap;
  const keys = tidy([...m.keys, { at, pose: structuredClone(src.pose) }]);
  return { move: { ...m, keys }, index: keys.findIndex((k) => k.at === at) };
}

export function removeKey(m: Move, i: number): Move {
  if (m.keys.length <= 1) return m;
  return { ...m, keys: tidy(m.keys.filter((_, j) => j !== i)) };
}

/** Key i at a new time (the first key stays at 0). */
export function setKeyTime(m: Move, i: number, at: number): Move {
  if (i === 0) return m;
  return { ...m, keys: tidy(m.keys.map((k, j) => (j === i ? { ...k, at: Math.max(1, Math.round(at)) } : k))) };
}

export function setKeyPose(m: Move, i: number, pose: Pose): Move {
  return { ...m, keys: m.keys.map((k, j) => (j === i ? { ...k, pose } : k)) };
}

/** Saved as JSON, with only the angles that aren't 0 (short and readable). */
export function toJSON(m: Move): string {
  const slim = (p: Pose): Pose => {
    let out: Pose = {};
    for (const d of ANGLES) {
      const r = d.unit === "torso" ? 100 : 10, v = Math.round(getAngle(p, d.path) * r) / r;
      if (v !== 0) out = setAngle(out, d.path, v);
    }
    return out;
  };
  return JSON.stringify({ v: 1, name: m.name, posture: m.posture, ...(m.plant ? { plant: true } : {}), keys: m.keys.map((k) => ({ at: k.at, pose: slim(k.pose) })) }, null, 1);
}

/** Reads a saved move, or says why it can't. Every angle is held inside its limits; unknown fields are dropped. */
export function fromJSON(text: string): { move: Move } | { error: string } {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return { error: "That isn't valid JSON." }; }
  const o = raw as Partial<Move>;
  if (!o || typeof o !== "object") return { error: "That isn't a move." };
  if (o.v !== 1) return { error: "Unknown move format (expected v: 1)." };
  if (!Array.isArray(o.keys) || !o.keys.length) return { error: "A move needs at least one key pose." };
  const keys: MoveKey[] = [];
  for (const k of o.keys) {
    if (!k || typeof k.at !== "number" || !Number.isFinite(k.at) || k.at < 0 || typeof k.pose !== "object") return { error: "Each key needs a time (at, ms) and a pose." };
    const c = clampPose(k.pose ?? {});
    let pose: Pose = {};
    for (const d of ANGLES) { const v = Number(getAngle(c, d.path)) || 0; if (v !== 0 || d.unit !== "torso") pose = setAngle(pose, d.path, v); }
    keys.push({ at: Math.round(k.at), pose });
  }
  return { move: { v: 1, name: typeof o.name === "string" && o.name.trim() ? o.name.trim().slice(0, 80) : "Untitled move", posture: o.posture === "seated" ? "seated" : "standing", ...(o.plant === true ? { plant: true } : {}), keys: tidy(keys) } };
}
