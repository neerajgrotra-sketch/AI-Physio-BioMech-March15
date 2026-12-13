// ============================================================
// lib/vision/look.ts
// ============================================================
// Leena's look (v0.56.0, the owner's decision 2026-12-06: still pictures may go to the AI). The body points can't
// see the room: the chair, the light, the camera's angle, clothes hiding the elbows, a walker out of reach, someone
// else in view. At a few moments Leena sends one small still picture, the face pixelated, to Claude, which answers
// with what it sees and, if something needs fixing, one short line she says. The picture is never stored: only the
// text answer (VISION in the log, a "look" line in What Leena learned). The body points still count every rep.
//
// When she looks (`VisionWatch`): once each station is first placed ("station"); when a scan is poor ("poor_scan");
// when placing has been stuck for `STUCK_MS` with the patient in view ("cant_place", once per station); after
// `MISSES` failed reps in a row in an exercise ("misses", once per exercise). At most `MAX_LOOKS` a session,
// `GAP_MS` apart, one at a time.
// v0.71.0 (the owner: "as part of calibration a picture also taken and given to the AI"): at each arm check's hold
// ("calibration", once per check), and Claude also reports what the arm is doing (`pose`: which arm is up, forward or
// out to the side, the elbow, sitting or standing), kept with the calibration record as a second opinion for the
// physio. It doesn't change the measurement (the answer comes seconds later); a disagreement is shown to the physio.
//
// Pure (no DOM): `faceBox` finds the face to pixelate from the body points, `cleanVerdict` checks Claude's answer,
// `sayFor` picks what Leena says, `lookText` / `noteLine` put it in words. Tested by look.test.ts.
// ============================================================

import type { PoseLandmarksMap } from "@/lib/types/pose";
import { cleanStuck, kindOfKey, movesText, type StuckAnswer } from "@/lib/setup/stuck";

export type LookWhy = "station" | "poor_scan" | "cant_place" | "misses" | "calibration" | "posture" | "stuck";

export const MAX_LOOKS = 8;
export const GAP_MS = 20_000;
/** v0.93.1: looks to tell sitting from standing, a session. */
export const POSTURE_LOOKS = 2;
export const STUCK_MS = 30_000;
export const MISSES = 3;
export const MAX_SAY = 180;
export const MAX_SCENE = 200;
export const IMAGE_WIDTH = 512;

/** Issues Claude may report. Safety ones are said first. */
export const ISSUES = [
  "unsafe_chair",      // a chair on wheels or a swivel chair where they will stand up or lean
  "no_space",          // not enough clear space round them for the movement
  "trip_hazard",       // things on the floor where they will step or stand
  "aid_out_of_reach",  // a walker or cane out of reach when they will stand
  "camera_angle",      // the camera too low, too high or tilted
  "lighting",          // too dark, or bright light behind them
  "clothing",          // loose or baggy clothes hiding the elbows, knees or hips
  "armrests",          // armrests in the way of the movement
  "body_hidden",       // part of the body the exercise needs is hidden (behind a chair, a table, off the picture)
  "other_person",      // someone else in view
  "pet",               // a pet in view
  "other",
] as const;
export type IssueKind = (typeof ISSUES)[number];
export const SAFETY: IssueKind[] = ["unsafe_chair", "no_space", "trip_hazard", "aid_out_of_reach"];

export type Issue = { kind: IssueKind; detail: string };

/**
 * v0.67.0 (the owner: "a Claude AI analysis of the patient's space and surroundings, stored as part of the session
 * summary … to see how the AI sees the patient and surroundings; we can learn a lot from it"): the set-up as Claude
 * sees it, for the physio. Each field is a fixed choice (so looks can be compared and counted across sessions), plus
 * a few sentences of notes. Never the person's appearance or identity; no diagnosis.
 */
export const SPACE_CHOICES = {
  room: ["living_room", "bedroom", "kitchen", "office", "clinic", "hallway", "outdoors", "other", "unclear"],
  seating: ["fixed_chair", "chair_with_arms", "office_chair_wheels", "swivel_chair", "sofa", "armchair", "stool", "bed", "wheelchair", "standing", "none", "unclear"],
  clear_space: ["plenty", "enough", "tight", "very_tight", "unclear"],
  floor: ["clear", "some_clutter", "trip_hazards", "unclear"],
  lighting: ["good", "dim", "backlit", "uneven", "unclear"],
  camera_height: ["good", "too_low", "too_high", "unclear"],
  camera_distance: ["good", "too_close", "too_far", "unclear"],
  camera_tilt: ["level", "tilted", "unclear"],
  body_in_view: ["full", "upper_body", "partial", "unclear"],
  clothing: ["fitted", "loose", "very_loose", "unclear"],
} as const;
export type SpaceField = keyof typeof SPACE_CHOICES;
export type Space = { [K in SpaceField]: (typeof SPACE_CHOICES)[K][number] } & {
  aids_seen: string[];     // walker, cane, crutches, wheelchair, grab rail… as seen, a word or two each
  others: ("person" | "pet")[];
  notes: string;           // how Leena sees the set-up, for the physio, a few sentences
};
export const AIDS_SEEN = ["walker", "cane", "crutches", "wheelchair", "grab_rail", "table_for_support", "other"] as const;
export const MAX_NOTES = 500;

/** v0.71.0: what the arm is doing in a calibration picture, as Claude sees it. The patient's own left and right. */
export const POSE_CHOICES = {
  arm_up: ["right", "left", "both", "none", "unclear"],
  direction: ["forward", "out_to_side", "between", "unclear"],
  elbow: ["straight", "bent", "unclear"],
  posture: ["seated", "standing", "unclear"],
} as const;
export type PoseField = keyof typeof POSE_CHOICES;
export type Pose = { [K in PoseField]: (typeof POSE_CHOICES)[K][number] } & { notes: string };
export const MAX_POSE_NOTES = 200;

export type Verdict = { ok: boolean; issues: Issue[]; scene: string; say: string | null; space?: Space | null; pose?: Pose | null;
  /** v0.94.0: stuck looks only (lib/setup/stuck.ts). */
  stuck?: StuckAnswer | null };

/** One look, as saved with the session (`session_results.looks`) and shown to the physio. */
export type LookRecord = {
  at: string;              // ISO time
  why: LookWhy;
  station: string | null;
  exercise: string | null;
  ok: boolean;
  scene: string;
  issues: Issue[];
  said: string | null;     // what Leena said because of it (null: nothing)
  space: Space | null;
  /** v0.71.0: calibration looks only. */
  pose?: Pose | null;
  model: string | null;
  ms: number | null;
};

/** What the page sends with the picture: why it looked and what this position needs, in words. */
export type LookAsk = {
  why: LookWhy;
  view: "front" | "side" | "either";
  side?: "left" | "right" | null; // side on: which side faces the camera
  posture: "seated" | "standing" | "either";
  /** v0.96.0: the posture settled with the patient at the start (the set-up's shared reading), if any. */
  chosen?: "seated" | "standing" | null;
  exercises: string[];  // the station's exercises, by name
  standing: boolean;    // any exercise here stands up (sit to stand, standing exercises)
  aids?: string[];      // walker, cane, chair with arms, caregiver
  detail?: string;      // what the numbers show: the placement problem, the scan's advice, the misses
  /** v0.94.0: a stuck look: which kind (its key's prefix). */
  stuckKind?: ReturnType<typeof kindOfKey>;
};

// ---------------------------------------------------------------- when to look

export type LookTrigger = { why: LookWhy; key: string; detail?: string };

export class VisionWatch {
  private n = 0;
  private lastAt = -Infinity;
  private busy = false;
  private seen = new Set<string>();   // `${why}:${key}` looked at already
  private stuckSince: number | null = null;
  private missRun = new Map<string, number>(); // exercise -> failed reps in a row

  constructor(private readonly max = MAX_LOOKS, private readonly gap = GAP_MS) {}

  get count() { return this.n; }
  get inFlight() { return this.busy; }

  private may(t: number, why: LookWhy, key: string): boolean {
    return !this.busy && this.n < this.max && t - this.lastAt >= this.gap && !this.seen.has(`${why}:${key}`);
  }
  private take(t: number, why: LookWhy, key: string, detail?: string): LookTrigger {
    this.seen.add(`${why}:${key}`);
    this.n += 1; this.lastAt = t; this.busy = true;
    return { why, key, detail };
  }
  /** The answer (or its failure) is back. */
  done() { this.busy = false; }

  /** v0.93.1: the stand question can't tell sitting from standing from the legs (out of the picture). Not held back by
   *  the gap between looks; at most `POSTURE_LOOKS` a session. "now", "wait" (another look is in flight) or "never". */
  posture(t: number): { trig: LookTrigger | null; state: "now" | "wait" | "never" } {
    const k = `posture:${this.postureN + 1}`;
    if (this.n >= this.max || this.postureN >= POSTURE_LOOKS) return { trig: null, state: "never" };
    if (this.busy) return { trig: null, state: "wait" };
    this.postureN += 1;
    this.seen.add(k);
    // Not counted in the gap: the station's look (safety, the space) comes moments later, once placed.
    this.n += 1; this.busy = true; void t;
    return { trig: { why: "posture", key: String(this.postureN) }, state: "now" };
  }
  private postureN = 0;

  /** v0.94.0: the set-up is stuck (lib/setup/stuck.ts `StuckWatch` decides when, and limits them). Not held back by
   *  the gap between looks; waits only for a look in flight. Null when one can't be taken now. */
  stuck(t: number, key: string, detail: string): LookTrigger | null {
    if (this.busy || this.n >= this.max + 2 || this.seen.has(`stuck:${key}`)) return null;
    this.seen.add(`stuck:${key}`);
    this.n += 1; this.busy = true; void t;
    return { why: "stuck", key, detail };
  }

  /** A station has just been placed for the first time. */
  placed(t: number, station: string): LookTrigger | null {
    this.stuckSince = null;
    return this.may(t, "station", station) ? this.take(t, "station", station) : null;
  }
  /** v0.71.0: an arm check is at its hold (once per check: `key` names it). */
  calibration(t: number, key: string, detail?: string): LookTrigger | null {
    return this.may(t, "calibration", key) ? this.take(t, "calibration", key, detail) : null;
  }
  /** A scan came out poor. */
  poorScan(t: number, station: string, advice?: string): LookTrigger | null {
    return this.may(t, "poor_scan", station) ? this.take(t, "poor_scan", station, advice) : null;
  }
  /** Every frame while placing: stuck `STUCK_MS` with the patient in view, unplaced. */
  placing(t: number, station: string, present: boolean, placed: boolean, problem?: string): LookTrigger | null {
    if (!present || placed) { this.stuckSince = null; return null; }
    this.stuckSince ??= t;
    if (t - this.stuckSince < STUCK_MS || !this.may(t, "cant_place", station)) return null;
    this.stuckSince = null;
    return this.take(t, "cant_place", station, problem);
  }
  /** A rep was judged: `MISSES` failures in a row in one exercise. */
  rep(t: number, exercise: string, counted: boolean, reasons: string[]): LookTrigger | null {
    const run = counted ? 0 : (this.missRun.get(exercise) ?? 0) + 1;
    this.missRun.set(exercise, run);
    if (run < MISSES || !this.may(t, "misses", exercise)) return null;
    return this.take(t, "misses", exercise, reasons.slice(-MISSES).join(", "));
  }
}

// ---------------------------------------------------------------- the face, pixelated

type Box = { x: number; y: number; w: number; h: number };
const ok = (p?: { x: number; y: number; score?: number }) => !!p && (p.score ?? 1) >= 0.3;

/**
 * The face to pixelate, in picture fractions (0..1), from the body points (the raw camera frame, not mirrored):
 * a square round the head, generous so the hair and chin go too. Without face points, the space above the
 * shoulders. Null when neither can be found: then no picture is sent.
 */
export function faceBox(lm: PoseLandmarksMap, aspect: number): Box | null {
  const ls = lm.left_shoulder, rs = lm.right_shoulder;
  const shoulders = ok(ls) && ok(rs);
  const sw = shoulders ? Math.hypot((ls!.x - rs!.x) * aspect, ls!.y - rs!.y) : 0; // in picture heights
  const face = (["nose", "left_eye", "right_eye", "left_ear", "right_ear"] as const).map((k) => lm[k]).filter(ok) as Array<{ x: number; y: number }>;
  let cx: number, cy: number, r: number;
  if (face.length) {
    cx = face.reduce((s, p) => s + p.x, 0) / face.length;
    cy = face.reduce((s, p) => s + p.y, 0) / face.length;
    const spread = Math.max(...face.map((p) => Math.hypot((p.x - cx) * aspect, p.y - cy)));
    r = Math.max(spread * 2.2, sw * 0.35, 0.06);
  } else if (shoulders) {
    cx = (ls!.x + rs!.x) / 2;
    r = Math.max(sw * 0.45, 0.06);
    cy = (ls!.y + rs!.y) / 2 - r * 1.2;
  } else return null;
  // r is in picture heights: the box is 2r wide, from 1.3r above the face's middle (hair) to 1.1r below (chin).
  const w = (2 * r) / aspect, h = 2.4 * r;
  const x = Math.max(0, cx - w / 2), y = Math.max(0, cy - 1.3 * r);
  return { x, y, w: Math.min(1 - x, w), h: Math.min(1 - y, h) };
}

// ---------------------------------------------------------------- the answer

const clip = (s: unknown, n: number) => (typeof s === "string" ? s.replace(/\s+/g, " ").trim().slice(0, n) : "");
const DEGREES = /\d+\s*(°|degrees?)/i;

/** Claude's tool input, checked: known issue kinds only, short text, no degrees in what she says. */
export function cleanVerdict(v: unknown): Verdict | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const issues: Issue[] = [];
  if (Array.isArray(o.issues)) for (const i of o.issues.slice(0, 6)) {
    const kind = (i as any)?.kind;
    if (!(ISSUES as readonly string[]).includes(kind)) continue;
    if (issues.some((x) => x.kind === kind)) continue;
    issues.push({ kind, detail: clip((i as any).detail, 140) });
  }
  let say: string | null = clip(o.say, MAX_SAY) || null;
  if (say && DEGREES.test(say)) say = null;
  const isOk = typeof o.ok === "boolean" ? o.ok && issues.length === 0 : issues.length === 0;
  const stuck = cleanStuck(o.stuck);
  return { ok: isOk, issues, scene: clip(o.scene, MAX_SCENE), say, space: cleanSpace(o.space), pose: cleanPose(o.pose), ...(stuck ? { stuck } : {}) };
}

/** v0.71.0: the calibration pose, checked: each field one of its choices (else "unclear"). Null if missing. */
export function cleanPose(v: unknown): Pose | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(POSE_CHOICES) as PoseField[]) {
    const allowed = POSE_CHOICES[k] as readonly string[];
    out[k] = typeof o[k] === "string" && allowed.includes(o[k] as string) ? o[k] : "unclear";
  }
  out.notes = clip(o.notes, MAX_POSE_NOTES);
  return out as Pose;
}

/**
 * v0.71.0: does Claude's view of the calibration lift agree with what was asked? null when it can't tell.
 * `side` is the arm asked for, `kind` forward or out to the side.
 */
export function poseAgrees(pose: Pose | null | undefined, side: "right" | "left" | "both", kind: "forward" | "side"): boolean | null {
  if (!pose) return null;
  const arm = pose.arm_up === "unclear" ? null : pose.arm_up === side;
  const dir = pose.direction === "unclear" || pose.direction === "between" ? null
    : pose.direction === (kind === "forward" ? "forward" : "out_to_side");
  const elbow = pose.elbow === "unclear" ? null : pose.elbow === "straight";
  const known = [arm, dir, elbow].filter((x): x is boolean => x !== null);
  return known.length ? known.every(Boolean) : null;
}

/** v0.71.0: the pose in words for the physio and the log. */
export function poseLine(pose: Pose): string {
  const arm = pose.arm_up === "none" ? "no arm up" : pose.arm_up === "unclear" ? "arm unclear" : pose.arm_up === "both" ? "both arms up" : `${pose.arm_up} arm up`;
  return [arm, pose.direction === "unclear" ? "" : choiceWords(pose.direction), pose.elbow === "unclear" ? "" : `elbow ${pose.elbow}`,
    pose.posture === "unclear" ? "" : pose.posture].filter(Boolean).join(", ") + (pose.notes ? `. ${pose.notes}` : "");
}

/** The space description, checked: each field one of its choices (else "unclear"), notes short. Null if missing. */
export function cleanSpace(v: unknown): Space | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(SPACE_CHOICES) as SpaceField[]) {
    const allowed = SPACE_CHOICES[k] as readonly string[];
    out[k] = typeof o[k] === "string" && allowed.includes(o[k] as string) ? o[k] : "unclear";
  }
  out.aids_seen = Array.isArray(o.aids_seen)
    ? Array.from(new Set(o.aids_seen.filter((a): a is string => typeof a === "string" && (AIDS_SEEN as readonly string[]).includes(a)))).slice(0, 6) : [];
  out.others = Array.isArray(o.others) ? Array.from(new Set(o.others.filter((a) => a === "person" || a === "pet"))) : [];
  out.notes = clip(o.notes, MAX_NOTES);
  return out as Space;
}

const LOOK_WHYS: LookWhy[] = ["station", "poor_scan", "cant_place", "misses", "calibration", "posture", "stuck"];
/** The looks saved with a session's results, checked (the browser sends them). */
export function cleanLooks(raw: unknown): LookRecord[] | undefined {
  if (!Array.isArray(raw) || !raw.length) return undefined;
  const out: LookRecord[] = [];
  for (const r of raw.slice(0, MAX_LOOKS * 2)) {
    if (!r || typeof r !== "object") continue;
    const o = r as Record<string, unknown>;
    const at = typeof o.at === "string" && !Number.isNaN(Date.parse(o.at)) ? new Date(o.at).toISOString() : null;
    if (!at || !LOOK_WHYS.includes(o.why as LookWhy)) continue;
    const v = cleanVerdict({ ok: o.ok, issues: o.issues, scene: o.scene, say: null, space: o.space, pose: o.pose });
    if (!v) continue;
    out.push({
      at, why: o.why as LookWhy, station: clip(o.station, 60) || null, exercise: clip(o.exercise, 80) || null,
      ok: v.ok, scene: v.scene, issues: v.issues, said: clip(o.said, MAX_SAY) || null, space: v.space ?? null,
      ...(v.pose ? { pose: v.pose } : {}),
      model: clip(o.model, 60) || null, ms: typeof o.ms === "number" && Number.isFinite(o.ms) ? Math.round(o.ms) : null,
    });
  }
  return out.length ? out : undefined;
}

/** Words for the physio: a choice's id ("office_chair_wheels") as "office chair wheels". */
export const choiceWords = (v: string) => v.replace(/_/g, " ");
/** The choices worth flagging to the physio (amber). */
export const SPACE_WARN = new Set<string>(["office_chair_wheels", "swivel_chair", "tight", "very_tight", "trip_hazards", "dim", "backlit",
  "too_low", "too_high", "too_close", "too_far", "tilted", "partial", "very_loose"]);

/**
 * What Leena says about it, or null: nothing when all is well; otherwise Claude's line, with a safety issue
 * always said (and first). An issue already said this session isn't said again (`said` holds the kinds).
 */
export function sayFor(v: Verdict, said: Set<IssueKind>, posture: "seated" | "standing" | "either" | null = null): string | null {
  if (v.ok) return null;
  const fresh = v.issues.filter((i) => !said.has(i.kind));
  if (!fresh.length) return null;
  for (const i of fresh) said.add(i.kind);
  // v0.63.2 (run A-C6F01AAD): Claude reported a chair on wheels with no line to say, and nothing was said. A safety
  // issue is always said: Claude's line when it names it, else our own words for it.
  const safety = fresh.find((i) => SAFETY.includes(i.kind));
  // v0.96.0 (run A-F7435B4F: the patient had chosen to stand; the look saw a wheeled chair and Claude said "Please sit
  // down on the chair slowly"): sitting or standing is settled before the look, so a line asking for the other posture
  // is never said; our own words for the issue, in their posture, instead.
  const sayOk = v.say && !(posture && contradicts(v.say, posture)) ? v.say : null;
  const own = (k: IssueKind) => (posture === "standing" && STANDING_LINES[k] !== undefined ? STANDING_LINES[k]! : ISSUE_LINES[k]);
  // v0.104.1 (run A-22AEC991: told they could sit or stand, the patient stood; the look then asked them to sit down):
  // where either is fine, no line asking them to change posture is said, whichever way.
  if (sayOk) return safety && !mentions(sayOk, safety.kind) ? `${own(safety.kind)} ${sayOk}` : sayOk;
  const first = safety ?? fresh[0];
  return own(first.kind) || null;
}

/** v0.96.0: a line asking the patient to change the posture they are in (sit down while standing, or stand up). */
export function contradicts(text: string, posture: "seated" | "standing" | "either"): boolean {
  const t = text.toLowerCase();
  if (posture === "either") return contradicts(text, "seated") || contradicts(text, "standing");
  if (posture === "standing") return /\b(sit|sitting) (down|back)\b|\btake a seat\b|\bhave a seat\b|\bsit on (the|your|a) chair\b|\bplease sit\b/.test(t);
  return /\bstand (up|tall)\b|\bget up\b|\bplease stand\b/.test(t);
}

/** v0.96.0: our own words for a standing patient, where the seated ones would be wrong. */
export const STANDING_LINES: Partial<Record<IssueKind, string>> = {
  unsafe_chair: "There's a chair with wheels behind you. If you can, move it out of the way, so it can't roll into you.",
  armrests: "",
};

/** Our own line for each issue, when Claude gave none. */
export const ISSUE_LINES: Record<IssueKind, string> = {
  unsafe_chair: "I can see your chair has wheels or swivels. If you can, use a steady chair without wheels, so it can't roll while you move.",
  no_space: "Please make a little more space around you, so you can move your arms freely.",
  trip_hazard: "Please clear anything on the floor around you, so nothing is in your way.",
  aid_out_of_reach: "Please keep your walker or cane within reach.",
  camera_angle: "Please adjust the camera so it points straight at you, at about chest height.",
  lighting: "It's a little hard to see you. More light in front of you would help.",
  clothing: "Loose clothes hide your joints a little. If you can, wear something more fitted.",
  armrests: "The armrests may get in the way. If you can, use a chair without them.",
  body_hidden: "Part of you is hidden from the camera. Please move so I can see all of you.",
  other_person: "",
  pet: "",
  other: "",
};

const MENTION: Partial<Record<IssueKind, RegExp>> = {
  unsafe_chair: /chair|wheel|roll|swivel/i,
  no_space: /space|room|clear/i,
  trip_hazard: /floor|trip|clear/i,
  aid_out_of_reach: /walker|cane|reach/i,
};
const mentions = (line: string, k: IssueKind) => !MENTION[k] || MENTION[k]!.test(line);

const WHY_WORDS: Record<LookWhy, string> = {
  station: "set-up at a new position",
  poor_scan: "the scan was poor",
  cant_place: "placing was taking a long time",
  misses: "several reps in a row did not count",
  calibration: "the calibration lift, at its hold",
  posture: "to see whether they are sitting or standing",
  stuck: "the set-up is stuck",
};

/** One line for What Leena learned / the log. */
export function noteLine(why: LookWhy, v: Verdict): string {
  const issues = v.issues.length ? ` Issues: ${v.issues.map((i) => i.detail || i.kind.replace(/_/g, " ")).join("; ")}.` : "";
  if ((why === "calibration" || why === "posture") && v.pose) return `Look (${WHY_WORDS[why]}): ${poseLine(v.pose)}.${issues}`.replace(/\.\./g, ".").slice(0, 200);
  return `Look (${WHY_WORDS[why]}): ${v.scene || (v.ok ? "set-up fine" : "see issues")}.${issues}`.replace(/\.\./g, ".").slice(0, 200);
}

/** The text that goes with the picture. */
export function lookText(a: LookAsk): string {
  const view = a.view === "side" ? `side on, ${a.side ? `${a.side} side to the camera` : "either side to the camera"}`
    : a.view === "front" ? "facing the camera" : "facing the camera or side on";
  const lines = [
    `Why I'm looking: ${WHY_WORDS[a.why]}.`,
    `This position: ${view}, ${a.posture === "either" ? "seated or standing" : a.posture}.`,
    `Exercises here: ${a.exercises.slice(0, 8).join(", ") || "unknown"}.`,
    // v0.104.1 (run A-22AEC991): where either is fine, the patient may sit or stand and change at any time.
    a.posture === "either" && !a.chosen ? "They may sit or stand for these exercises, as they like, and may change during the session: never ask them to sit down or to stand up."
      : a.standing ? "They will stand up during these exercises." : "They stay seated for these exercises.",
    // v0.96.0: whether they sit or stand is already settled with them (run A-F7435B4F: told a standing patient to sit).
    a.chosen ? `They have chosen to ${a.chosen === "standing" ? "stand" : "sit"} for these exercises: never ask them to ${a.chosen === "standing" ? "sit down" : "stand up"}. For a chair with wheels, ask them to move it out of the way${a.chosen === "seated" ? " or keep it steady" : ""}.` : "",
    a.aids?.length ? `Aids from their profile: ${a.aids.join(", ")}.` : "",
    a.detail ? `What the measurements show: ${clip(a.detail, 300)}.` : "",
    a.why === "calibration" ? "This picture was taken while the patient holds the calibration lift: fill pose with what the arms are doing." : "",
    a.why === "stuck" && a.stuckKind ? movesText(a.stuckKind) : "",
    a.why === "posture" ? "The body points can't tell whether the patient is sitting or standing (the legs may be out of the picture): fill pose, above all posture (seated or standing; unclear only when you really can't tell). The arms may be doing anything." : "",
    "The picture is the raw camera frame, not mirrored: the patient's left side appears on the right of the picture. Their face is pixelated on purpose.",
  ];
  return lines.filter(Boolean).join("\n");
}
