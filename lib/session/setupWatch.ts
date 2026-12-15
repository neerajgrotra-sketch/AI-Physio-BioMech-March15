// ============================================================
// lib/session/setupWatch.ts
// ============================================================
// Staying calibrated (v0.55.0, the owner: "how does Leena recalibrate when the person leaves the camera, moves closer
// or turns around? She needs to be situationally aware"). What Leena calibrated (each exercise's resting position, and
// the arm checks' form references) was measured on one body, in one place, facing one way. This watches for that to
// change and says what it costs:
//   - "rebase": take the resting position again (3 s at rest, silent; the reps wait meanwhile). The angles themselves
//     don't depend on how far away the patient is, but where the arm rests does change when they sit or stand, or
//     come back and settle differently.
//   - "recheck": do the station's calibration again (the arm checks, briefly, or the scan), with a spoken reason.
//     The arm checks' "forward" and "straight" readings come from BlazePose's 3D estimate, which swings with how the
//     body faces the camera, so a turn, or coming back changed, makes them wrong.
// When (each judged on a steady second and a half of readings, while placed and at rest between reps; the body is
// remembered the same way, at rest, from readings after the calibration):
//   - back after `AWAY_MS` or more out of view: the body compared with the one remembered. The same: rebase. Changed
//     (closer or further by `SIZE_TOL`, turned by `FACING_TOL`, sitting / standing, different proportions, which may be
//     someone else): recheck. Away `LONG_AWAY_MS` or more: recheck (the chair, the light, the camera may have moved).
//   - never away, but changed for `CHANGE_MS`: turned, recheck; moved closer or further, or sat / stood, rebase.
//   - at most `MAX_RECHECKS` rechecks a session; after that a rebase, so a restless patient isn't re-checked forever.
// A short dropout (under `AWAY_MS`) changes nothing: the placement coach already guides them back.
// v0.114.0 (run A-880C2AA6): on an exercise done facing the camera (`front`), turning away from it (`turn` over
// positionCoach's `TURNED_OVER`, steady for `CHANGE_MS` at rest) is "away": said (`TURNED_LINE`) and placed again, with
// no limit, and the body remembered is kept (turning back is no change). Re-checks had only said "you've turned a
// little" and checked the arms again with the patient still turned, then, past the limit, said nothing.
// Pure. Tested by setupWatch.test.ts.
// ============================================================

import { SIDE_ON_BELOW, TURNED_LINE, TURNED_OVER, turnOf } from "@/lib/positioning/positionCoach";

export const AWAY_MS = 8000;
export const LONG_AWAY_MS = 120000;
export const STEADY_MS = 1200;   // readings spanning this long, while placed...
export const WINDOW_MS = 1500;   // ...out of the last this long
export const CHANGE_MS = 2500;   // a change while present must last this long
export const SIZE_TOL = 0.2;     // torso (or shoulders) 20% bigger or smaller: closer or further
export const FACING_TOL = 0.15;  // shoulder width per torso length: turned...
export const FACING_REL = 0.25;  // ...and by this share of it (v0.62.1: the hip points move as an arm goes up)
export const BODY_TOL = 0.2;     // upper arm per torso length: other proportions
export const MAX_RECHECKS = 2;
const MIN_SCORE = 0.5;

type Lm = { x: number; y: number; score?: number } | undefined;
type Frame = { personDetected: boolean; landmarks: Record<string, Lm>; sourceWidth?: number; sourceHeight?: number };

export type BodyReading = {
  /** Shoulders' middle to hips' middle, in picture heights (null without both hips). */
  torso: number | null;
  /** Shoulder to shoulder, in picture heights. */
  shoulderW: number;
  /** Shoulder width per torso length: facing the camera ~0.5-0.8, side on under ~0.45. */
  facing: number | null;
  posture: "seated" | "standing" | null;
  /** Upper arm per torso length (the longer seen), only with the arms down. */
  armShare: number | null;
  /** v0.114.0: how far turned from the camera: the nose off the shoulders' middle, in shoulder widths (positionCoach
   *  `turnOf`; null without the nose). Optional so older readings still compare. */
  turn?: number | null;
};

const ok = (p: Lm) => !!p && (p.score ?? 1) >= MIN_SCORE;

/** One frame's reading of the body (null without both shoulders). Distances in true picture proportions. */
export function readBody(frame: Frame | null | undefined, posture: string | null | undefined, armsDown = false): BodyReading | null {
  if (!frame || !frame.personDetected) return null;
  const L = frame.landmarks;
  const ls = L.left_shoulder, rs = L.right_shoulder;
  if (!ok(ls) || !ok(rs)) return null;
  const ax = frame.sourceWidth && frame.sourceHeight ? frame.sourceWidth / frame.sourceHeight : 16 / 9;
  const d = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot((a.x - b.x) * ax, a.y - b.y);
  const shoulderW = d(ls!, rs!);
  const sm = { x: (ls!.x + rs!.x) / 2, y: (ls!.y + rs!.y) / 2 };
  const lh = L.left_hip, rh = L.right_hip;
  const torso = ok(lh) && ok(rh) ? d(sm, { x: (lh!.x + rh!.x) / 2, y: (lh!.y + rh!.y) / 2 }) : null;
  let armShare: number | null = null;
  if (armsDown && torso) {
    const arms = ([["left_shoulder", "left_elbow"], ["right_shoulder", "right_elbow"]] as const)
      .filter(([s, e]) => ok(L[s]) && ok(L[e])).map(([s, e]) => d(L[s]!, L[e]!) / torso);
    if (arms.length) armShare = Math.max(...arms);
  }
  return {
    torso, shoulderW, facing: torso ? shoulderW / torso : null,
    posture: posture === "seated" || posture === "standing" ? posture : null, armShare,
    turn: turnOf(L, ax, MIN_SCORE),
  };
}

export type ChangeWhy = "back" | "back_long" | "back_changed" | "moved" | "turned" | "posture" | "away";
export type Diff = "closer" | "further" | "turned" | "posture" | "body" | "away";
export type Change = {
  kind: "rebase" | "recheck";
  why: ChangeWhy;
  diffs: Diff[];
  /** What was seen, for the log and the physio. */
  detail: string;
  /** What Leena says (rechecks, and "away"). */
  line: string | null;
  awayMs?: number;
};

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};

function steadyOf(rs: Array<{ t: number; b: BodyReading }>): BodyReading {
  const num = (f: (b: BodyReading) => number | null) => {
    const xs = rs.map((r) => f(r.b)).filter((v): v is number => v !== null);
    return xs.length >= Math.max(3, rs.length / 2) ? median(xs) : null;
  };
  const post = rs.map((r) => r.b.posture).filter((p) => p !== null);
  const seated = post.filter((p) => p === "seated").length;
  const posture = post.length >= rs.length / 2 ? (seated >= post.length * 0.8 ? "seated" : seated <= post.length * 0.2 ? "standing" : null) : null;
  return {
    torso: num((b) => b.torso), shoulderW: num((b) => b.shoulderW) ?? 0, facing: num((b) => b.facing),
    posture, armShare: num((b) => b.armShare), turn: num((b) => b.turn ?? null),
  };
}

/** How the body now differs from the one remembered. */
export function differences(ref: BodyReading, cur: BodyReading, withBody = false): Diff[] {
  const out: Diff[] = [];
  const r = ref.torso && cur.torso ? cur.torso / ref.torso : ref.shoulderW && cur.shoulderW && ref.facing !== null && cur.facing !== null
    && Math.abs(ref.facing - cur.facing) <= FACING_TOL ? cur.shoulderW / ref.shoulderW : null;
  if (r !== null && Math.abs(r - 1) > SIZE_TOL) out.push(r > 1 ? "closer" : "further");
  if (ref.facing !== null && cur.facing !== null && Math.abs(cur.facing - ref.facing) > FACING_TOL
    && Math.abs(cur.facing / ref.facing - 1) > FACING_REL) out.push("turned");
  if (ref.posture && cur.posture && ref.posture !== cur.posture) out.push("posture");
  if (withBody && ref.armShare !== null && cur.armShare !== null && Math.abs(cur.armShare / ref.armShare - 1) > BODY_TOL) out.push("body");
  return out;
}

/** v0.114.0: turned away from the camera (front-facing exercises only; null: the nose not seen). */
export const isAway = (b: BodyReading) => b.turn != null && b.turn > TURNED_OVER
  // Side on (an "either" exercise done side on) the nose is always off the middle: not turned away.
  && (b.facing === null || b.facing >= SIDE_ON_BELOW);

/** The change in a patient's words ("you're closer to the camera", "you're standing now"). */
export function changeWords(diffs: Diff[], posture: BodyReading["posture"]): string {
  const parts: string[] = [];
  if (diffs.includes("closer")) parts.push("you're closer to the camera");
  if (diffs.includes("further")) parts.push("you're further from the camera");
  if (diffs.includes("turned")) parts.push("you've turned a little");
  if (diffs.includes("away")) parts.push("you've turned to one side");
  if (diffs.includes("posture")) parts.push(posture === "standing" ? "you're standing now" : "you're sitting now");
  if (!parts.length) return "things look a little different";
  return parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}

export const RECHECK_LONG_LINE = "It's been a little while, so let's do a quick re-check before we carry on.";
const recheckLine = (diffs: Diff[], posture: BodyReading["posture"]) =>
  diffs.length === 1 && diffs[0] === "body"
    ? "Things look a little different, so let's do a quick re-check before we carry on."
    : `${changeWords(diffs.filter((d) => d !== "body"), posture).replace(/^./, (c) => c.toUpperCase())} since I last checked, so let's do a quick re-check.`;

/** Every line a recheck can open with, to make them ahead. */
export function recheckLines(): string[] {
  const combos: Diff[][] = [["closer"], ["further"], ["turned"], ["posture"], ["body"], ["closer", "turned"], ["further", "turned"]];
  const out = new Set<string>([RECHECK_LONG_LINE, TURNED_LINE]);
  for (const c of combos) for (const p of ["seated", "standing"] as const) out.add(recheckLine(c, p));
  return [...out];
}

export class SetupWatch {
  private ref: BodyReading | null = null;
  private wantRef = false;
  private buf: Array<{ t: number; b: BodyReading }> = [];
  /** v0.102.0 (docs/LEENA.md M1): the last steady body while placed and calm (no rep, no check), kept apart from the
   *  comparison: the first arm check starts as soon as the resting baseline is taken, before `atRest` holds. */
  private calmBuf: Array<{ t: number; b: BodyReading }> = [];
  private lastSteady: BodyReading | null = null;
  private awaySince: number | null = null;
  private returned: { awayMs: number } | null = null;
  private diffSince: number | null = null;
  private diffKey = "";
  rechecks = 0;

  /** The body to compare against from now on (after a calibration): the next steady reading at rest, from readings
   *  taken after this call. v0.62.1 (run A-C6F01AAD): it was taken from the last second and a half, as the arm checked
   *  last came down; the hip points move when an arm is up, so at rest she read "you've turned" and re-checked twice. */
  remember() { this.wantRef = true; this.buf = []; }
  /** Nothing to compare against (a new station, before it is calibrated). */
  forget() { this.ref = null; this.wantRef = false; this.returned = null; this.diffSince = null; }
  /** The body remembered, for the log. */
  remembered(): BodyReading | null { return this.ref; }
  /** The last steady body seen while placed and calm (for the set-up memory), or null. */
  latest(): BodyReading | null { return this.lastSteady; }

  update(o: { t: number; present: boolean; placed: boolean; atRest: boolean; body: BodyReading | null; calm?: boolean;
    /** v0.114.0: the exercise is done facing the camera, so turning away from it is "away". */
    front?: boolean }): Change | null {
    if (o.present && o.placed && o.body && (o.calm ?? o.atRest)) {
      this.calmBuf = [...this.calmBuf, { t: o.t, b: o.body }].filter((r) => o.t - r.t <= WINDOW_MS);
      if (o.t - this.calmBuf[0].t >= STEADY_MS) this.lastSteady = steadyOf(this.calmBuf);
    } else this.calmBuf = [];
    if (!o.present) {
      this.awaySince ??= o.t;
      this.buf = []; this.diffSince = null;
      return null;
    }
    if (this.awaySince !== null) {
      const awayMs = o.t - this.awaySince;
      this.awaySince = null;
      if (awayMs >= AWAY_MS && this.ref) this.returned = { awayMs: Math.max(awayMs, this.returned?.awayMs ?? 0) };
    }
    if (!o.placed || !o.body) { this.buf = []; this.diffSince = null; return null; }
    // Readings only at rest: an arm up moves the hip points (the torso length), and with it the facing.
    if (!o.atRest) { this.buf = []; return null; }
    this.buf = [...this.buf, { t: o.t, b: o.body }].filter((r) => o.t - r.t <= WINDOW_MS);
    if (o.t - this.buf[0].t < STEADY_MS) return null;
    const cur = steadyOf(this.buf);
    if (this.wantRef) { this.ref = cur; this.wantRef = false; this.diffSince = null; return null; }
    if (!this.ref) return null;

    // v0.114.0: turned away from the camera (and the body remembered wasn't): said, and placed again. Back after a
    // dropout, at once; in view, once it has lasted `CHANGE_MS`.
    if (o.front && isAway(cur) && !isAway(this.ref)) {
      const back = this.returned;
      if (!back) {
        if (this.diffKey !== "away" || this.diffSince === null) { this.diffKey = "away"; this.diffSince = o.t; return null; }
        if (o.t - this.diffSince < CHANGE_MS) return null;
      }
      this.returned = null;
      this.diffSince = null; this.diffKey = "";
      return { kind: "rebase", why: "away", diffs: ["away"], line: TURNED_LINE,
        detail: `${back ? `back after ${Math.round(back.awayMs / 1000)} s away; ` : "changed while in view: "}turned away from the camera (nose ${cur.turn!.toFixed(2)} shoulder widths off the middle)` };
    }

    if (this.returned) {
      const { awayMs } = this.returned;
      this.returned = null;
      const diffs = differences(this.ref, cur, true);
      const away = `back after ${Math.round(awayMs / 1000)} s away`;
      const change: Change = awayMs >= LONG_AWAY_MS
        ? { kind: "recheck", why: "back_long", diffs, detail: `${away} (a long time)${diffs.length ? `; ${diffs.join(", ")}` : ""}`, line: RECHECK_LONG_LINE, awayMs }
        : diffs.length
          ? { kind: "recheck", why: "back_changed", diffs, detail: `${away}; changed: ${diffs.join(", ")}`, line: recheckLine(diffs, cur.posture), awayMs }
          : { kind: "rebase", why: "back", diffs, detail: `${away}; the same as before`, line: null, awayMs };
      return this.settle(change, cur);
    }

    const diffs = differences(this.ref, cur);
    const key = diffs.join(",");
    if (!diffs.length) { this.diffSince = null; this.diffKey = ""; return null; }
    if (key !== this.diffKey || this.diffSince === null) { this.diffKey = key; this.diffSince = o.t; return null; }
    if (o.t - this.diffSince < CHANGE_MS) return null;
    const change: Change = diffs.includes("turned")
      ? { kind: "recheck", why: "turned", diffs, detail: `changed while in view: ${diffs.join(", ")}`, line: recheckLine(diffs, cur.posture) }
      : { kind: "rebase", why: diffs.includes("posture") ? "posture" : "moved", diffs, detail: `changed while in view: ${diffs.join(", ")}`, line: null };
    return this.settle(change, cur);
  }

  private settle(c: Change, cur: BodyReading): Change {
    this.ref = cur;
    this.diffSince = null; this.diffKey = "";
    if (c.kind === "recheck") {
      if (this.rechecks >= MAX_RECHECKS) return { ...c, kind: "rebase", line: null, detail: `${c.detail} (re-check limit reached: resting position only)` };
      this.rechecks += 1;
    }
    return c;
  }
}
