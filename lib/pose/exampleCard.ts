// ============================================================
// lib/pose/exampleCard.ts
// ============================================================
// The guide figure ("the physio"): a small 3D figure in a corner of the
// camera view that demonstrates the movement and, during the patient's
// rep, mirrors their arm against the target. The owner's plan:
//   - seen from any angle (`yawDeg`): side on (90), three-quarter (35, the
//     default: shows both "forward" and "how high"), or facing (0, used to
//     show "in front of you, not out to the side");
//   - seated on a chair or standing, like the patient;
//   - the same arm as the exercise, the other arm resting like theirs.
// It is drawn as a mirror image (the patient's right arm on the screen's
// right), like the camera preview, so it reads like a reflection.
// Draw only; no state. Body proportions in units of torso length.
// ============================================================

import type { Figure } from "@/lib/exercises/movements/guide";
import { pointsOf, type Pose } from "./skeleton";
import { figurePose } from "./figurePose";
import { gesturePose } from "./gesturePose";

export type ExampleCardParams = {
  ctx: CanvasRenderingContext2D;
  W: number;
  H: number;
  /** The moving arm's elevation, from straight down (0) to overhead (180). */
  armDeg: number;
  targetDeg: number;
  seated: boolean;
  /** Which arm moves (both for bilateral). */
  side: "right" | "left" | "both";
  /** Side on: face screen-left (true) or right (false), as the patient does; default from `side`. */
  faceLeft?: boolean;
  /** 0 = facing, 35 = three-quarter, 90 = side on. */
  yawDeg: number;
  caption: string;
  rgb: { r: number; g: number; b: number };
  corner?: "bottom-left" | "bottom-right";
  /** Fill the whole canvas (the guide's own panel) instead of a corner card. */
  full?: boolean;
  /** v0.18.0: "side" raises the arm out to the side (abduction), in the body's plane; default forward.
   *  v0.19.0: "knee" straightens the knee (seated; armDeg is then the knee's interior angle, 90 bent .. 180
   *  straight), "stand" rises from the chair (armDeg is then how far up, 0 seated .. 1 standing).
   *  v0.28.0: "bend" is a side bend toward `side` (armDeg = the trunk's tilt from upright, degrees), the other
   *  arm reaching up and over the head; seen from the front. */
  movement?: Figure;
  /** Both arms: the left arm's own angle (the right uses armDeg), so the guide mirrors each arm. */
  armDegLeft?: number;
  /** The dotted target line from the shoulder (Coach Lab "Show the target line"); default on. */
  showTargetLine?: boolean;
  /** v0.26.0 (the owner: "a real human-like figure, not a stick figure"): a woman or a man drawn with a body, clothes
   *  and a face on the same skeleton; "stick" is the old figure. Default woman. */
  character?: "woman" | "man" | "stick";
  /** v0.27.0, Leena the coach: her right hand up in a wave (`lift` 0..1, `swing` -1..1 rocks the forearm). */
  wave?: { lift: number; swing: number };
  /** v0.28.6: Leena points toward the camera picture (on the screen's right): her right arm out, 0..1. */
  point?: number;
  /** v0.30.0: which arm `wave` raises (default right). "No, no" wags the arm that isn't exercising. */
  waveArm?: "r" | "l";
  /** v0.30.0: her head shakes "no" (-1..1, a turn of up to 25°). */
  headShake?: number;
  /** v0.30.0: the end-of-set celebration (lib/coach/leena.ts cheerAt): claps, then arms up with a hop. */
  cheer?: { arms: "clap" | "up"; clap: number; up: number; hop: number; t?: number } | null;
  /** v0.32.0 (the owner: "standing too stiff while she talks"): talking hands. How far each forearm is raised into a
   *  speaking gesture (0 rest .. 1), and a clock (ms) that moves the hands in small open-palm arcs. lib/coach/leena.ts gestureAt. */
  gesture?: { r: number; l: number; t: number };
  /** v0.34.0 (the owner: "pulls a chair and sits if the user prefers to sit"): a chair sliding in beside her while she
   *  is still standing, 0 (off to the side) .. 1 (behind her, ready); then `seated` sits her on it. */
  chairIn?: number;
  /** v0.36.0: extra zoom for the whole figure (1 = the default size). */
  scale?: number;
  /** How open the mouth is while she talks (0 = a smile). */
  talk?: number;
  /** Eyes closed for a blink. */
  blink?: boolean;
  /** The label at the top ("YOUR GUIDE" by default; "" for none). */
  title?: string;
  /** Waist up and bigger (Leena talking to the patient). */
  closeUp?: boolean;
  /** v0.161.1 (docs/LEENA_SKELETON.md, PR C): the body's joints from the move library (lib/pose/figurePose.ts) and the
   *  skeleton, instead of this file's own maths. Leena's own gestures (wave, point, cheer...) keep their arms here until
   *  PR D. Off: today's drawing (Coach Lab "Draw the guide from moves"). */
  fromMoves?: boolean;
  /** v0.165.0: draw this pose (from the skeleton), whatever the figure: a library move shown on its own. */
  pose?: Pose;
};

/** The two guide characters' looks (our own flat style; a library can come later, Coach Lab). */
const LOOKS = {
  woman: { skin: "#E7B38E", skinShade: "#C99372", hair: "#7A3F22", top: "#1FB5A8", topShade: "#16897F", legs: "#5A6070",
    legsShade: "#454A58", shoe: "#F1F3F7", sleeve: false, shoulders: 0.66, waist: 0.46, hips: 0.56, bun: true },
  man: { skin: "#D9A07A", skinShade: "#B98261", hair: "#2E211A", top: "#3459A8", topShade: "#25427F", legs: "#3D4350",
    legsShade: "#2D323C", shoe: "#2A2E37", sleeve: true, shoulders: 0.8, waist: 0.6, hips: 0.58, bun: false },
} as const;

type P3 = { x: number; y: number; z: number }; // x: patient's right (mirrored: screen right), y: down, z: forward

const rad = (d: number) => (d * Math.PI) / 180;

export function drawExampleCard(p: ExampleCardParams): void {
  const { ctx, W, H, armDeg, targetDeg, seated, side, caption, rgb } = p;
  const full = p.full === true;
  const cw = full ? W : Math.round(W * 0.25), ch = full ? H : Math.round(H * 0.44);
  const pad = 10;
  const x0 = full ? 0 : p.corner === "bottom-right" ? W - cw - pad : pad;
  const y0 = full ? 0 : H - ch - pad;
  // Text sizes: big in the panel, to be read from across the room.
  const titlePx = full ? Math.round(H * 0.032) : 12;
  const captionPx = full ? Math.round(H * 0.058) : 13;
  const col = (a: number) => `rgba(${rgb.r},${rgb.g},${rgb.b},${a})`;

  // Turn so the moving arm is on the near side when seen side on.
  // `faceLeft` (side on): the way the patient faces on screen, which wins (v0.22.1).
  const turn = p.faceLeft !== undefined ? (p.faceLeft ? -1 : 1) : side === "left" ? 1 : -1;
  const yaw = rad(p.yawDeg) * turn;
  // v0.36.0 (the owner: Leena changed size): one scale for the close-up (waving used to zoom her in), and `scale` to
  // make the whole figure bigger where it has room (the positioning panel).
  const u = (full ? ch / 4.4 : ch / 4.9) * (p.closeUp ? 1.45 : 1) * (p.scale ?? 1);                                   // pixels per torso length
  const cx = x0 + cw / 2, topY = y0 + ch * 0.12;
  // Offsets that centre the figure in the card (set below, once its extent
  // is known: a seated figure is shorter and used to sit at the top).
  let ox = 0, oy = 0;
  const project = (q: P3) => ({
    x: cx + ox + (q.x * Math.cos(yaw) + q.z * Math.sin(yaw)) * u,
    y: topY + oy + q.y * u,
    depth: -q.x * Math.sin(yaw) + q.z * Math.cos(yaw),  // larger = nearer the viewer
  });

  // ── The body (torso length 1) ─────────────────────────────
  const legMove = p.movement === "knee";
  const standMove = p.movement === "stand";
  // Sit to stand: 0 seated .. 1 standing. The feet stay planted; the hips rise
  // forward over them and the trunk leans forward on the way (most at half way).
  const up = standMove ? Math.max(0, Math.min(1, armDeg)) : 0;
  const lean = standMove ? rad(35) * Math.sin(Math.PI * up) : 0;
  // Where the upper body goes: hips from the seat (0, 1.55, 0) to over the feet (0, 0.8, 0.75),
  // the rest turned forward by `lean` about the hips.
  const hipShift = { y: -0.75 * up, z: 0.75 * up };
  const trunk = (q: P3): P3 => {
    if (!standMove) return q;
    const dy = q.y - 1.55, dz = q.z; // relative to the hip centre on the seat
    const y = 1.55 + hipShift.y + dy * Math.cos(lean) - dz * Math.sin(lean);
    const z = hipShift.z + dz * Math.cos(lean) - dy * Math.sin(lean);
    return { x: q.x, y, z };
  };
  const shY = 0.55, hipY = shY + 1;
  // Side bend (x is the patient's right; a left bend goes to -x). The spine curves evenly from the hips
  // (constant curvature), so the hips-to-shoulders chord tilts by exactly the measured angle while the spine
  // turns twice that by the top; the outer side stretches long and the inner side folds. The hips shift a
  // little the other way (standing), and the head and neck follow the curve.
  const bendMove = p.movement === "bend";
  const bendDeg = bendMove ? Math.max(0, Math.min(60, armDeg)) : 0;
  const bendSign = side === "left" ? -1 : 1;
  const spineTurn = rad(1.7 * bendDeg) * bendSign;        // the spine's total turn, hips to shoulders
  const kappa = spineTurn / (hipY - shY);                  // curvature over a torso length of 1
  const hipShiftX = bendMove && !seated ? -bendSign * 0.1 * Math.min(1, bendDeg / 25) : 0;
  /** A point on the curved trunk: `lx` across (toward the patient's right), `s` up the spine from the hips. */
  const onSpine = (lx: number, sUp: number, z = 0): P3 => {
    const L = hipY - shY;
    const sa = Math.min(sUp, L);
    const ang = kappa * sa;
    const base = Math.abs(kappa) < 1e-6
      ? { x: 0, y: hipY - sa }
      : { x: (1 - Math.cos(ang)) / kappa, y: hipY - Math.sin(ang) / kappa };
    // Past the shoulders (neck, head) carry on along the top's direction, tilting a little more.
    const extra = Math.max(0, sUp - L), tilt = ang * 0.9;
    const across = ang * 0.8;                              // the shoulder line tilts a little less than the spine
    return {
      x: hipShiftX + base.x + extra * Math.sin(tilt) + lx * Math.cos(across),
      y: base.y - extra * Math.cos(tilt) + lx * Math.sin(across),
      z,
    };
  };
  // v0.161.1: from the skeleton when `fromMoves`. While Leena gestures (talking, waving, cheering, the chair) her body
  // rests, seated or standing, and her arms take the gesture's move (v0.162.0, gesturePose); otherwise it takes the
  // figure's pose for its number.
  const gesturing = !!(p.wave || p.cheer || p.gesture || p.point !== undefined || p.headShake || p.chairIn !== undefined);
  // v0.162.0: the knee raise has no hand-drawn figure, so it is always drawn from its move.
  // v0.174.0: so is the mini squat (both legs move).
  const raiseMove = p.movement === "raise" || p.movement === "squat" || p.movement === "cross";
  const skel = p.pose ? pointsOf(p.pose) : p.fromMoves || raiseMove
    ? pointsOf(gesturing ? gesturePose({ seated, wave: p.wave, waveArm: p.waveArm, point: p.point, headShake: p.headShake, cheer: p.cheer, gesture: p.gesture })
      : figurePose({ movement: p.movement ?? "forward", armDeg, armDegLeft: p.armDegLeft, targetDeg, side, seated }))
    : null;
  const sh = skel ? { r: skel.sh.r, l: skel.sh.l } : bendMove
    ? { r: onSpine(0.36, hipY - shY), l: onSpine(-0.36, hipY - shY) }
    : { r: trunk({ x: 0.36, y: shY, z: 0 }), l: trunk({ x: -0.36, y: shY, z: 0 }) };
  const hip = skel ? { r: skel.hip.r, l: skel.hip.l } : { r: trunk({ x: 0.2 + hipShiftX, y: hipY, z: 0 }), l: trunk({ x: -0.2 + hipShiftX, y: hipY, z: 0 }) };
  const head: P3 = skel ? skel.head : bendMove ? onSpine(0, hipY - 0.15, 0.02) : trunk({ x: 0, y: 0.15, z: 0.02 });
  const upper = 0.58, fore = 0.52, thigh = 0.75, shin = 0.75;
  const sideways = p.movement === "side";
  // Where a straight arm points at elevation e: forward (z), or out to the side (x, away from the body).
  const dir = (s: P3, e: number, out: boolean) => out
    ? { x: Math.sign(s.x) * Math.sin(e), y: Math.cos(e), z: 0 }
    : { x: 0, y: Math.cos(e), z: Math.sin(e) };
  const armPts = (s: P3, elev: number, restOnLap: boolean, out = false) => {
    const d = dir(s, rad(elev), out);
    const el = { x: s.x + d.x * upper, y: s.y + d.y * upper, z: s.z + d.z * upper };
    if (restOnLap) return { el, wr: { x: el.x * 0.8, y: el.y + 0.05, z: el.z + fore } }; // forearm along the thigh
    return { el, wr: { x: el.x + d.x * fore, y: el.y + d.y * fore, z: el.z + d.z * fore } };
  };
  const movingSide = (k: "r" | "l") => side === "both" || (side === "right" ? k === "r" : k === "l");
  const moving = (k: "r" | "l") => !p.pose && !legMove && !standMove && !raiseMove && movingSide(k);
  const restDeg = seated ? 25 : 4;
  // v0.158.0: the bicep curl (armDeg = the elbow's bend, 0 straight): the upper arm stays by the side, the forearm
  // turns forward and up.
  const curlMove = p.movement === "curl";
  const curlArm = (k: "r" | "l") => {
    const s3 = sh[k], e1 = rad(4), bend = Math.max(0, Math.min(160, k === "l" && p.armDegLeft !== undefined ? p.armDegLeft : armDeg));
    const el = { x: s3.x, y: s3.y + upper * Math.cos(e1), z: s3.z + upper * Math.sin(e1) };
    const fe = e1 + rad(bend);
    return { k, el, wr: { x: el.x, y: el.y + Math.cos(fe) * fore, z: el.z + Math.sin(fe) * fore }, moving: true };
  };
  const waveArm = (k: "r" | "l") => {
    // Upper arm out to the side, forearm up and rocking: a wave.
    const w = p.wave!, lift = Math.max(0, Math.min(1, w.lift));
    const e1 = restDeg + lift * (105 - restDeg);
    const s3 = sh[k];
    const d1 = dir(s3, rad(e1), true);
    const el = { x: s3.x + d1.x * upper, y: s3.y + d1.y * upper, z: s3.z + 0.12 * lift };
    const fe = e1 + lift * (170 - e1) + w.swing * 22 * lift;
    const d2 = dir(s3, rad(fe), true);
    return { k, el, wr: { x: el.x + d2.x * fore, y: el.y + d2.y * fore, z: el.z + 0.05 * lift }, moving: false };
  };
  // Side bend: the arm on the other side reaches up and over the head as the trunk bends.
  const bendTop: "r" | "l" = side === "left" ? "r" : "l";
  const bendArm = (k: "r" | "l") => {
    const sx = k === "r" ? 1 : -1;
    // The arm goes up first (by half the target), then on over the head as the trunk bends: the upper arm
    // carries on the outer side's curve, and the elbow softens so the forearm arcs over the head.
    const prog = Math.max(0, Math.min(1, bendDeg / Math.max(1, targetDeg * 0.5)));
    const topTurn = Math.abs(spineTurn) * 180 / Math.PI;    // the spine's turn at the shoulders, degrees
    const thU = rad(restDeg + prog * (170 - restDeg) + 0.9 * topTurn);
    const thF = thU + rad(prog * (14 + 0.35 * topTurn));
    const du = { x: sx * Math.sin(thU), y: Math.cos(thU) }, df = { x: sx * Math.sin(thF), y: Math.cos(thF) };
    const s3 = sh[k];
    const el = { x: s3.x + du.x * upper, y: s3.y + du.y * upper, z: s3.z - 0.06 };
    return { k, el, wr: { x: el.x + df.x * fore * 0.95, y: el.y + df.y * fore * 0.95, z: el.z - 0.04 }, moving: true };
  };
  // The hand on the bending side slides down the outside of the thigh, the elbow a little soft.
  const slideArm = (k: "r" | "l") => {
    const sx = k === "r" ? 1 : -1, s3 = sh[k];
    // It hangs from the shoulder, nearly straight down, the hand resting against the outside of the thigh.
    const el = { x: s3.x + sx * 0.06, y: s3.y + upper * 0.98, z: s3.z + 0.02 };
    const wr = { x: el.x - sx * 0.04, y: el.y + fore * 0.97, z: el.z + 0.04 };
    return { k, el, wr, moving: false };
  };
  // Pointing: the right arm (screen right) reaches out toward the camera picture, a little up and forward.
  const pointArm = (k: "r" | "l") => {
    const lift = Math.max(0, Math.min(1, p.point ?? 0));
    const s3 = sh[k];
    const e1 = restDeg + lift * (88 - restDeg), e2 = restDeg + lift * (98 - restDeg);
    const d1 = dir(s3, rad(e1), true), d2 = dir(s3, rad(e2), true);
    const el = { x: s3.x + d1.x * upper, y: s3.y + d1.y * upper, z: s3.z + 0.15 * lift };
    return { k, el, wr: { x: el.x + d2.x * fore, y: el.y + d2.y * fore, z: el.z + 0.1 * lift }, moving: false };
  };
  // Talking hands: the upper arm a little forward and out, the elbow bent so the forearm comes up in front, the hand
  // drifting in small arcs (open palm, as people do when they explain something).
  const gestureArm = (k: "r" | "l") => {
    const g = Math.max(0, Math.min(1, p.gesture![k])), t = p.gesture!.t / 1000, s3 = sh[k], sx = k === "r" ? 1 : -1;
    const ph = k === "r" ? 0 : 1.7;
    const e1 = rad(restDeg + g * (18 + 7 * Math.sin(t * 2.1 + ph)));
    const el = { x: s3.x + sx * 0.09 * g, y: s3.y + upper * Math.cos(e1), z: s3.z + upper * Math.sin(e1) };
    // The forearm comes up and a little out to the side (seen from the front a forearm pointing straight at the
    // viewer would vanish), the hand around waist to chest height, swaying as she talks.
    const fe = e1 + rad(g * (108 + 18 * Math.sin(t * 2.9 + ph * 1.3)));
    const outF = (0.45 + 0.2 * Math.sin(t * 1.9 + ph + 0.8)) * g * g; // part-raised hands come forward, not out
    const d = { x: sx * Math.sin(fe) * outF, y: Math.cos(fe), z: Math.sin(fe) * Math.sqrt(1 - outF * outF) };
    const wr = { x: el.x + d.x * fore, y: el.y + d.y * fore, z: el.z + d.z * fore };
    if (g <= 0.001 && seated) return { k, ...armPts(s3, restDeg, true), moving: false };
    return { k, el, wr, moving: false };
  };
  // The celebration's arms: clapping in front of the chest, then up in a V.
  const cheerArm = (k: "r" | "l") => {
    const c = p.cheer!, s3 = sh[k], sx = k === "r" ? 1 : -1;
    if (c.arms === "up") {
      const e = rad(restDeg + c.up * (150 - restDeg));
      const d = { x: sx * Math.sin(e), y: Math.cos(e), z: 0 };
      const el = { x: s3.x + d.x * upper, y: s3.y + d.y * upper, z: s3.z };
      return { k, el, wr: { x: el.x + d.x * fore, y: el.y + d.y * fore, z: el.z }, moving: false };
    }
    // Clapping: upper arms forward and a little out, the hands meeting in front (clap 1) or apart (0).
    const el = { x: s3.x + sx * 0.12, y: s3.y + 0.42, z: s3.z + 0.32 };
    const wr = { x: sx * (0.04 + 0.26 * (1 - c.clap)), y: s3.y + 0.18, z: s3.z + 0.62 };
    return { k, el, wr, moving: false };
  };
  const arms = (["r", "l"] as const).map((k) =>
    skel ? { k, el: skel.el[k], wr: skel.wr[k], moving: gesturing ? false : bendMove ? k === bendTop : moving(k) }
    : p.cheer ? cheerArm(k)
    // Leena as the coach (point given, even 0): no "moving" arm to outline, the right arm points or rests.
    : p.point !== undefined && !p.wave && k === "r" && (p.point > 0.02 || !p.gesture) ? pointArm(k)
    : p.gesture && !p.wave && !p.headShake ? gestureArm(k)
    : p.point !== undefined && !p.wave ? { k, ...armPts(sh[k], restDeg, seated), moving: false }
    : bendMove ? (k === bendTop ? bendArm(k) : seated ? { k, ...armPts(sh[k], restDeg, true), moving: false } : slideArm(k))
    : p.wave && k === (p.waveArm ?? "r") ? waveArm(k)
    : p.wave ? { k, ...armPts(sh[k], restDeg, seated), moving: false }
    : curlMove && moving(k) ? curlArm(k)
    : moving(k)
      ? { k, ...armPts(sh[k], k === "l" && p.armDegLeft !== undefined ? p.armDegLeft : armDeg, false, sideways), moving: true }
      : { k, ...armPts(sh[k], standMove ? 12 : restDeg, seated && !standMove), moving: false }
  );
  const legs = (["r", "l"] as const).map((k) => {
    const h = hip[k];
    if (skel) return { h, knee: skel.knee[k], ankle: skel.ankle[k], toe: skel.toe[k] as P3 | undefined, moving: standMove || ((legMove || raiseMove) && movingSide(k)) };
    if (standMove) {
      // Feet planted, knees over them; only the hips move.
      const knee = { x: h.x, y: hipY, z: thigh };
      return { h, knee, ankle: { x: knee.x, y: knee.y + shin, z: knee.z }, moving: true };
    }
    if (bendMove && !seated) {
      // Feet planted while the hips shift: the knees take half of it.
      const fx = (k === "r" ? 0.2 : -0.2);
      return { h, knee: { x: fx + hipShiftX * 0.45, y: h.y + thigh, z: 0 }, ankle: { x: fx, y: h.y + thigh + shin, z: 0 }, moving: false };
    }
    const knee = seated ? { x: h.x, y: h.y, z: thigh } : { x: h.x, y: h.y + thigh, z: 0 };
    if (legMove && movingSide(k)) {
      // The knee's interior angle: 90 = shin straight down, 180 = leg straight out in front.
      const e = rad(Math.max(60, Math.min(185, k === "l" && p.armDegLeft !== undefined ? p.armDegLeft : armDeg)) - 90);
      return { h, knee, ankle: { x: knee.x, y: knee.y + Math.cos(e) * shin, z: knee.z + Math.sin(e) * shin }, moving: true };
    }
    const ankle = { x: knee.x, y: knee.y + shin, z: knee.z };
    return { h, knee, ankle, moving: false };
  });

  // Segments to draw, sorted far to near.
  type Part = "torso" | "shoulders" | "hips" | "thigh" | "shin" | "upper" | "fore" | "chair";
  type Seg = { a: P3; b: P3; w: number; style: "body" | "move" | "chair"; part: Part };
  const segs: Seg[] = [];
  const mid = (a: P3, b: P3): P3 => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2 });
  if (seated || standMove || p.chairIn !== undefined) {
    // Standing, the seat is at knee height; pulled in from the side (her left, the screen's right in the mirror).
    const seatY = seated || standMove ? hipY + 0.08 : hipY + thigh + 0.08;
    const cx = seated || standMove ? 0 : -(1 - Math.max(0, Math.min(1, p.chairIn ?? 1))) * 1.8;
    const c = [[-0.35, 0.85], [0.35, 0.85], [0.35, -0.1], [-0.35, -0.1]].map(([x, z]) => ({ x: x + cx, y: seatY, z: z - (seated || standMove ? 0 : 0.6) }));
    for (let i = 0; i < 4; i++) segs.push({ a: c[i], b: c[(i + 1) % 4], w: 0.05, style: "chair", part: "chair" });
    for (const q of c) segs.push({ a: q, b: { ...q, y: seatY + 0.8 }, w: 0.05, style: "chair", part: "chair" });
    const bz = c[3].z;
    segs.push({ a: { x: -0.35 + cx, y: seatY, z: bz }, b: { x: -0.35 + cx, y: seatY - 1.0, z: bz - 0.05 }, w: 0.05, style: "chair", part: "chair" });
    segs.push({ a: { x: 0.35 + cx, y: seatY, z: bz }, b: { x: 0.35 + cx, y: seatY - 1.0, z: bz - 0.05 }, w: 0.05, style: "chair", part: "chair" });
    segs.push({ a: { x: -0.35 + cx, y: seatY - 1.0, z: bz - 0.05 }, b: { x: 0.35 + cx, y: seatY - 1.0, z: bz - 0.05 }, w: 0.05, style: "chair", part: "chair" });
  }
  segs.push({ a: mid(sh.r, sh.l), b: mid(hip.r, hip.l), w: 0.5, style: "body", part: "torso" });   // torso
  segs.push({ a: sh.r, b: sh.l, w: 0.14, style: "body", part: "shoulders" });
  segs.push({ a: hip.r, b: hip.l, w: 0.14, style: "body", part: "hips" });
  for (const L of legs) {
    segs.push({ a: L.h, b: L.knee, w: 0.17, style: standMove || (raiseMove && L.moving) ? "move" : "body", part: "thigh" });
    segs.push({ a: L.knee, b: L.ankle, w: 0.15, style: (legMove || raiseMove) && L.moving ? "move" : "body", part: "shin" });
  }
  for (const a of arms) {
    const s = sh[a.k];
    segs.push({ a: s, b: a.el, w: 0.14, style: a.moving ? "move" : "body", part: "upper" });
    segs.push({ a: a.el, b: a.wr, w: 0.12, style: a.moving ? "move" : "body", part: "fore" });
  }

  // Centre the figure (body and chair, raised arm included) between the
  // title and the caption.
  {
    // A chair still being pulled in (standing) isn't framed: she stays put while it slides in.
    const framed = seated || standMove ? segs : segs.filter((sg) => sg.part !== "chair");
    const pts = framed.flatMap((sg) => [project(sg.a), project(sg.b)]).concat([project({ ...head, y: head.y - 0.3 })]);
    // Sit to stand: frame the standing figure too, so the guide doesn't jump as it rises.
    // Waving: frame the whole wave both ways, so she doesn't slide about as her arm moves.
    if (bendMove) pts.push(project({ x: 1.5, y: -0.75, z: 0 }), project({ x: -1.5, y: -0.75, z: 0 }));
    // The celebration: frame the arms up and the hop too, so she doesn't slide about or leave the card.
    if (p.cheer) pts.push(project({ x: 1.15, y: -0.95, z: 0 }), project({ x: -1.15, y: -0.95, z: 0 }));
    if (p.point !== undefined) pts.push(project({ x: 1.65, y: -0.3, z: 0 }), project({ x: -1.65, y: -0.3, z: 0 }));
    if (p.wave) pts.push(project({ x: 1.3, y: -0.3, z: 0 }), project({ x: -1.3, y: -0.3, z: 0 }));
    if (standMove) pts.push(project({ x: 0, y: 0.15 - 0.75 - 0.3, z: 0.75 }), project({ x: 0, y: hipY + shin + 0.1, z: 0 }));
    if (p.closeUp) {
      // Waist up: frame only what is above the hips (the legs run off the bottom of the card).
      const hy = project(hip.r).y + 0.25 * u;
      for (let i = pts.length - 1; i >= 0; i--) if (pts[i].y > hy) pts.splice(i, 1);
    }
    const minX = Math.min(...pts.map((q) => q.x)), maxX = Math.max(...pts.map((q) => q.x));
    const minY = Math.min(...pts.map((q) => q.y)), maxY = Math.max(...pts.map((q) => q.y));
    const areaTop = y0 + (full ? titlePx * 2.4 : 26), areaBottom = y0 + ch - (full ? captionPx * 2.2 : 26);
    oy = (areaTop + areaBottom) / 2 - (minY + maxY) / 2;
    // The celebration's hop (not from a chair): the whole figure lifts, after framing so the frame stays put.
    if (p.cheer && p.cheer.hop > 0 && !seated) oy -= p.cheer.hop * 0.2 * u;
    ox = (x0 + cw / 2) - (minX + maxX) / 2;
  }

  ctx.save();
  // Card (in the panel: the panel's own colour, no border).
  ctx.fillStyle = full ? "#141A2E" : "rgba(10,14,30,0.8)";
  ctx.strokeStyle = "rgba(255,255,255,0.18)";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  (ctx as any).roundRect ? (ctx as any).roundRect(x0, y0, cw, ch, 12) : ctx.rect(x0, y0, cw, ch);
  ctx.fill();
  if (!full) ctx.stroke();
  ctx.save();
  ctx.beginPath(); ctx.rect(x0, y0, cw, ch); ctx.clip();
  ctx.fillStyle = "rgba(255,255,255,0.75)";
  ctx.font = `700 ${titlePx}px Inter, system-ui, sans-serif`;
  ctx.textAlign = "left";
  ctx.fillText(p.title ?? "YOUR GUIDE", x0 + (full ? titlePx * 1.2 : 10), y0 + (full ? titlePx * 1.8 : 18));

  // Target: dashed line from the moving shoulder at the target angle (forward, or out to the side).
  const reached = standMove ? up >= 0.98
    : Math.min(armDeg, side === "both" && p.armDegLeft !== undefined ? p.armDegLeft : armDeg) >= targetDeg - 1;
  // Side bend: the line runs up from the hips at the target tilt.
  if (bendMove && p.showTargetLine !== false) {
    const a = rad(targetDeg) * (side === "left" ? -1 : 1), len = 1.75;
    const hc = { x: 0, y: hipY, z: 0 };
    const ph = project(hc), pt = project({ x: Math.sin(a) * len, y: hipY - Math.cos(a) * len, z: 0 });
    ctx.setLineDash([u * 0.12, u * 0.1]);
    ctx.strokeStyle = col(0.8);
    ctx.lineWidth = Math.max(1.5, u * 0.05);
    ctx.beginPath(); ctx.moveTo(ph.x, ph.y); ctx.lineTo(pt.x, pt.y); ctx.stroke();
    ctx.setLineDash([]);
  }
  // Knee: the line runs from the knee along where the shin should point.
  for (const L of legs.filter((x) => legMove && x.moving && p.showTargetLine !== false)) {
    const e = rad(targetDeg - 90), len = shin * 1.15;
    const pk = project(L.knee), pt = project({ x: L.knee.x, y: L.knee.y + Math.cos(e) * len, z: L.knee.z + Math.sin(e) * len });
    ctx.setLineDash([u * 0.12, u * 0.1]);
    ctx.strokeStyle = col(0.8);
    ctx.lineWidth = Math.max(1.5, u * 0.05);
    ctx.beginPath(); ctx.moveTo(pk.x, pk.y); ctx.lineTo(pt.x, pt.y); ctx.stroke();
    ctx.setLineDash([]);
  }
  for (const a of arms.filter((x) => x.moving && p.showTargetLine !== false)) {
    // v0.158.0: a curl's line runs from the elbow along where the forearm should point.
    const s = curlMove ? a.el : sh[a.k];
    const fe = rad(4 + targetDeg);
    const d = curlMove ? { x: 0, y: Math.cos(fe), z: Math.sin(fe) } : dir(s, rad(targetDeg), sideways);
    const len = curlMove ? fore * 1.15 : (upper + fore) * 1.08;
    const tgt = { x: s.x + d.x * len, y: s.y + d.y * len, z: s.z + d.z * len };
    const ps = project(s), pt = project(tgt);
    ctx.setLineDash([u * 0.12, u * 0.1]);
    ctx.strokeStyle = col(0.8);
    ctx.lineWidth = Math.max(1.5, u * 0.05);
    ctx.beginPath(); ctx.moveTo(ps.x, ps.y); ctx.lineTo(pt.x, pt.y); ctx.stroke();
    ctx.setLineDash([]);
  }

  // Body, far to near.
  const drawn = segs
    .map((sg) => ({ sg, d: (project(sg.a).depth + project(sg.b).depth) / 2 }))
    .sort((m, n) => m.d - n.d);
  const headP = project(head);
  let headDrawn = false;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  const who = p.character ?? "woman";
  if (who !== "stick") {
    drawPerson(LOOKS[who]);
    // The celebration's confetti, falling over the card (v0.30.0). Fixed pieces, moved by the cheer's time.
    if (p.cheer && p.cheer.t !== undefined) {
      const colors = ["#FFD166", "#06D6A0", "#EF476F", "#118AB2", "#C77DFF", "#FF9F1C"];
      for (let i = 0; i < 34; i++) {
        const sx = ((i * 73) % 100) / 100, sp = 0.55 + ((i * 37) % 50) / 100, ph = ((i * 53) % 100) / 100;
        const y = y0 + ((ph + p.cheer.t * sp * 1.6) % 1.1) * ch - 0.05 * ch;
        const x = x0 + sx * cw + Math.sin(p.cheer.t * 9 + i) * 10;
        ctx.save(); ctx.translate(x, y); ctx.rotate(p.cheer.t * 8 + i);
        ctx.fillStyle = colors[i % colors.length]; ctx.globalAlpha = Math.min(1, 6 * (1 - p.cheer.t));
        ctx.fillRect(-u * 0.05, -u * 0.025, u * 0.1, u * 0.05);
        ctx.restore();
      }
    }
    ctx.restore();
    ctx.fillStyle = "rgba(255,255,255,0.95)";
    ctx.font = `${full ? 800 : 600} ${captionPx}px Inter, system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.fillText(caption, x0 + cw / 2, y0 + ch - (full ? captionPx * 0.8 : 10), cw - 20);
    ctx.restore();
    return;
  }
  for (const { sg, d } of drawn) {
    if (!headDrawn && d > headP.depth) {
      drawHead(); headDrawn = true;
    }
    const a = project(sg.a), b = project(sg.b);
    const far = d < -0.1;
    ctx.strokeStyle =
      sg.style === "chair" ? "rgba(235,240,255,0.22)"
      : sg.style === "move" ? (reached ? "rgba(63,185,80,1)" : col(1))
      : far ? "rgba(200,210,235,0.55)" : "rgba(235,240,255,0.92)";
    ctx.lineWidth = Math.max(1.5, sg.w * u);
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
  }
  if (!headDrawn) drawHead();

  // ── The character: a body with clothes on the same skeleton, far to near ───────────
  function drawPerson(look: (typeof LOOKS)[keyof typeof LOOKS]) {
    const hl = reached ? "rgba(63,185,80,0.9)" : col(0.85);   // glow round the moving limb
    // A tapered limb from a to b (widths in torso lengths), with round ends.
    const limb = (a3: P3, b3: P3, wa: number, wb: number, fill: string, glow: boolean) => {
      const a = project(a3), b = project(b3);
      const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len, ny = dx / len, ra = (wa * u) / 2, rb = (wb * u) / 2;
      const path = () => {
        ctx.beginPath();
        ctx.moveTo(a.x + nx * ra, a.y + ny * ra); ctx.lineTo(b.x + nx * rb, b.y + ny * rb);
        ctx.arc(b.x, b.y, rb, Math.atan2(ny, nx), Math.atan2(ny, nx) + Math.PI, true);
        ctx.lineTo(a.x - nx * ra, a.y - ny * ra);
        ctx.arc(a.x, a.y, ra, Math.atan2(-ny, -nx), Math.atan2(-ny, -nx) + Math.PI, true);
        ctx.closePath();
      };
      if (glow) { path(); ctx.strokeStyle = hl; ctx.lineWidth = Math.max(3, u * 0.09); ctx.stroke(); }
      path(); ctx.fillStyle = fill; ctx.fill();
    };
    const facing = Math.abs(Math.cos(yaw));                     // 1 facing / back, 0 side on
    const width = (front: number, side: number) => side + (front - side) * facing;
    type Item = { d: number; draw: () => void };
    const items: Item[] = [];
    const depthOf = (...q: P3[]) => q.reduce((t, x) => t + project(x).depth, 0) / q.length;
    // Chair behind everything near it.
    for (const sg of segs.filter((x) => x.part === "chair")) {
      items.push({ d: depthOf(sg.a, sg.b) - 0.2, draw: () => {
        const a = project(sg.a), b = project(sg.b);
        ctx.strokeStyle = "rgba(235,240,255,0.22)"; ctx.lineWidth = Math.max(1.5, 0.05 * u);
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      } });
    }
    // Legs: thigh and shin in the trousers / leggings, a shoe.
    for (const L of legs) {
      const far = depthOf(L.h, L.ankle) < depthOf(hip.r, hip.l) - 0.05;
      const cloth = far ? look.legsShade : look.legs;
      const moveLeg = ((legMove || raiseMove) && L.moving) || standMove;
      items.push({ d: depthOf(L.h, L.knee), draw: () => limb(L.h, L.knee, 0.27, 0.2, cloth, standMove) });
      items.push({ d: depthOf(L.knee, L.ankle), draw: () => {
        limb(L.knee, L.ankle, 0.2, 0.14, cloth, moveLeg && !standMove);
        // The foot points forward from the ankle (along the shin's forward direction when the leg is straight out).
        const toe = ("toe" in L && L.toe) ? L.toe : { x: L.ankle.x, y: L.ankle.y + 0.04, z: L.ankle.z + 0.24 };
        limb(L.ankle, toe, 0.13, 0.11, look.shoe, false);
      } });
    }
    // Torso: shoulders to hips, shaped (shoulders, waist, hips), in the top.
    {
      // (From the skeleton the waist is the spine's middle, bowed in a side bend, so the torso curves.)
      const sM = mid(sh.r, sh.l), hM = mid(hip.r, hip.l), wM = skel ? skel.waist : mid(sM, hM);
      items.push({ d: depthOf(sM, hM), draw: () => {
        if (bendMove && !skel) {
          // The curved trunk: both edges sampled along the spine, widths from hips to waist to shoulders.
          const L = hipY - shY, N = 14;
          const half = (t: number) => {
            const e = (x: number) => 0.5 - 0.5 * Math.cos(Math.PI * x);
            return (t < 0.5 ? look.hips + (look.waist - look.hips) * e(t / 0.5) : look.waist + (look.shoulders - look.waist) * e((t - 0.5) / 0.5)) / 2;
          };
          const right: { x: number; y: number }[] = [], left: { x: number; y: number }[] = [];
          for (let i = 0; i <= N; i++) {
            const t = i / N;
            right.push(project(onSpine(half(t), t * L)));
            left.push(project(onSpine(-half(t), t * L)));
          }
          ctx.beginPath();
          ctx.moveTo(right[0].x, right[0].y);
          for (const q of right) ctx.lineTo(q.x, q.y);
          for (const q of left.reverse()) ctx.lineTo(q.x, q.y);
          ctx.closePath();
          ctx.fillStyle = look.top; ctx.fill();
          for (const k of ["r", "l"] as const) {
            const q = project(sh[k]); ctx.beginPath(); ctx.arc(q.x, q.y, (0.17 * u), 0, Math.PI * 2); ctx.fillStyle = look.top; ctx.fill();
          }
          // The neck follows the curve up to the head.
          limb(sM, onSpine(0, L + 0.22, 0.02), 0.17, 0.15, look.skin, false);
          return;
        }
        if (skel) {
          // v0.163.0: the torso follows the spine's curve (pelvis to neck): a smooth line through its points, each edge
          // out along the curve's own normal, widths hips to waist to shoulders.
          const P = skel.spine.map(project), n = P.length - 1, M = 20;
          const at = (t: number) => {
            const f = Math.min(n - 1e-9, Math.max(0, t * n)), i = Math.floor(f), v = f - i;
            const p0 = P[Math.max(0, i - 1)], p1 = P[i], p2 = P[i + 1], p3 = P[Math.min(n, i + 2)];
            const c = (a: number, b: number, c2: number, d: number) =>
              0.5 * (2 * b + (-a + c2) * v + (2 * a - 5 * b + 4 * c2 - d) * v * v + (-a + 3 * b - 3 * c2 + d) * v * v * v);
            return { x: c(p0.x, p1.x, p2.x, p3.x), y: c(p0.y, p1.y, p2.y, p3.y) };
          };
          const e = (x: number) => 0.5 - 0.5 * Math.cos(Math.PI * x);
          const half = (t: number) => (width(t < 0.5 ? look.hips + (look.waist - look.hips) * e(t / 0.5)
            : look.waist + (look.shoulders - look.waist) * e((t - 0.5) / 0.5), 0.36) * u) / 2;
          const right: { x: number; y: number }[] = [], left: { x: number; y: number }[] = [];
          for (let i = 0; i <= M; i++) {
            const t = i / M, q = at(t), a2 = at(Math.max(0, t - 0.02)), b2 = at(Math.min(1, t + 0.02));
            const tx = b2.x - a2.x, ty = b2.y - a2.y, l = Math.hypot(tx, ty) || 1, h = half(t);
            right.push({ x: q.x - (ty / l) * h, y: q.y + (tx / l) * h });
            left.push({ x: q.x + (ty / l) * h, y: q.y - (tx / l) * h });
          }
          ctx.beginPath();
          ctx.moveTo(right[0].x, right[0].y);
          for (const q of right) ctx.lineTo(q.x, q.y);
          for (const q of left.reverse()) ctx.lineTo(q.x, q.y);
          ctx.closePath();
          ctx.fillStyle = look.top; ctx.fill();
          for (const k of ["r", "l"] as const) {
            const q = project(sh[k]); ctx.beginPath(); ctx.arc(q.x, q.y, (0.17 * u), 0, Math.PI * 2); ctx.fillStyle = look.top; ctx.fill();
          }
          // The neck carries on the curve's last direction, up to the head.
          limb(sM, { x: sM.x + (skel.head.x - sM.x) * 0.55, y: sM.y + (skel.head.y - sM.y) * 0.55, z: sM.z + 0.02 }, 0.17, 0.15, look.skin, false);
          return;
        }
        const sP = project(sM), wP = project(wM), hP = project(hM);
        const dx = hP.x - sP.x, dy = hP.y - sP.y, len = Math.hypot(dx, dy) || 1;
        const nx = -dy / len, ny = dx / len;
        const w = (k: number) => (width(k, 0.36) * u) / 2;
        const pts = [[sP, w(look.shoulders)], [wP, w(look.waist)], [hP, w(look.hips)]] as const;
        ctx.beginPath();
        ctx.moveTo(pts[0][0].x + nx * pts[0][1], pts[0][0].y + ny * pts[0][1]);
        ctx.quadraticCurveTo(pts[1][0].x + nx * pts[1][1], pts[1][0].y + ny * pts[1][1], pts[2][0].x + nx * pts[2][1], pts[2][0].y + ny * pts[2][1]);
        ctx.lineTo(pts[2][0].x - nx * pts[2][1], pts[2][0].y - ny * pts[2][1]);
        ctx.quadraticCurveTo(pts[1][0].x - nx * pts[1][1], pts[1][0].y - ny * pts[1][1], pts[0][0].x - nx * pts[0][1], pts[0][0].y - ny * pts[0][1]);
        ctx.closePath();
        ctx.fillStyle = look.top; ctx.fill();
        // Shoulders rounded off.
        for (const k of ["r", "l"] as const) {
          const q = project(sh[k]); ctx.beginPath(); ctx.arc(q.x, q.y, (0.17 * u), 0, Math.PI * 2); ctx.fillStyle = look.top; ctx.fill();
        }
        // Neck.
        limb(sM, { x: sM.x, y: sM.y - 0.22, z: sM.z + 0.02 }, 0.17, 0.15, look.skin, false);
      } });
    }
    // Arms: upper arm (sleeve or skin), forearm and hand.
    for (const a of arms) {
      const s3 = sh[a.k];
      const far = depthOf(s3, a.wr) < depthOf(sh.r, sh.l) - 0.05;
      const skin = far ? look.skinShade : look.skin;
      const sleeve = far ? look.topShade : look.top;
      items.push({ d: depthOf(s3, a.el) + 0.01, draw: () => {
        limb(s3, a.el, 0.18, 0.14, look.sleeve ? sleeve : skin, a.moving);
        if (look.sleeve) limb(s3, mid(s3, a.el), 0.2, 0.18, sleeve, false);
      } });
      items.push({ d: depthOf(a.el, a.wr) + 0.01, draw: () => {
        limb(a.el, a.wr, 0.14, 0.11, skin, a.moving);
        const hp = project(a.wr); ctx.beginPath(); ctx.arc(hp.x, hp.y, 0.085 * u, 0, Math.PI * 2); ctx.fillStyle = skin; ctx.fill();
      } });
    }
    // Head: face, hair, and eyes when it looks your way.
    items.push({ d: headP.depth, draw: () => {
      const r = u * 0.26;
      // The face turns with the body, plus a head shake ("no, no", v0.30.0).
      const hy = yaw + rad(25 * Math.max(-1, Math.min(1, p.headShake ?? 0)));
      const fx = Math.sin(hy) * u, fz = Math.cos(hy);   // screen direction of the face, and how much it faces you
      const back = { x: headP.x - Math.sign(fx || 1) * Math.min(1, Math.abs(fx) / u) * r * 0.75, y: headP.y };
      // Hair behind (the bun, at the back of the head).
      if (look.bun) {
        const f = Math.max(0, fz);
        // The bun: at the back of the head side on, on top when she faces you.
        ctx.beginPath(); ctx.arc(back.x, headP.y - r * (0.55 + 0.45 * f), r * 0.42, 0, Math.PI * 2); ctx.fillStyle = look.hair; ctx.fill();
        // Hair framing the face when she faces you (to the jaw).
        if (f > 0.3) {
          // Round the top and sides of the head, then down each side to the shoulders (never under the chin).
          ctx.save(); ctx.beginPath(); ctx.rect(headP.x - r * 2, headP.y - r * 2, r * 4, r * 2.2); ctx.clip();
          ctx.beginPath(); ctx.ellipse(headP.x, headP.y + r * 0.05, r * 1.2, r * 1.1, 0, 0, Math.PI * 2); ctx.fill();
          ctx.restore();
          for (const sg of [-1, 1]) { ctx.beginPath(); ctx.ellipse(headP.x + sg * r * 0.98, headP.y + r * 0.55, r * 0.26 * f, r * 0.8, 0, 0, Math.PI * 2); ctx.fill(); }
        }
      }
      ctx.beginPath(); ctx.arc(headP.x, headP.y, r, 0, Math.PI * 2); ctx.fillStyle = look.skin; ctx.fill();
      // Hair cap over the top and back of the head.
      ctx.save(); ctx.beginPath(); ctx.arc(headP.x, headP.y, r * 1.02, 0, Math.PI * 2); ctx.clip();
      ctx.fillStyle = look.hair;
      const shift = Math.max(-1, Math.min(1, fx / u)) * r * 0.55;
      // Facing you, the hairline sits higher so the eyes show.
      const capY = (look.bun ? 0.55 : 0.6) + 0.22 * Math.max(0, fz), capR = 0.75 - 0.2 * Math.max(0, fz);
      ctx.beginPath(); ctx.ellipse(headP.x - shift, headP.y - r * capY, r * 1.15, r * capR, 0, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
      // Eyes and a smile when the face is towards you; a nose bump from the side.
      const ex = headP.x + Math.max(-1, Math.min(1, fx / u)) * r * 0.45;
      if (fz > 0.25) {
        ctx.fillStyle = "#2B2B33";
        const spread = r * 0.36 * fz;
        for (const sgn of [-1, 1]) {
          if (p.blink) {
            ctx.strokeStyle = "#2B2B33"; ctx.lineWidth = Math.max(1, r * 0.06);
            ctx.beginPath(); ctx.moveTo(ex + sgn * spread - r * 0.08, headP.y + r * 0.06); ctx.lineTo(ex + sgn * spread + r * 0.08, headP.y + r * 0.06); ctx.stroke();
          } else { ctx.beginPath(); ctx.arc(ex + sgn * spread, headP.y + r * 0.05, r * 0.08, 0, Math.PI * 2); ctx.fill(); }
        }
        const open = Math.max(0, Math.min(1, p.talk ?? 0));
        if (open > 0.05) {
          // Talking: an open mouth.
          ctx.fillStyle = "#7A2E2E";
          ctx.beginPath(); ctx.ellipse(ex, headP.y + r * 0.36, r * 0.17 * fz, r * (0.05 + 0.13 * open), 0, 0, Math.PI * 2); ctx.fill();
        } else {
          ctx.strokeStyle = "#B4574E"; ctx.lineWidth = Math.max(1, r * 0.08);
          ctx.beginPath(); ctx.arc(ex, headP.y + r * 0.3, r * 0.2 * fz, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
        }
      } else {
        const nx2 = headP.x + Math.sign(fx || 1) * r * 0.98;
        ctx.beginPath(); ctx.arc(nx2, headP.y + r * 0.12, r * 0.13, 0, Math.PI * 2); ctx.fillStyle = look.skin; ctx.fill();
        const sx2 = Math.sign(fx || 1);
        if (p.blink) {
          ctx.strokeStyle = "#2B2B33"; ctx.lineWidth = Math.max(1, r * 0.06);
          ctx.beginPath(); ctx.moveTo(headP.x + sx2 * r * 0.47, headP.y); ctx.lineTo(headP.x + sx2 * r * 0.63, headP.y); ctx.stroke();
        } else { ctx.fillStyle = "#2B2B33"; ctx.beginPath(); ctx.arc(headP.x + sx2 * r * 0.55, headP.y, r * 0.08, 0, Math.PI * 2); ctx.fill(); }
        // v0.29.0: seen side on she still talks: the mouth opens at the front of the face.
        const open2 = Math.max(0, Math.min(1, p.talk ?? 0));
        if (open2 > 0.05) {
          ctx.fillStyle = "#7A2E2E";
          ctx.beginPath(); ctx.ellipse(headP.x + sx2 * r * 0.78, headP.y + r * 0.42, r * 0.11, r * (0.03 + 0.1 * open2), 0, 0, Math.PI * 2); ctx.fill();
        }
      }
    } });
    items.sort((m, n) => m.d - n.d).forEach((it) => it.draw());
  }

  function drawHead() {
    ctx.fillStyle = "rgba(235,240,255,0.95)";
    ctx.beginPath(); ctx.arc(headP.x, headP.y, u * 0.27, 0, Math.PI * 2); ctx.fill();
    // A nose, so you can see which way the figure faces.
    const nose = project({ x: 0, y: head.y + 0.02, z: 0.3 });
    ctx.strokeStyle = "rgba(235,240,255,0.95)";
    ctx.lineWidth = Math.max(1.5, u * 0.08);
    ctx.beginPath(); ctx.moveTo(headP.x, headP.y); ctx.lineTo(nose.x, nose.y); ctx.stroke();
  }
  ctx.restore();

  // Caption.
  ctx.fillStyle = "rgba(255,255,255,0.95)";
  ctx.font = `${full ? 800 : 600} ${captionPx}px Inter, system-ui, sans-serif`;
  ctx.textAlign = "center";
  ctx.fillText(caption, x0 + cw / 2, y0 + ch - (full ? captionPx * 0.8 : 10), cw - 20);
  ctx.restore();
}
