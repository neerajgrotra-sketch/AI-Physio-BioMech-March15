// ============================================================
// Each exercise's form settings (v0.77.0, the architecture review)
// ============================================================
// How forgiving the form checks are, and each arm's form references from the quick check, used to live in module
// globals (setMaxPlaneDeg, setHoldSlipMs, setForwardRef, setStraightRef, setRestSettleMs) that any part of the
// session could change under an exercise already running, and that the replay had to save and put back. They are
// now carried by the exercise itself (`ExercisePrescription.form`): the session composes them when the exercise
// starts and again when a check learns new references; the interpreter, the rep machine and the 3D form check read
// them from the prescription; the replay sets them from the recording. Pure.
// ============================================================

export type Arm = "right" | "left";
export type ArmRefs = Record<Arm, number | null>;

export type FormSettings = {
  /** A forward raise may drift this far toward the side (0 in front, 90 straight out). */
  maxPlaneDeg: number;
  /** A form slip mid-hold must last this long before the hold pauses. */
  holdSlipMs: number;
  /** Each arm's 3D plane on the quick check's forward lift ("forward" as the camera reads it today). */
  forwardRef: ArmRefs;
  /** Each arm's 3D plane on the quick check's lift out to the side. */
  sideRef: ArmRefs;
  /** Each arm's 3D elbow angle held straight on the quick check. */
  straightRef: ArmRefs;
  /** How fast the other arm's resting place follows it (the isolation check). */
  restSettleMs: number;
  /** v0.78.0: Leena (the AI's ease, a side bend that stops short) may lower the target to no less than this share
   *  (%) of the target in force; 100 = she never lowers it. Coach Lab `easeFloorPct`. */
  easeFloorPct: number;
  /** v0.88.0: when a lift stalls short of the target, Leena may count it at their limit (lib/coaching/struggle.ts).
   *  Off by default, so recordings made before it replay as they ran; the session sets it from the Coach Lab. */
  struggleOn: boolean;
  /** v0.111.0: a side bend's hold runs only while the arm opposite the lean is up and over (lib/exercises/bendArm.ts).
   *  Off by default, so recordings made before it replay as they ran; the session sets it from the Coach Lab. */
  bendArmUp: boolean;
  /** v0.124.0 (run A-C6F01AAD, the owner: "leena did not care if the arm was proper over the head.. it should be a
   *  setting in the exercise"): this exercise's Watch for list has "arm_over": the reaching hand must be over the head
   *  (bendArmOver), not just above the shoulder. Set per exercise by the session from the physio's ticks. */
  bendArmOver?: boolean;
  /** v0.128.0 (run A-E8A38423, the owner: "patient struggle to meet the exercise and leena could not make
   *  adjustments"): how far over the head counts for this patient today, after Leena eased it (lib/exercises/
   *  sideBendFlow.ts `easedOver`); unset is OVER_HEAD. Set during the exercise only, never saved. */
  bendOverMin?: number;
  /** v0.130.0: the clinic's line (Coach Lab `armOverLine`) and how far Leena may ease it (`armOverFloor`); unset:
   *  OVER_HEAD and ARM_FLOOR. Recordings keep them, so a replay judges as the run did. */
  bendOverLine?: number;
  bendOverFloor?: number;
  /** v0.133.0 (the owner: these should be settings): how Leena handles a struggle (lib/coaching/struggle.ts), from the
   *  Coach Lab. Unset: the built-in numbers, so recordings made before replay as they ran. */
  struggleStallMs?: number;
  struggleMaxEases?: number;
  breatherMs?: number;
  struggleFewerAfter?: number;
  struggleMaxFewer?: number;
  struggleMoveOnAfter?: number;
  /** v0.135.0 (run A-A80A615E: side bends counted as arm raises): an arm raise needs the body upright at the target,
   *  shoulders tilted at most this, the body leaning sideways at most that (lib/interpreter/upright.ts). Unset: not
   *  judged (recordings made before). */
  uprightTiltDeg?: number;
  uprightLeanDeg?: number;
  /** v0.166.0 (docs/GRADED_REPS.md, the owner: "It cannot be a yes or no"): graded reps and the live target
   *  (lib/coaching/grade.ts), from the Coach Lab ("Meeting the patient where they are"). Unset: off, so recordings made
   *  before replay as they ran. `grade` holds its numbers (lib/coaching/grade.ts GradeTune; clamped where used). */
  gradeOn?: boolean;
  grade?: Record<string, number | boolean>;
};

/** A grade settings object, keeping only numbers and booleans (clamped by lib/coaching/grade.ts makeGradeTune). */
const gradeOf = (v: unknown): Record<string, number | boolean> | undefined => {
  if (!v || typeof v !== "object") return undefined;
  const out: Record<string, number | boolean> = {};
  for (const [k, x] of Object.entries(v as Record<string, unknown>)) if (typeof x === "boolean" || num(x) !== null) out[k] = x as number | boolean;
  return out;
};

const STRUGGLE_RANGES = {
  struggleStallMs: [2000, 10000], struggleMaxEases: [0, 5], breatherMs: [3000, 60000],
  struggleFewerAfter: [1, 10], struggleMaxFewer: [0, 5], struggleMoveOnAfter: [1, 10],
} as const;
export type StruggleKey = keyof typeof STRUGGLE_RANGES;
export const STRUGGLE_KEYS = Object.keys(STRUGGLE_RANGES) as StruggleKey[];

// 0 = straight in front, 90 = straight out to the side. 75 accepts the slightly outward lift many patients have (was
// 60: the owner's run had holds wavering at 55-75° on genuine forward raises).
export const MAX_PLANE_DEG_FLEXION = 75;
// v0.16.2: the sideways limit moves up by the arm's forward reading above NOMINAL_FORWARD_DEG, by at most
// FORWARD_SHIFT_MAX, so a real side raise still fails.
export const NOMINAL_FORWARD_DEG = 40;
export const FORWARD_SHIFT_MAX = 25;
// A form slip mid-hold must last this long before the hold pauses (run A-57EDFCAD).
export const HOLD_SLIP_GRACE_MS = 1000;
// A straight arm's elbow reads above this (interior angle); a forearm hanging from a lifted elbow reads well under 120.
export const STRAIGHT_ELBOW_DEG = 135;
// v0.16.2: "bent" is more than BENT_BELOW_REF under the arm's straight reading today, never stricter than
// STRAIGHT_ELBOW_DEG and never looser than BENT_FLOOR.
export const BENT_BELOW_REF = 25;
export const BENT_FLOOR = 115;
// Abduction drifting in front (coaching only).
export const ABDUCTION_MIN_PLANE = 45;
export const ABDUCTION_FRONT_MARGIN = 40;
export const REST_SETTLE_MS = 3000;
// v0.78.0: the lowest target Leena may ease to, % of the target (75: the side bends' floor until now).
export const EASE_FLOOR_PCT = 75;

const noRefs = (): ArmRefs => ({ right: null, left: null });

export const DEFAULT_FORM: FormSettings = Object.freeze({
  maxPlaneDeg: MAX_PLANE_DEG_FLEXION,
  holdSlipMs: HOLD_SLIP_GRACE_MS,
  forwardRef: Object.freeze(noRefs()) as ArmRefs,
  sideRef: Object.freeze(noRefs()) as ArmRefs,
  straightRef: Object.freeze(noRefs()) as ArmRefs,
  restSettleMs: REST_SETTLE_MS,
  easeFloorPct: EASE_FLOOR_PCT,
  struggleOn: false,
  bendArmUp: false,
}) as FormSettings;

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const refsOf = (r: unknown): ArmRefs => {
  const o = (r && typeof r === "object" ? r : {}) as Record<string, unknown>;
  return { right: num(o.right), left: num(o.left) };
};

/** A complete, clamped set from any partial one (missing values take the defaults). */
export function makeForm(p: Partial<FormSettings> = {}): FormSettings {
  return {
    maxPlaneDeg: Math.max(30, Math.min(90, num(p.maxPlaneDeg) ?? MAX_PLANE_DEG_FLEXION)),
    holdSlipMs: Math.max(100, num(p.holdSlipMs) ?? HOLD_SLIP_GRACE_MS),
    forwardRef: refsOf(p.forwardRef),
    sideRef: refsOf(p.sideRef),
    straightRef: refsOf(p.straightRef),
    restSettleMs: Math.max(100, num(p.restSettleMs) ?? REST_SETTLE_MS),
    easeFloorPct: Math.max(50, Math.min(100, num(p.easeFloorPct) ?? EASE_FLOOR_PCT)),
    struggleOn: p.struggleOn === true,
    bendArmUp: p.bendArmUp === true,
    bendArmOver: p.bendArmOver === true,
    ...(num(p.bendOverLine) !== null ? { bendOverLine: Math.max(0.2, Math.min(1, num(p.bendOverLine)!)) } : {}),
    ...(num(p.bendOverFloor) !== null ? { bendOverFloor: Math.max(0.2, Math.min(1, num(p.bendOverFloor)!)) } : {}),
    ...Object.fromEntries(STRUGGLE_KEYS.flatMap((k) => {
      const v = num(p[k]);
      if (v === null) return [];
      const [lo, hi] = STRUGGLE_RANGES[k];
      return [[k, Math.max(lo, Math.min(hi, k === "struggleStallMs" || k === "breatherMs" ? v : Math.round(v)))]];
    })),
    ...(num(p.uprightTiltDeg) !== null ? { uprightTiltDeg: Math.max(5, Math.min(60, num(p.uprightTiltDeg)!)) } : {}),
    ...(num(p.uprightLeanDeg) !== null ? { uprightLeanDeg: Math.max(3, Math.min(45, num(p.uprightLeanDeg)!)) } : {}),
    ...(p.gradeOn === true ? { gradeOn: true } : {}),
    ...(gradeOf(p.grade) ? { grade: gradeOf(p.grade) } : {}),
  };
}

/** The settings an exercise runs with: its own, else the defaults. */
export const formOf = (p: { form?: FormSettings | null } | null | undefined): FormSettings => p?.form ?? DEFAULT_FORM;

/** The sideways limit for one arm: the allowance, moved up by its forward reading today. */
export function planeLimit(form: FormSettings, side: Arm): number {
  const ref = form.forwardRef[side];
  const shift = ref === null ? 0 : Math.max(0, Math.min(FORWARD_SHIFT_MAX, ref - NOMINAL_FORWARD_DEG));
  return form.maxPlaneDeg + shift;
}

/** v0.164.1 (run A-38ECBED2, the owner: "when user is doing flexion and they raise their hand very high, why does
 *  coach say no? Users were confused as they thought they can go higher and stretch more"): from this arm height up the
 *  sideways reading means nothing (an arm pointing at the ceiling has no front or side) and jumped to 81-100° on
 *  genuine forward raises at 148-157°, so Leena shook her head ("Bring your arm in front of you") and three high reps
 *  were missed for form. A real side raise is caught on the way up (liftPath.ts), where the two are far apart. */
export const OVERHEAD_DEG = 125;

/** Out to the side at the top: the sideways reading past this arm's limit, judged only below `OVERHEAD_DEG`. */
export function sidewaysAtTop(form: FormSettings, side: Arm, plane: number | null | undefined, elev: number | null | undefined): boolean {
  if (plane === null || plane === undefined) return false;
  if (elev !== null && elev !== undefined && elev >= OVERHEAD_DEG) return false;
  return plane > planeLimit(form, side);
}

/** Under this 3D elbow angle the arm counts as bent. */
export function bentLimit(form: FormSettings, side: Arm): number {
  const ref = form.straightRef[side];
  return ref === null ? STRAIGHT_ELBOW_DEG : Math.max(BENT_FLOOR, Math.min(STRAIGHT_ELBOW_DEG, ref - BENT_BELOW_REF));
}

/** The lowest a target may be eased to under these settings (equal to the target: no lowering). */
export const easeFloorOf = (form: FormSettings, target: number) => target * Math.min(100, form.easeFloorPct) / 100;
export const mayLower = (form: FormSettings) => form.easeFloorPct < 100;

/** Abduction drifting in front: the plane well under this arm's sideways reading, else under ABDUCTION_MIN_PLANE. */
export function inFrontOf(form: FormSettings, side: Arm, plane: number | null): boolean | null {
  if (plane === null) return null;
  const ref = form.sideRef[side];
  const limit = ref === null ? ABDUCTION_MIN_PLANE : Math.min(ABDUCTION_MIN_PLANE + 20, Math.max(25, ref - ABDUCTION_FRONT_MARGIN));
  return plane < limit;
}

// ------------------------------------------------------------
// What a rep was judged against (v0.77.0, the review's item 3)
// ------------------------------------------------------------
// The lines in force when a rep was judged: the start, target and finish (calibration, the resting place, an eased
// target can move them), the hold, and the form limits for the arms it used. Kept on each rep of the saved
// movement timeline, so the physio sees why a rep counted or missed even after the lines moved.

export type RepLines = {
  start: number; target: number; finish: number;
  holdMs: number | null;
  /** Sideways limit per arm used (forward raises), after the forward reference. */
  sideways?: Partial<Record<Arm, number>>;
  /** Bent-elbow limit per arm used (3D, arm raises). */
  bent?: Partial<Record<Arm, number>>;
  slipMs?: number;
};

const r1 = (v: number) => Math.round(v * 10) / 10;

type LinesInput = {
  side: string; startThreshold: number; targetThreshold: number; finishThreshold: number;
  hold: { required: boolean; durationMs: number };
  target: { metric: string };
  form?: FormSettings | null;
};

/** The lines a prescription judges a rep against right now. */
export function repLines(p: LinesInput): RepLines {
  const form = formOf(p);
  const out: RepLines = {
    start: r1(p.startThreshold), target: r1(p.targetThreshold), finish: r1(p.finishThreshold),
    holdMs: p.hold.required ? p.hold.durationMs : null,
  };
  const m = p.target.metric;
  const arm = /ArmElevationDeg$|ShoulderAbductionDeg$/.test(m);
  if (!arm) return out;
  const sides: Arm[] = p.side === "right" ? ["right"] : p.side === "left" ? ["left"] : ["right", "left"];
  if (/ArmElevationDeg$/.test(m)) out.sideways = Object.fromEntries(sides.map((s) => [s, r1(planeLimit(form, s))]));
  out.bent = Object.fromEntries(sides.map((s) => [s, r1(bentLimit(form, s))]));
  if (p.hold.required) out.slipMs = form.holdSlipMs;
  return out;
}

/** The lines in plain words for the physio ("start 38° · target 90° · finish 33° · hold 2 s · sideways ≤ 75°"). */
export function linesWords(l: RepLines, unit = "°"): string {
  const parts = [`start ${Math.round(l.start)}${unit}`, `target ${Math.round(l.target)}${unit}`, `finish ${Math.round(l.finish)}${unit}`];
  if (l.holdMs !== null) parts.push(`hold ${+(l.holdMs / 1000).toFixed(1)} s`);
  const per = (rec: Partial<Record<Arm, number>> | undefined, name: string, sign: string) => {
    if (!rec) return;
    const e = Object.entries(rec) as [Arm, number][];
    if (!e.length) return;
    const same = e.every(([, v]) => Math.round(v) === Math.round(e[0][1]));
    parts.push(same ? `${name} ${sign} ${Math.round(e[0][1])}°` : `${name} ${e.map(([s, v]) => `${s[0].toUpperCase()} ${sign} ${Math.round(v)}°`).join(", ")}`);
  };
  per(l.sideways, "sideways", "≤");
  per(l.bent, "elbow bent", "<");
  return parts.join(" · ");
}

/** A saved rep's lines, checked (anything odd is dropped, never trusted). */
export function cleanLines(v: unknown): RepLines | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const start = num(o.start), target = num(o.target), finish = num(o.finish);
  if (start === null || target === null || finish === null) return null;
  const arms = (x: unknown): Partial<Record<Arm, number>> | undefined => {
    if (!x || typeof x !== "object") return undefined;
    const a = x as Record<string, unknown>;
    const out: Partial<Record<Arm, number>> = {};
    for (const s of ["right", "left"] as const) { const n = num(a[s]); if (n !== null) out[s] = r1(n); }
    return Object.keys(out).length ? out : undefined;
  };
  const out: RepLines = { start: r1(start), target: r1(target), finish: r1(finish), holdMs: num(o.holdMs) };
  const sw = arms(o.sideways), bt = arms(o.bent), sl = num(o.slipMs);
  if (sw) out.sideways = sw;
  if (bt) out.bent = bt;
  if (sl !== null) out.slipMs = sl;
  return out;
}

/** The settings as a recording keeps them, and back (lib/testing/recording.ts `settings`). */
export const settingsOf = (f: FormSettings) => ({
  maxPlaneDeg: f.maxPlaneDeg, holdSlipMs: f.holdSlipMs,
  forwardRef: { ...f.forwardRef }, straightRef: { ...f.straightRef }, sideRef: { ...f.sideRef }, restSettleMs: f.restSettleMs, easeFloorPct: f.easeFloorPct,
  struggleOn: f.struggleOn,
  bendArmUp: f.bendArmUp,
  bendArmOver: f.bendArmOver === true,
  ...(f.bendOverLine !== undefined ? { bendOverLine: f.bendOverLine } : {}),
  ...(f.bendOverFloor !== undefined ? { bendOverFloor: f.bendOverFloor } : {}),
  ...Object.fromEntries(STRUGGLE_KEYS.filter((k) => f[k] !== undefined).map((k) => [k, f[k]])),
  ...(f.uprightTiltDeg !== undefined ? { uprightTiltDeg: f.uprightTiltDeg } : {}),
  ...(f.uprightLeanDeg !== undefined ? { uprightLeanDeg: f.uprightLeanDeg } : {}),
  ...(f.gradeOn ? { gradeOn: true } : {}),
  ...(f.grade ? { grade: { ...f.grade } } : {}),
});
