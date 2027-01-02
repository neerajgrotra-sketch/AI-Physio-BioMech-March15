// ============================================================
// lib/testing/pretendPatient.ts
// ============================================================
// The pretend patient (docs/NEW_EXERCISE.md, step 4): a body that does any movement in the registry, frame by frame,
// so every movement is tested from the day its file is written, before anyone records it. One entry per movement
// (`PRETEND`, a Record over every Movement, so a new movement doesn't build until it has one): the template values it
// is built with, the body at a given value of its measure (degrees for an arm, a knee or a lean; 0..1 for sit to
// stand), where it rests, a good peak and one that stops short, and the other limb doing it instead (for one-side
// exercises). `pretendSet` plays a still start (calibration) and then reps; lib/exercises/movements/checklist.test.ts
// runs every movement through it. Test-only: the app never imports it.
// ============================================================

import { buildPrescription } from "@/lib/sessions/buildSessionPrescription";
import { crossFront, curlBoth, curlSide, kneeRaiseSide, squatSide, frameFromPixels, flexionFront, flexionSide, seatedSide, sideBendFront, standingFront, standingSide, type PixelBody, type Px } from "@/lib/testing/poses";
import { hold, ramp, replay, timeline } from "@/lib/testing/replay";
import { ruleFor, sideOf as slugSide } from "@/lib/exercises/rulebook";
import type { Movement } from "@/lib/exercises/movements/types";
import { crossScore } from "@/lib/exercises/movements/elbowToKnee";
import { extractMovementFeatures } from "@/lib/biomechanics/extractMovementFeatures";
import type { ExercisePrescription } from "@/lib/types/exercise";
import type { PoseFrame } from "@/lib/types/pose";

/** [rom_start, rom_norm, rom_acceptable_min, default_hold_ms], as the templates have them. */
export type TemplateValues = [number, number, number, number];

export type Pretend = {
  /** The template values, for movements whose file has no `templates` (step 5: a file that has them is played with
   *  its own rows, the values the database gets). */
  template?: (slug: string) => TemplateValues;
  /** The template's set-up (camera_position, patient_position), when it matters. */
  setup?: (slug: string) => { cameraPosition?: string; patientPosition?: string };
  rest: number;
  peak: number;
  /** A try that stops short of the target. */
  low: number;
  /** The body at value `v` on the exercise's side; `rep` is the rep's number from 0 (alternating exercises switch). */
  body: (slug: string, v: number, rep: number) => PixelBody;
  /** The other limb doing it instead (one-side exercises), or null when there is no other limb. */
  other: ((slug: string, v: number) => PixelBody) | null;
};

const sideOf = (slug: string): "right" | "left" | "both" => (slug.endsWith("_right") ? "right" : slug.endsWith("_left") ? "left" : "both");
const lerp = (a: Px, b: Px, u: number): Px => ({ x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u });
const blend = (a: PixelBody, b: PixelBody, u: number): PixelBody =>
  Object.fromEntries(Object.keys(a).map((k) => [k, lerp(a[k as keyof PixelBody]!, b[k as keyof PixelBody] ?? a[k as keyof PixelBody]!, u)])) as PixelBody;

/** The elbow-to-knee body whose score reads `v` (found by halving the gap: the score rises with the way up). */
function crossAt(v: number, side: "right" | "left"): PixelBody {
  const read = (u: number) => { const f = extractMovementFeatures(frameFromPixels(crossFront(u, side), 1280, 720, {}));
    return crossScore(side === "right" ? f.rightKneeToLeftElbow : f.leftKneeToRightElbow) ?? 0; };
  let lo = 0, hi = 1.1;
  for (let k = 0; k < 30; k++) { const m = (lo + hi) / 2; if (read(m) < v) lo = m; else hi = m; }
  return crossFront((lo + hi) / 2, side);
}

export const PRETEND: Record<Movement, Pretend> = {
  shoulder_flexion: {
    template: (s) => [0, 160, 110, s.endsWith("bilateral") ? 3000 : 2000],
    // The alternating one (its template row: facing the camera) raises the right arm first, then the left, in turn.
    rest: 5, peak: 140, low: 80,
    body: (s, v, rep) => s.endsWith("alternating") ? flexionFront(v, { side: rep % 2 === 0 ? "right" : "left" }) : flexionSide(v, sideOf(s)),
    other: (s, v) => flexionSide(v, sideOf(s) === "right" ? "left" : "right"),
  },
  shoulder_abduction: {
    template: (s) => [0, 150, s.endsWith("_left") ? 110 : 100, 3000],
    rest: 5, peak: 140, low: 70,
    body: (s, v) => { const d = sideOf(s); return standingFront({ rightArmDeg: d !== "left" ? v : 5, leftArmDeg: d !== "right" ? v : 5 }); },
    other: (s, v) => standingFront(sideOf(s) === "right" ? { leftArmDeg: v, rightArmDeg: 5 } : { rightArmDeg: v, leftArmDeg: 5 }),
  },
  knee_extension: {
    template: () => [90, 0, 30, 3000],
    rest: 90, peak: 175, low: 125,
    body: (s, v) => { const d = sideOf(s); return seatedSide(d !== "left" ? v : 90, d !== "right" ? v : 90); },
    other: (s, v) => (sideOf(s) === "right" ? seatedSide(90, v) : seatedSide(v, 90)),
  },
  standing_side_bend: {
    template: () => [0, 25, 15, 5000],
    rest: 0, peak: 22, low: 12,
    // Positive leans to the patient's left; the alternating one starts on the left and switches each rep.
    body: (s, v, rep) => sideBendFront(s.endsWith("_right") || (s.endsWith("alternating") && rep % 2 === 1) ? -v : v),
    other: (s, v) => sideBendFront(s.endsWith("_right") ? v : -v),
  },
  elbow_flexion: {
    rest: 5, peak: 125, low: 60,
    body: (s, v) => sideOf(s) === "both" ? curlBoth(v) : curlSide(v, sideOf(s) === "left" ? "left" : "right"),
    other: (s, v) => curlSide(v, sideOf(s) === "left" ? "right" : "left"),
  },
  hip_flexion: {
    rest: 3, peak: 90, low: 55,
    body: (s, v) => kneeRaiseSide(v, sideOf(s) === "left" ? "left" : "right"),
    other: (s, v) => kneeRaiseSide(v, sideOf(s) === "left" ? "right" : "left"),
  },
  elbow_to_knee: {
    // The score is about 107 x the way up (crossFront); the alternating one starts on the right and switches each rep.
    rest: 3, peak: 85, low: 38,
    body: (s, v, rep) => crossAt(v, s.endsWith("_left") || (s.endsWith("alternating") && rep % 2 === 1) ? "left" : "right"),
    other: (s, v) => crossAt(v, s.endsWith("_left") ? "right" : "left"),
  },
  mini_squat: {
    rest: 3, peak: 55, low: 35,
    body: (_s, v) => squatSide(v),
    other: null,
  },
  sit_to_stand: {
    template: () => [90, 160, 80, 3000],
    rest: 0, peak: 1, low: 0.25,
    body: (_s, v) => blend(seatedSide(90), standingSide(), Math.max(0, Math.min(1, v))),
    other: null,
  },
};

/** The movement file's template row for this exercise, or null. */
export const templateOf = (slug: string) => {
  const side = slugSide(slug);
  return side ? ruleFor(slug)?.templates?.(side) ?? null : null;
};

export const pretendOf = (slug: string): Pretend => {
  const m = ruleFor(slug)?.movement;
  if (!m) throw new Error(`no movement for ${slug}`);
  return PRETEND[m];
};

/** The exercise as the app builds it from the pretend template values. */
export function pretendPrescription(slug: string, reps = 3): ExercisePrescription {
  const row = templateOf(slug);
  const pp = pretendOf(slug);
  const vals: TemplateValues | null = row ? [row.rom_start_degrees, row.rom_norm_degrees, row.rom_acceptable_min, row.default_hold_ms] : pp.template?.(slug) ?? null;
  if (!vals) throw new Error(`no template values for ${slug}: give its movement file \`templates\` or its PRETEND entry \`template\``);
  const [start, norm, min, holdMs] = vals;
  const setup = row ? { cameraPosition: row.camera_position, patientPosition: row.patient_position } : pp.setup?.(slug) ?? {};
  const p = buildPrescription(slug, slug, reps, holdMs, row?.coaching_strings ?? {}, start, norm, min, null, null, setup);
  if (!p) throw new Error(`no prescription for ${slug}`);
  return p;
}

/** A still start long enough for calibration, then `reps` reps to `peak` held `holdMs` (default: the exercise's hold
 *  and a little), each lowered and rested. `body` swaps the body (the other limb). */
export function pretendSet(slug: string, o: { reps?: number; peak?: number; holdMs?: number; body?: (v: number, rep: number) => PixelBody; p?: ExercisePrescription } = {}): PoseFrame[] {
  const pp = pretendOf(slug);
  const p = o.p ?? pretendPrescription(slug);
  const peak = o.peak ?? pp.peak, rest = pp.rest, h = o.holdMs ?? p.hold.durationMs + 600;
  const body = o.body ?? ((v: number, rep: number) => pp.body(slug, v, rep));
  const frames: PoseFrame[] = [];
  let t0 = 0;
  const push = (pts: Array<{ t: number; v: number }>, rep: number) => {
    for (const { t, v } of pts) frames.push(frameFromPixels(body(v, rep), 1280, 720, { timestamp: t0 + t }));
    t0 += pts.length ? pts[pts.length - 1].t + 1000 / 30 : 0;
  };
  push(timeline([[3500, hold(rest)]]), 0);
  for (let k = 0; k < (o.reps ?? 3); k++)
    push(timeline([[1000, ramp(rest, peak)], [Math.max(1, h), hold(peak)], [1000, ramp(peak, rest)], [1500, hold(rest)]]), k);
  return frames;
}

/** Plays a pretend set through the same steps as the live loop (lib/testing/replay.ts). */
export function pretendPlay(slug: string, o: Parameters<typeof pretendSet>[1] = {}) {
  const p = o.p ?? pretendPrescription(slug, o.reps ?? 3);
  return replay(p, pretendSet(slug, { ...o, p }));
}
