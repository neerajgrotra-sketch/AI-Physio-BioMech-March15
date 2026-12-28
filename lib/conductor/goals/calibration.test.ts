import { describe, expect, it } from "vitest";
import type { Frame } from "@/lib/session/scanQuality";
import { COOPERATIVE, simulate, type PatientScript, type SimResult } from "../simulator";
import {
  CLEAR_LINE, FIX_LINES, LIMIT_LINES, MOVE_AGAIN_ARMS_LINE, MOVE_ARMS_LINE, MOVE_LEG_SEATED_LINE, NOT_MOVED_ARMS_LINE,
  SetupCheckGoal, STILL_LINES, type SetupCheckOptions,
} from "./setupCheck";
import { bodyParts, positionSetupFor, setFullBody } from "@/lib/positioning/positionCoach";
import { missingPoints, needLine } from "@/lib/positioning/positioningSpec";

// v0.150.0 (the owner: "simplify it"): the calibration is two steps. 1. Get into position: the whole body, head to
// feet, every measurement point seen, before the screen turns green. 2. One movement ("Raise both arms up high, then
// lower them"), which must stay in the picture: fixed and tried again, up to three times, with no time limit.
type P = { x: number; y: number; score?: number };
const BODY: Record<string, P> = {
  nose: { x: 0.5, y: 0.2 }, left_shoulder: { x: 0.58, y: 0.32 }, right_shoulder: { x: 0.42, y: 0.32 },
  left_elbow: { x: 0.6, y: 0.45 }, right_elbow: { x: 0.4, y: 0.45 }, left_wrist: { x: 0.6, y: 0.56 }, right_wrist: { x: 0.4, y: 0.56 },
  left_hip: { x: 0.55, y: 0.58 }, right_hip: { x: 0.45, y: 0.58 }, left_knee: { x: 0.55, y: 0.74 }, right_knee: { x: 0.45, y: 0.74 },
  left_ankle: { x: 0.55, y: 0.9 }, right_ankle: { x: 0.45, y: 0.9 },
};
const frame = (over: Record<string, Partial<P>> = {}): Frame => ({
  landmarks: Object.fromEntries(Object.entries(BODY).map(([k, p]) => [k, { score: 0.92, ...p, ...over[k] }])),
});
const STILL = frame();
const UP = frame({ left_wrist: { y: 0.08 }, right_wrist: { y: 0.08 }, left_elbow: { y: 0.18 }, right_elbow: { y: 0.18 } });
const UP_CUT = frame({ left_wrist: { y: 0.0 }, right_wrist: { y: 0.0 }, left_elbow: { y: 0.1 }, right_elbow: { y: 0.1 } });
const LIGHT = { brightness: 130, contrast: 50, glare: 0 };
const PATIENT: PatientScript = { ...COOPERATIVE, rest: 95, peak: 95, liftOn: "never" };
const goal = (o: Partial<SetupCheckOptions> = {}) =>
  new SetupCheckGoal({ group: "upper", why: "placed (exercise 1)", lookExpected: true, ...o, tune: { simple: true, retries: 3, ...o.tune } });
const said = (r: SimResult) => r.events.filter((e) => e.event === "started").map((e) => e.text);

const lerp = (a: Frame, b: Frame, k: number): Frame => ({
  landmarks: Object.fromEntries(Object.keys(a!.landmarks).map((key) => {
    const p = a!.landmarks[key]!, q = b!.landmarks[key]!;
    return [key, { x: p.x + (q.x - p.x) * k, y: p.y + (q.y - p.y) * k, score: q.score }];
  })),
});
/** Up and back down when asked; `tops` is the top pose of each try in turn (the last repeats). */
const raiser = (g: SetupCheckGoal, tops: Frame[]) => {
  let from: number | null = null, n = -1;
  return (t: number) => {
    if (g.stage !== "sweep") { from = null; return { frame: STILL, lighting: LIGHT }; }
    if (from === null) { from = t; n++; }
    const top = tops[Math.min(n, tops.length - 1)];
    const dt = t - from;
    const f = dt < 3000 ? STILL : dt < 3600 ? lerp(STILL, top, (dt - 3000) / 600) : dt < 5000 ? top : dt < 5600 ? lerp(top, STILL, (dt - 5000) / 600) : STILL;
    return { frame: f, lighting: LIGHT };
  };
};

describe("calibration step 2: one movement", () => {
  it("in the picture: asks once, then says she can see them clearly; nothing about the room, light or clothing", () => {
    const g = goal();
    expect(g.remark("There's a rug by your chair.")).toBe(false);
    const r = simulate([g], PATIENT, { scan: raiser(g, [UP]) });
    expect(said(r)).toEqual([MOVE_ARMS_LINE, CLEAR_LINE]);
    expect(g.report(r.arm.at(-1)!.t).passed).toBe(true);
  });

  it("hands out of the top: says so, asks again, and passes once they fit", () => {
    const g = goal();
    const r = simulate([g], PATIENT, { scan: raiser(g, [UP_CUT, UP]) });
    expect(said(r)).toEqual([MOVE_ARMS_LINE, FIX_LINES.cut_top, MOVE_AGAIN_ARMS_LINE, CLEAR_LINE]);
    const rep = g.report(r.arm.at(-1)!.t);
    expect(rep.passed).toBe(true);
    expect(rep.problems).toEqual(["cut_top"]);
  });

  it("still cut off after three tries: says plainly what she can't measure, never 'All set', and is not cut short by time", () => {
    const g = goal();
    const r = simulate([g], PATIENT, { scan: raiser(g, [UP_CUT]), maxMs: 180000 });
    const lines = said(r);
    expect(lines).toEqual([MOVE_ARMS_LINE, FIX_LINES.cut_top, MOVE_AGAIN_ARMS_LINE, STILL_LINES.cut_top,
      "One more time: both arms up high, then lower them.", `Still not quite. ${FIX_LINES.cut_top}`, "Last try: both arms up high, then lower them.",
      LIMIT_LINES.cut_top]);
    expect(lines.at(-1)).toBe(LIMIT_LINES.cut_top);
    expect(lines.join(" ")).not.toMatch(/All set|do my best/);
    expect(g.report(r.arm.at(-1)!.t)).toMatchObject({ passed: false, caveats: ["cut_top"], tries: 3, outOfTime: false });
  });

  it("no movement seen: says so and asks again", () => {
    const g = goal({ tune: { retries: 1 } });
    const r = simulate([g], PATIENT, { scan: () => ({ frame: STILL, lighting: LIGHT }), maxMs: 120000 });
    expect(said(r).slice(0, 3)).toEqual([MOVE_ARMS_LINE, NOT_MOVED_ARMS_LINE, MOVE_AGAIN_ARMS_LINE]);
  });

  it("a leg position asks for one leg", () => {
    const g = goal({ group: "lower" });
    const r = simulate([g], PATIENT, { scan: () => ({ frame: STILL, lighting: LIGHT }), maxMs: 20000 });
    expect(said(r)[0]).toBe(MOVE_LEG_SEATED_LINE);
  });

  it("a limb already checked this session: nothing said (the placement checked the body)", () => {
    const g = goal({ tune: { sweep: false } });
    const r = simulate([g], PATIENT, { scan: () => ({ frame: STILL, lighting: LIGHT }), maxMs: 10000 });
    expect(said(r)).toEqual([]);
    expect(g.done()).toBe(true);
  });
});

describe("calibration step 1: the whole body", () => {
  const pr = { id: "shoulder_abduction_left", side: "left", target: { metric: "leftShoulderAbductionDeg" } } as never;
  // v0.159.0 (the owner: "arms need head to hips"): an arm exercise needs the head, hips and the other arm; one that uses
  // the legs still needs the knees and feet.
  it("on, an arm exercise needs the head, hips and the other arm, not the knees and feet", () => {
    setFullBody(true);
    try {
      const s = positionSetupFor(pr);
      expect(s.coverage).toBe("upper_body");
      expect(s.spec?.mustSee).toEqual(["head", "hips", "other_arm"]);
      const noFeet = { personDetected: true, landmarks: { ...frame()!.landmarks, left_ankle: { x: 0.55, y: 0.995, score: 0.9 } } } as never;
      expect(missingPoints(noFeet, s.spec, "left")).toEqual([]);
    } finally { setFullBody(false); }
  });
  it("on, a leg exercise needs the knees and feet as well", () => {
    setFullBody(true);
    try {
      const knee = { id: "knee_extension_left", side: "left", target: { metric: "leftKneeExtensionDeg" } } as never;
      const s = positionSetupFor(knee);
      expect(s.coverage).toBe("full_body");
      expect(s.spec?.mustSee).toEqual(expect.arrayContaining(["head", "hips", "knees", "ankles"]));
      expect(needLine(["ankles"]).say).toMatch(/^I can't see your feet\./);
    } finally { setFullBody(false); }
  });
  it("off, the exercise's own points only", () => {
    expect(positionSetupFor(pr).spec?.mustSee ?? []).toEqual([]);
  });
  it("the on-screen checklist lights each part once seen", () => {
    const f = { personDetected: true, landmarks: { ...frame()!.landmarks, right_ankle: { x: 0.45, y: 0.9, score: 0.2 } } };
    expect(bodyParts(f)).toEqual([
      { label: "Head", seen: true }, { label: "Hands", seen: true }, { label: "Hips", seen: true },
      { label: "Knees", seen: true }, { label: "Feet", seen: false },
    ]);
    expect(bodyParts(null).every((p) => !p.seen)).toBe(true);
  });
});
