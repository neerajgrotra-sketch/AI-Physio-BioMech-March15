// ============================================================
// lib/pose/skeleton.ts
// ============================================================
// Leena's skeleton (docs/LEENA_SKELETON.md, PR A). A pose is each joint's angle by its clinical name (degrees), and
// `pointsOf` turns it into the 3D points the guide figure is drawn on, joint by joint from the pelvis (forward
// kinematics). Every angle is held inside normal adult range (`LIMITS`), so Leena can never demonstrate a position
// past what a body should do. Poses are plain JSON, made in the move lab (PR B), never written by hand in code.
//
// The points use lib/pose/exampleCard.ts's space: x the patient's right, y down, z forward, in torso lengths
// (shoulders to hips = 1). Bone lengths and rest positions are today's drawing's, so she keeps her proportions.
// Pure: no DOM, no state.
// ============================================================

export type P3 = { x: number; y: number; z: number };

/** One side's joints. Positive is the movement's usual direction; negative its opposite. */
export type SideAngles = {
  /** Forward (flexion); negative takes the arm back (extension). */
  shoulderFlex: number;
  /** Out to the side (abduction); negative across (adduction). With the arm forward at 90 it sweeps level: out is
   *  horizontal abduction, across horizontal adduction. */
  shoulderAbd: number;
  /** Turning the arm out (external rotation); negative in (internal). Seen when the elbow is bent. */
  shoulderER: number;
  /** Elbow bend, 0 straight. */
  elbowFlex: number;
  /** Thigh forward (flexion); negative back (extension). */
  hipFlex: number;
  /** Leg out to the side (abduction); negative across. */
  hipAbd: number;
  /** v0.165.0: turning the thigh out (external rotation); negative in (internal). Seen when the knee is bent: turned
   *  out takes the foot in toward the other leg, turned in takes it out. */
  hipER: number;
  /** Knee bend, 0 straight. */
  kneeFlex: number;
};

export type Pose = {
  r?: Partial<SideAngles>;
  l?: Partial<SideAngles>;
  /** The trunk about the hips: forward lean, side bend (positive to the patient's right), turn (positive to the right). */
  trunk?: { lean?: number; side?: number; turn?: number;
    /** v0.165.0: the spine rounding forward (a crunch), each segment a little more, the top turned this much; negative
     *  arches back. Not the lean, which hinges at the hips with the back straight. */
    curl?: number };
  /** The head: nod (positive down), turn (positive to the right). */
  neck?: { nod?: number; turn?: number };
  /** Where the pelvis is, from standing tall (torso lengths: x right, y down, z forward). */
  pelvis?: Partial<P3>;
};

export const SIDE_JOINTS = ["shoulderFlex", "shoulderAbd", "shoulderER", "elbowFlex", "hipFlex", "hipAbd", "hipER", "kneeFlex"] as const;

/** Normal adult range, degrees [min, max] (about the ranges physios record; a little inside them, to be safe). */
export const LIMITS = {
  shoulderFlex: [-50, 175], shoulderAbd: [-40, 175], shoulderER: [-70, 90], elbowFlex: [0, 145],
  hipFlex: [-25, 120], hipAbd: [-25, 45], hipER: [-35, 45], kneeFlex: [0, 135],
  lean: [-25, 90], side: [-35, 35], turn: [-45, 45], curl: [-20, 60], nod: [-45, 55], neckTurn: [-70, 70],
  // The pelvis's place, in torso lengths (not degrees): enough to stand up from a chair, shift for a side bend.
  pelvisX: [-0.4, 0.4], pelvisY: [-0.9, 0.4], pelvisZ: [-0.4, 0.9],
} as const satisfies Record<string, readonly [number, number]>;

/** How much further the top of the spine turns than the hips-to-neck line in a side bend. v0.163.0 (the owner: "I
 *  thought with the joints model it will look more flexible, especially with the spine, but I really didn't see a huge
 *  difference"): 2, an even C-curve (each vertebra turns a little more than the one under it), was 1.5. */
export const TOP_CURVE = 2;
/** v0.163.0: the spine's segments, pelvis to neck (`BodyPoints.spine`). */
export const SPINE_SEGS = 4;

/** Bone lengths and rest places, in torso lengths (today's drawing: lib/pose/exampleCard.ts). */
export const BONES = {
  shoulderY: 0.55, hipY: 1.55, shoulderHalf: 0.36, hipHalf: 0.2,
  upper: 0.58, fore: 0.52, thigh: 0.75, shin: 0.75, foot: 0.24, neckToHead: 0.4, face: 0.2,
} as const;

export type BodyPoints = {
  head: P3; nose: P3; neck: P3; pelvis: P3;
  /** The middle of the spine (bowed in a side bend). */
  waist: P3;
  /** v0.163.0: the spine, pelvis to neck, `SPINE_SEGS` + 1 points (curved in a side bend). */
  spine: P3[];
  sh: { r: P3; l: P3 }; el: { r: P3; l: P3 }; wr: { r: P3; l: P3 };
  hip: { r: P3; l: P3 }; knee: { r: P3; l: P3 }; ankle: { r: P3; l: P3 }; toe: { r: P3; l: P3 };
};

const rad = (d: number) => (d * Math.PI) / 180;
const clamp = (v: number, [lo, hi]: readonly [number, number]) => Math.max(lo, Math.min(hi, v));
const add = (a: P3, b: P3): P3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
const mul = (a: P3, k: number): P3 => ({ x: a.x * k, y: a.y * k, z: a.z * k });
const cross = (a: P3, b: P3): P3 => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
const dot = (a: P3, b: P3) => a.x * b.x + a.y * b.y + a.z * b.z;
/** Turn about the forward axis (z): down (0, 1, 0) goes toward x = s. */
const rotZ = (v: P3, a: number, s: number): P3 => ({ x: v.x * Math.cos(a) + s * v.y * Math.sin(a), y: v.y * Math.cos(a) - s * v.x * Math.sin(a), z: v.z });
/** Turn about the across axis (x): down goes forward (z). */
const rotX = (v: P3, a: number): P3 => ({ x: v.x, y: v.y * Math.cos(a) - v.z * Math.sin(a), z: v.y * Math.sin(a) + v.z * Math.cos(a) });
/** Turn about the vertical (y): forward goes toward the patient's right (x). */
const rotY = (v: P3, a: number): P3 => ({ x: v.x * Math.cos(a) + v.z * Math.sin(a), y: v.y, z: v.z * Math.cos(a) - v.x * Math.sin(a) });
/** Turn v about the unit axis u (Rodrigues). */
const about = (v: P3, u: P3, a: number): P3 => add(add(mul(v, Math.cos(a)), mul(cross(u, v), Math.sin(a))), mul(u, dot(u, v) * (1 - Math.cos(a))));

/** Every angle held inside `LIMITS`, missing ones 0. */
export function clampPose(p: Pose): Required<Pose> & { r: SideAngles; l: SideAngles } {
  const side = (s: Partial<SideAngles> | undefined): SideAngles =>
    Object.fromEntries(SIDE_JOINTS.map((j) => [j, clamp(s?.[j] ?? 0, LIMITS[j])])) as SideAngles;
  return {
    r: side(p.r), l: side(p.l),
    trunk: { lean: clamp(p.trunk?.lean ?? 0, LIMITS.lean), side: clamp(p.trunk?.side ?? 0, LIMITS.side), turn: clamp(p.trunk?.turn ?? 0, LIMITS.turn), curl: clamp(p.trunk?.curl ?? 0, LIMITS.curl) },
    neck: { nod: clamp(p.neck?.nod ?? 0, LIMITS.nod), turn: clamp(p.neck?.turn ?? 0, LIMITS.neckTurn) },
    pelvis: { x: clamp(p.pelvis?.x ?? 0, LIMITS.pelvisX), y: clamp(p.pelvis?.y ?? 0, LIMITS.pelvisY), z: clamp(p.pelvis?.z ?? 0, LIMITS.pelvisZ) },
  };
}

/** A limb from its root: the first bone's direction and the bend's plane, from flexion and abduction. */
function limb(flex: number, abd: number, s: number): { u: P3; n: P3 } {
  const down = { x: 0, y: 1, z: 0 }, fwd = { x: 0, y: 0, z: 1 };
  return { u: rotX(rotZ(down, rad(abd), s), rad(flex)), n: rotX(rotZ(fwd, rad(abd), s), rad(flex)) };
}

/** The pose's points (forward kinematics), every angle clamped first. */
export function pointsOf(pose: Pose): BodyPoints {
  const p = clampPose(pose);
  const B = BONES;
  const pel = { x: p.pelvis.x ?? 0, y: B.hipY + (p.pelvis.y ?? 0), z: p.pelvis.z ?? 0 };
  // The upper body turns rigidly about the hips: turn, then side bend, then lean.
  // (rotZ with -1 takes "up" toward the patient's right for a positive side bend.)
  // v0.165.0: `curl` rounds that part of the spine forward in the body's own frame (before the turn, so a turned trunk
  // still curls toward its own front, its shoulders level).
  const trunkAt = (side: number, curl = 0) => (v: P3): P3 =>
    rotX(rotZ(rotY(rotX(v, rad(-curl)), rad(p.trunk.turn ?? 0)), rad(side), -1), rad(-(p.trunk.lean ?? 0)));
  const curl = p.trunk.curl ?? 0;
  // v0.161.1: a side bend curves the spine evenly: the hips-to-neck line tilts by the angle, and the top of the spine
  // (the shoulder line, the arms, the head) turns further, `TOP_CURVE` times it.
  const trunkDir = trunkAt(p.trunk.side ?? 0);
  const topDir = trunkAt((p.trunk.side ?? 0) * TOP_CURVE, curl);
  // Lean forward takes the shoulders forward: rotX turns "up" (y negative) toward z when the angle is negative.
  const up = (v: P3) => add(pel, trunkDir(v));
  const straightNeck = up({ x: 0, y: B.shoulderY - B.hipY, z: 0 });

  // v0.163.0: the spine, segment by segment, each turned a little more (an even curve from the hips' tilt
  // (2 - TOP_CURVE) x the bend to the top's TOP_CURVE x), then scaled so that, uncurled, it ends at the neck: the
  // hips-to-neck line (what the camera measures) keeps the bend's angle and the torso its length. v0.165.0: a curl rounds
  // each segment forward a little more (the top by `curl`), and the neck goes where the curled spine ends.
  const side = p.trunk.side ?? 0, seg = (B.hipY - B.shoulderY) / SPINE_SEGS;
  const arc = (c: number) => {
    const r: P3[] = [{ x: 0, y: 0, z: 0 }];
    for (let i = 0; i < SPINE_SEGS; i++) {
      const a = side * (2 - TOP_CURVE + (2 * TOP_CURVE - 2) * (i + 0.5) / SPINE_SEGS);
      r.push(add(r[i], trunkAt(a, c * (i + 0.5) / SPINE_SEGS)({ x: 0, y: -seg, z: 0 })));
    }
    return r;
  };
  const flat = arc(0)[SPINE_SEGS], want = { x: straightNeck.x - pel.x, y: straightNeck.y - pel.y, z: straightNeck.z - pel.z };
  const k = Math.sqrt(dot(want, want) / Math.max(1e-9, dot(flat, flat)));
  const spine = arc(curl).map((q) => add(pel, mul(q, k)));
  if (curl === 0) spine[SPINE_SEGS] = straightNeck;
  const neck = spine[SPINE_SEGS];
  const waist = spine[SPINE_SEGS / 2];
  // v0.163.0: the head turns with the upper spine but a little less than the top (people keep their eyes nearer level).
  const headTo = trunkAt((p.trunk.side ?? 0) * (1 + (TOP_CURVE - 1) / 2), curl * 0.8);
  const headDir = (v: P3) => headTo(rotY(rotX(v, rad(-(p.neck.nod ?? 0))), rad(p.neck.turn ?? 0)));
  const head = add(neck, headDir({ x: 0, y: -B.neckToHead, z: 0.02 }));
  // Which way the face looks: a point just in front of the head's centre.
  const nose = add(head, headDir({ x: 0, y: 0, z: B.face }));

  const out = { head, nose, neck, waist, spine, pelvis: pel, sh: {}, el: {}, wr: {}, hip: {}, knee: {}, ankle: {}, toe: {} } as BodyPoints;
  for (const k of ["r", "l"] as const) {
    const s = k === "r" ? 1 : -1, a = p[k];
    // The arm, in the trunk's frame, then carried with it.
    const sh = add(neck, topDir({ x: s * B.shoulderHalf, y: 0, z: 0 }));
    const arm = limb(a.shoulderFlex, a.shoulderAbd, s);
    // Rotation turns the elbow's bend about the upper arm: external rotation takes the forearm outward.
    const n = about(arm.n, arm.u, rad(s * a.shoulderER));
    const fore = add(mul(arm.u, Math.cos(rad(a.elbowFlex))), mul(n, Math.sin(rad(a.elbowFlex))));
    const el = add(sh, topDir(mul(arm.u, B.upper)));
    out.sh[k] = sh; out.el[k] = el; out.wr[k] = add(el, topDir(mul(fore, B.fore)));
    // The leg, from the pelvis (the trunk doesn't carry it); the knee bends the shin back.
    const hip = add(pel, { x: s * B.hipHalf, y: 0, z: 0 });
    const leg = limb(a.hipFlex, a.hipAbd, s);
    const kf = rad(a.kneeFlex);
    // v0.165.0: rotation turns the knee's bend (and the foot) about the thigh, as the shoulder's does the elbow's.
    const ln = about(leg.n, leg.u, rad(s * a.hipER));
    const shin = add(mul(leg.u, Math.cos(kf)), mul(ln, -Math.sin(kf)));
    const footDir = add(mul(ln, Math.cos(kf)), mul(leg.u, Math.sin(kf)));
    const knee = add(hip, mul(leg.u, B.thigh));
    const ankle = add(knee, mul(shin, B.shin));
    out.hip[k] = hip; out.knee[k] = knee; out.ankle[k] = ankle; out.toe[k] = add(ankle, mul(footDir, B.foot));
  }
  return out;
}

/** v0.161.0 (the move lab: sit to stand): the hip and knee bends that put each ankle at `ankles` (seen from the side;
 *  inverse kinematics for two bones), so the feet stay planted while the hips move. Out of reach, the leg straightens
 *  toward it. The knee bends forward of the hip-to-ankle line, as knees do. */
export function plantLegs(pose: Pose, ankles: { r: P3; l: P3 }): Pose {
  const p = clampPose(pose), B = BONES, out: Pose = { ...pose };
  for (const k of ["r", "l"] as const) {
    const hy = B.hipY + (p.pelvis.y ?? 0), hz = p.pelvis.z ?? 0;
    const dy = ankles[k].y - hy, dz = ankles[k].z - hz;
    const D = Math.max(0.05, Math.min(B.thigh + B.shin - 1e-6, Math.hypot(dy, dz)));
    const inner = Math.acos(Math.max(-1, Math.min(1, (B.thigh ** 2 + B.shin ** 2 - D * D) / (2 * B.thigh * B.shin))));
    const alpha = Math.acos(Math.max(-1, Math.min(1, (B.thigh ** 2 + D * D - B.shin ** 2) / (2 * B.thigh * D))));
    const phi = Math.atan2(dz, dy);
    const deg = (r: number) => (r * 180) / Math.PI;
    out[k] = { ...(pose[k] ?? {}), hipFlex: clamp(deg(phi + alpha), LIMITS.hipFlex), kneeFlex: clamp(180 - deg(inner), LIMITS.kneeFlex), hipAbd: 0 };
  }
  return out;
}

/** The same pose on the other side: right and left swapped, side bend and turns reversed. */
export function mirrorPose(p: Pose): Pose {
  return {
    r: p.l ? { ...p.l } : undefined, l: p.r ? { ...p.r } : undefined,
    trunk: p.trunk ? { ...p.trunk, side: -(p.trunk.side ?? 0), turn: -(p.trunk.turn ?? 0) } : undefined,
    neck: p.neck ? { ...p.neck, turn: -(p.neck.turn ?? 0) } : undefined,
    pelvis: p.pelvis ? { ...p.pelvis, x: -(p.pelvis.x ?? 0) } : undefined,
  };
}

/** Standing tall, arms hanging just forward of the body (today's drawing's rest: 4°). */
export const STANDING: Pose = { r: { shoulderFlex: 4 }, l: { shoulderFlex: 4 } };
/** Seated on a chair: hips and knees at 90, the forearms along the thighs. */
export const SEATED: Pose = { r: { shoulderFlex: 25, elbowFlex: 65, hipFlex: 90, kneeFlex: 90 }, l: { shoulderFlex: 25, elbowFlex: 65, hipFlex: 90, kneeFlex: 90 } };
