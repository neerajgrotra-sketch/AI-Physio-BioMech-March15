// ============================================================
// lib/pose/gesturePose.ts
// ============================================================
// Leena's own gestures from the move library (docs/LEENA_SKELETON.md, PR D): the wave (and the "no, no" wag), the
// point toward the camera picture, the cheer (claps, then arms up) and her talking hands, each a move made in the move
// lab (lib/pose/library/gesture-*.json). Their timing stays in lib/coach/leena.ts (waveAt, pointAt, noAt, cheerAt,
// gestureAt); this file only says which keys each timing value blends between, and keeps the old drawing's order of
// who wins when several are on. The head shake and the cheer's hop stay in the drawing (the face and the frame). Pure.
// ============================================================

import { SEATED, STANDING, mirrorPose, type Pose, type SideAngles } from "./skeleton";
import { ANGLES, fromJSON, getAngle, setAngle, type Move } from "./moves";
import wave from "./library/gesture-wave.json";
import point from "./library/gesture-point.json";
import cheer from "./library/gesture-cheer.json";
import talk from "./library/gesture-talk.json";

const load = (j: unknown): Move => {
  const r = fromJSON(JSON.stringify(j));
  if (!("move" in r)) throw new Error(`gesturePose: a library move doesn't load: ${r.error}`);
  return r.move;
};

/** Which keys of each gesture's move the timing blends between (the moves are right-handed where one-handed). */
export const GESTURES = {
  /** Hand up and the forearm rocked one way (`a`, swing -1) and the other (`b`, swing 1). */
  wave: { move: load(wave), a: 1, b: 2 },
  /** The arm out toward the picture. */
  point: { move: load(point), out: 1 },
  /** Hands apart and together for the claps, then both arms up. */
  cheer: { move: load(cheer), apart: 1, together: 2, up: 3 },
  /** The forearms' two ends of their slow sway while she speaks. */
  talk: { move: load(talk), a: 1, b: 2 },
} as const;

const ARM: (keyof SideAngles)[] = ["shoulderFlex", "shoulderAbd", "shoulderER", "elbowFlex"];

const lerp = (a: Pose, b: Pose, t: number): Pose => {
  const k = Math.max(0, Math.min(1, t));
  let out: Pose = {};
  for (const d of ANGLES) out = setAngle(out, d.path, getAngle(a, d.path) + (getAngle(b, d.path) - getAngle(a, d.path)) * k);
  return out;
};
const keyPose = (m: Move, i: number) => m.keys[Math.min(i, m.keys.length - 1)].pose;
/** One arm's angles from a pose (`from` the side in that pose). */
const armOf = (p: Pose, from: "r" | "l"): Partial<SideAngles> => Object.fromEntries(ARM.map((j) => [j, p[from]?.[j] ?? 0]));

export type GestureIn = {
  seated: boolean;
  wave?: { lift: number; swing: number };
  waveArm?: "r" | "l";
  point?: number;
  headShake?: number;
  cheer?: { arms: "clap" | "up"; clap: number; up: number } | null;
  gesture?: { r: number; l: number; t: number };
};

/** The pose for Leena's gestures right now: the body resting (seated or standing), each arm doing its gesture. */
export function gesturePose(g: GestureIn): Pose {
  const rest = g.seated ? SEATED : STANDING;
  const out: Pose = { ...rest, r: { ...rest.r }, l: { ...rest.l } };
  for (const k of ["r", "l"] as const) {
    // The arm's pose, worked out right-handed (on the right side of `p`), then put on side k.
    let p: Pose | null = null, from: "r" | "l" = "r";
    if (g.cheer) {
      const c = GESTURES.cheer, m = c.move;
      p = g.cheer.arms === "up" ? lerp(rest, keyPose(m, c.up), g.cheer.up) : lerp(keyPose(m, c.apart), keyPose(m, c.together), g.cheer.clap);
      from = k;
    } else if (g.point !== undefined && !g.wave && k === "r" && (g.point > 0.02 || !g.gesture)) {
      p = lerp(rest, keyPose(GESTURES.point.move, GESTURES.point.out), g.point);
    } else if (g.gesture && !g.wave && !g.headShake) {
      const t = GESTURES.talk, ph = k === "r" ? 0 : 1.7;
      const sway = 0.5 + 0.5 * Math.sin((g.gesture.t / 1000) * 2.1 + ph);
      p = lerp(rest, lerp(keyPose(t.move, t.a), keyPose(t.move, t.b), sway), g.gesture[k]);
      from = k;
    } else if (g.wave && k === (g.waveArm ?? "r")) {
      const w = GESTURES.wave;
      p = lerp(rest, lerp(keyPose(w.move, w.a), keyPose(w.move, w.b), (g.wave.swing + 1) / 2), g.wave.lift);
    }
    if (!p) continue;
    // A right-handed gesture on the left arm: the mirror image of the right arm.
    const arm = from === k ? armOf(p, k) : armOf(k === "l" ? mirrorPose(p) : p, k);
    out[k] = { ...out[k], ...arm };
  }
  return out;
}
