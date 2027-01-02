// ============================================================
// lib/testing/poses.ts — synthetic poses for the tests
// ============================================================
// Builds PoseFrames the way normalizePoseFrame does (x / width,
// y / height), from a body described in PIXELS. Lets tests say
// "right arm at 45° in a 1280x720 frame" and check the angle that
// comes out, with no camera.
// ============================================================

import type { LandmarkName, PoseFrame, PoseLandmark } from "@/lib/types/pose";

export type Px = { x: number; y: number };
export type PixelBody = Partial<Record<LandmarkName, Px>>;

const rad = (deg: number) => (deg * Math.PI) / 180;

/** Point at `len` px from `from`, at `deg` from straight down, toward +x (image right). */
export function fromDown(from: Px, deg: number, len: number, towardRight = true): Px {
  const sx = towardRight ? 1 : -1;
  return { x: from.x + sx * Math.sin(rad(deg)) * len, y: from.y + Math.cos(rad(deg)) * len };
}

export function frameFromPixels(
  body: PixelBody,
  width = 1280,
  height = 720,
  opts: { timestamp?: number; score?: number; scores?: Partial<Record<LandmarkName, number>> } = {}
): PoseFrame {
  const landmarks: Partial<Record<LandmarkName, PoseLandmark>> = {};
  for (const [name, p] of Object.entries(body) as Array<[LandmarkName, Px]>) {
    landmarks[name] = {
      x: p.x / width,
      y: p.y / height,
      score: opts.scores?.[name] ?? opts.score ?? 0.95,
    };
  }
  return {
    timestamp: opts.timestamp ?? 0,
    landmarks,
    personDetected: true,
    sourceWidth: width,
    sourceHeight: height,
  };
}

/**
 * A person facing the camera, standing, arms down. The patient's
 * right side is on the image LEFT (camera not mirrored), as BlazePose
 * reports it. Sizes in px for a 1280x720 frame.
 */
export function standingFront(opts: { rightArmDeg?: number; leftArmDeg?: number; cx?: number } = {}): PixelBody {
  const cx = opts.cx ?? 640;
  const rSh = { x: cx - 70, y: 230 };
  const lSh = { x: cx + 70, y: 230 };
  const arm = 140; // shoulder -> elbow
  const fore = 120; // elbow -> wrist
  // Right arm swings out to image-left, left arm to image-right.
  const rEl = fromDown(rSh, opts.rightArmDeg ?? 5, arm, false);
  const rWr = fromDown(rEl, opts.rightArmDeg ?? 5, fore, false);
  const lEl = fromDown(lSh, opts.leftArmDeg ?? 5, arm, true);
  const lWr = fromDown(lEl, opts.leftArmDeg ?? 5, fore, true);
  return {
    nose: { x: cx, y: 150 },
    right_shoulder: rSh, left_shoulder: lSh,
    right_elbow: rEl, left_elbow: lEl,
    right_wrist: rWr, left_wrist: lWr,
    right_hip: { x: cx - 45, y: 430 }, left_hip: { x: cx + 45, y: 430 },
    right_knee: { x: cx - 47, y: 560 }, left_knee: { x: cx + 47, y: 560 },
    right_ankle: { x: cx - 48, y: 690 }, left_ankle: { x: cx + 48, y: 690 },
  };
}

/** Seated, facing the camera: thighs point at the lens, so they look short. */
export function seatedFront(cx = 640): PixelBody {
  return {
    nose: { x: cx, y: 200 },
    right_shoulder: { x: cx - 70, y: 280 }, left_shoulder: { x: cx + 70, y: 280 },
    right_elbow: { x: cx - 75, y: 400 }, left_elbow: { x: cx + 75, y: 400 },
    right_wrist: { x: cx - 70, y: 500 }, left_wrist: { x: cx + 70, y: 500 },
    right_hip: { x: cx - 50, y: 480 }, left_hip: { x: cx + 50, y: 480 },
    right_knee: { x: cx - 55, y: 530 }, left_knee: { x: cx + 55, y: 530 },   // 50 px: foreshortened thigh
    right_ankle: { x: cx - 55, y: 660 }, left_ankle: { x: cx + 55, y: 660 }, // 130 px shin
  };
}

/**
 * Seen from the patient's RIGHT side, seated, facing image-right.
 * `kneeDeg` is the interior right-knee angle (90 bent, 180 straight).
 * Both legs share the pose unless `leftKneeDeg` is given.
 */
export function seatedSide(kneeDeg = 90, leftKneeDeg?: number): PixelBody {
  const hip = { x: 560, y: 450 };
  const knee = { x: 700, y: 450 }; // thigh horizontal, 140 px
  const shin = 140;
  // Shin angle from straight down: 90 interior -> 0 (down), 180 -> 90 (forward).
  const ankleAt = (k: number) => fromDown(knee, k - 90, shin, true);
  return {
    nose: { x: 580, y: 170 },
    right_shoulder: { x: 560, y: 250 }, left_shoulder: { x: 565, y: 252 },
    right_elbow: { x: 565, y: 360 }, left_elbow: { x: 568, y: 362 },
    right_wrist: { x: 600, y: 440 }, left_wrist: { x: 603, y: 442 },
    right_hip: hip, left_hip: { x: hip.x + 4, y: hip.y + 2 },
    right_knee: knee, left_knee: { x: knee.x + 4, y: knee.y + 2 },
    right_ankle: ankleAt(kneeDeg), left_ankle: (() => { const a = ankleAt(leftKneeDeg ?? kneeDeg); return { x: a.x + 4, y: a.y + 2 }; })(),
  };
}

/** Standing, seen from the side. */
export function standingSide(): PixelBody {
  return {
    nose: { x: 650, y: 110 },
    right_shoulder: { x: 630, y: 190 }, left_shoulder: { x: 634, y: 192 },
    right_elbow: { x: 632, y: 300 }, left_elbow: { x: 636, y: 302 },
    right_wrist: { x: 640, y: 400 }, left_wrist: { x: 644, y: 402 },
    right_hip: { x: 630, y: 400 }, left_hip: { x: 634, y: 402 },
    right_knee: { x: 636, y: 540 }, left_knee: { x: 640, y: 542 },
    right_ankle: { x: 630, y: 680 }, left_ankle: { x: 634, y: 682 },
  };
}

/**
 * Standing, seen from the side of the raised arm, that arm raised
 * forward `deg` from down. `side: "both"` raises both arms together.
 */
export function flexionSide(deg: number, side: "right" | "left" | "both" = "right"): PixelBody {
  const b = standingSide();
  const raise = (sh: Px) => {
    const el = fromDown(sh, deg, 140, true);
    return { sh, el, wr: fromDown(el, deg, 120, true) };
  };
  if (side === "right" || side === "both") {
    const r = raise({ x: 630, y: 230 });
    Object.assign(b, { right_shoulder: r.sh, right_elbow: r.el, right_wrist: r.wr });
  }
  if (side === "left" || side === "both") {
    const l = raise({ x: 634, y: 232 });
    Object.assign(b, { left_shoulder: l.sh, left_elbow: l.el, left_wrist: l.wr });
  }
  return b;
}

/**
 * v0.158.0: a bicep curl, standing, seen from the right side (facing image-right): the upper arm hanging by the side,
 * the forearm turned forward and up `deg` from straight down (the elbow's flexion; 0 straight).
 */
/** v0.160.0: both arms curled together, side on (the right side towards the camera). */
export function curlBoth(deg: number): PixelBody {
  const b = curlSide(deg, "right");
  const lsh = b.left_shoulder!;
  const el = fromDown(lsh, 0, 110, true);
  return Object.assign(b, { left_elbow: el, left_wrist: fromDown(el, deg, 100, true) });
}

export function curlSide(deg: number, side: "right" | "left" = "right"): PixelBody {
  const b = standingSide();
  const curl = (sh: Px) => { const el = fromDown(sh, 0, 110, true); return { el, wr: fromDown(el, deg, 100, true) }; };
  if (side === "right") { const r = curl(b.right_shoulder!); Object.assign(b, { right_elbow: r.el, right_wrist: r.wr }); }
  else { const l = curl(b.left_shoulder!); Object.assign(b, { left_elbow: l.el, left_wrist: l.wr }); }
  // The other arm hangs straight.
  const o = side === "right" ? "left" : "right";
  const osh = b[`${o}_shoulder`]!;
  const oel = fromDown(osh, 0, 110, true);
  Object.assign(b, { [`${o}_elbow`]: oel, [`${o}_wrist`]: fromDown(oel, 3, 100, true) });
  return b;
}

/**
 * v0.162.0: a standing knee raise, seen from the side (facing image-right): the thigh lifted forward `deg` from straight
 * down (the hip's flexion), the shin hanging straight down from the knee. The other leg stands.
 */
export function kneeRaiseSide(deg: number, side: "right" | "left" = "right"): PixelBody {
  const b = standingSide();
  const hip = b[`${side}_hip`]!;
  const knee = fromDown(hip, deg, 140, true);
  return Object.assign(b, { [`${side}_knee`]: knee, [`${side}_ankle`]: fromDown(knee, 0, 140, true) });
}

/** v0.174.0: a mini squat seen from the side, both knees bent `deg` (knee flexion): the feet stay, the shins tip
 *  forward half the bend, the thighs back the other half, the trunk leans forward a little, the arms reach forward. */
export function squatSide(deg: number): PixelBody {
  const b = standingSide();
  const rd = (d: number) => (d * Math.PI) / 180;
  const shin = 140, thigh = 140, torso = 210;
  const out: PixelBody = { ...b };
  let hipTop: Px = b.right_hip!;
  for (const [k, dx] of [["right", 0], ["left", 4]] as const) {
    const an = b[`${k}_ankle`]!;
    const kn = { x: an.x + dx * 0 + shin * Math.sin(rd(deg / 2)), y: an.y - shin * Math.cos(rd(deg / 2)) };
    const hp = { x: kn.x - thigh * Math.sin(rd(deg / 2)), y: kn.y - thigh * Math.cos(rd(deg / 2)) };
    Object.assign(out, { [`${k}_knee`]: kn, [`${k}_hip`]: hp });
    if (k === "right") hipTop = hp;
  }
  const lean = rd(deg * 0.4);
  const sh = { x: hipTop.x + torso * Math.sin(lean), y: hipTop.y - torso * Math.cos(lean) };
  const arm = rd(Math.min(70, deg * 1.2));
  const el = { x: sh.x + 110 * Math.sin(arm), y: sh.y + 110 * Math.cos(arm) };
  const wr = { x: el.x + 100 * Math.sin(arm), y: el.y + 100 * Math.cos(arm) };
  return Object.assign(out, {
    nose: { x: sh.x + 20 + 80 * Math.sin(lean), y: sh.y - 80 * Math.cos(lean) },
    right_shoulder: sh, left_shoulder: { x: sh.x + 4, y: sh.y + 2 },
    right_elbow: el, left_elbow: { x: el.x + 4, y: el.y + 2 }, right_wrist: wr, left_wrist: { x: wr.x + 4, y: wr.y + 2 },
  });
}

/** v0.175.0: Standing Elbow to Knee, facing the camera, hands behind the head: `u` 0 standing tall .. 1 the `side`
 *  knee up and across to the opposite elbow (the patient's right is image-left). */
export function crossFront(u: number, side: "right" | "left" = "right", cx = 640): PixelBody {
  const t = Math.max(0, Math.min(1.1, u));
  const m = side === "right" ? 1 : -1; // the lifting knee's side: right is image-left (-x), crossing towards +x
  const L = (a: Px, b: Px): Px => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
  const b = standingFront({ cx });
  const kneeK = side === "right" ? "right_knee" : "left_knee", ankK = side === "right" ? "right_ankle" : "left_ankle";
  const elK = side === "right" ? "left_elbow" : "right_elbow", shK = side === "right" ? "left_shoulder" : "right_shoulder";
  const knee = L(b[kneeK]!, { x: cx + m * 10, y: 420 });
  const el = L({ x: cx + m * 130, y: 170 }, { x: cx + m * 20, y: 380 });
  const sh = L(b[shK]!, { x: cx + m * 55, y: 250 });
  const nose = L(b.nose!, { x: cx + m * 20, y: 200 });
  return {
    ...b, nose,
    right_elbow: side === "right" ? b.right_elbow && { x: cx - 130, y: 170 } : el,
    left_elbow: side === "right" ? el : { x: cx + 130, y: 170 },
    right_wrist: { x: (side === "right" ? cx : nose.x) - 25, y: (side === "right" ? 140 : nose.y - 10) },
    left_wrist: { x: (side === "right" ? nose.x : cx) + 25, y: (side === "right" ? nose.y - 10 : 140) },
    [shK]: sh, [kneeK]: knee, [ankK]: { x: knee.x - m * 5, y: knee.y + 125 },
  } as PixelBody;
}

/**
 * Scales a body about its own centre and moves that centre to (cx, cy) px.
 * Lets a test put the same pose near, far, or off to one side.
 */
export function place(body: PixelBody, scale: number, cx: number, cy: number): PixelBody {
  const pts = Object.values(body) as Px[];
  const mx = (Math.min(...pts.map((p) => p.x)) + Math.max(...pts.map((p) => p.x))) / 2;
  const my = (Math.min(...pts.map((p) => p.y)) + Math.max(...pts.map((p) => p.y))) / 2;
  const out: PixelBody = {};
  for (const [k, p] of Object.entries(body) as Array<[LandmarkName, Px]>) {
    out[k] = { x: cx + (p.x - mx) * scale, y: cy + (p.y - my) * scale };
  }
  return out;
}

/**
 * Facing the camera, raising an arm FORWARD (toward the lens) `deg` from
 * down, with real perspective: points nearer the camera look bigger, as
 * through a webcam about 2.5 m away. `outDeg` swings the arm a little out
 * to the side as well (patients rarely raise perfectly straight).
 * `seated` uses the seated body. The patient's right is image-left.
 */
export function flexionFront(
  deg: number,
  opts: { side?: "right" | "left" | "both"; outDeg?: number; seated?: boolean; restDeg?: number; camPx?: number } = {}
): PixelBody {
  const side = opts.side ?? "right";
  const base = opts.seated ? seatedFront() : standingFront({ rightArmDeg: 0, leftArmDeg: 0 });
  // Camera distance in px at the body's depth: 6800 is ~2.5 m; ~700 is a
  // laptop at arm's length (~0.8 m), where perspective is strong.
  const CAM = opts.camPx ?? 6800;
  const out = rad(opts.outDeg ?? 0);
  const project = (sh: Px, p3: { x: number; y: number; z: number }): Px => {
    const k = CAM / (CAM - p3.z); // z = toward the camera
    return { x: sh.x + p3.x * k, y: sh.y + p3.y * k };
  };
  const arm = (sh: Px, a: number, sx: number) => {
    // Unit direction: down component cos(a); the rest forward, tilted out by `out`.
    const t = rad(a);
    const dir = { x: sx * Math.sin(t) * Math.sin(out), y: Math.cos(t), z: Math.sin(t) * Math.cos(out) };
    const el3 = { x: dir.x * 140, y: dir.y * 140, z: dir.z * 140 };
    const wr3 = { x: dir.x * 260, y: dir.y * 260, z: dir.z * 260 };
    return { el: project(sh, el3), wr: project(sh, wr3) };
  };
  const rest = opts.restDeg ?? 3;
  const b = { ...base };
  const rSh = base.right_shoulder!, lSh = base.left_shoulder!;
  const r = arm(rSh, side === "left" ? rest : deg, -1);
  const l = arm(lSh, side === "right" ? rest : deg, 1);
  Object.assign(b, { right_elbow: r.el, right_wrist: r.wr, left_elbow: l.el, left_wrist: l.wr });
  return b;
}

/**
 * v0.28.0: standing, facing the camera, the trunk bent sideways by `deg` toward the patient's LEFT (negative:
 * their right). The patient's left is image right (camera not mirrored), so the upper body turns toward +x
 * about the hips; the arm on the other side reaches up as in the exercise.
 */
export function sideBendFront(deg: number, cx = 640, armUp = true): PixelBody {
  const up = (d: number) => (armUp ? 5 + Math.min(1, d / 10) * 165 : 5);
  const b = standingFront({ cx, rightArmDeg: deg > 0 ? up(deg) : 5, leftArmDeg: deg < 0 ? up(-deg) : 5 });
  const hip = { x: cx, y: 430 };
  const a = rad(deg);
  const turn = (p: Px): Px => {
    const dx = p.x - hip.x, dy = p.y - hip.y;
    return { x: hip.x + dx * Math.cos(a) - dy * Math.sin(a), y: hip.y + dx * Math.sin(a) + dy * Math.cos(a) };
  };
  for (const k of ["nose", "right_shoulder", "left_shoulder", "right_elbow", "left_elbow", "right_wrist", "left_wrist"] as const) {
    if (b[k]) b[k] = turn(b[k]!);
  }
  return b;
}
