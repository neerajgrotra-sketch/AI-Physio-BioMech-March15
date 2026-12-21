import { describe, expect, it } from "vitest";
import type { PoseFrame } from "@/lib/types/pose";
import type { TrackedPosition } from "@/lib/positioning/positionCoach";
import { ReachCheck } from "@/lib/session/reachCheck";
import { COOPERATIVE, simulate, type SimResult } from "../simulator";
import type { SetupInput } from "./setup";
import { ANNOUNCE_WAIT_MS, INTRO_WAIT_MS, OpeningGoal, PLACED_LINE, RESUME_LATE_MS, RESUME_LINE } from "./opening";

// docs/OPENING.md step 2: the opening has one owner. Played with the real voice director on the simulator's clock.

const p = (x: number, y: number) => ({ x, y, score: 0.9 });
const person = (): PoseFrame => ({
  timestamp: 0, personDetected: true, sourceWidth: 1280, sourceHeight: 720,
  landmarks: {
    nose: p(0.5, 0.3), left_shoulder: p(0.58, 0.4), right_shoulder: p(0.42, 0.4),
    left_elbow: p(0.58, 0.55), left_wrist: p(0.58, 0.7), right_elbow: p(0.42, 0.55), right_wrist: p(0.42, 0.7),
    left_hip: p(0.55, 0.7), right_hip: p(0.45, 0.7),
  } as PoseFrame["landmarks"],
});
const MOVE: TrackedPosition = { state: "adjusting", issue: { id: "move_back", say: "Move back a little, so I can see your arms.", retry: "Back a little.", arrow: "back" }, progress: 0 };
const LOCKED: TrackedPosition = { state: "locked", issue: null, progress: 1 };
/** Placed from `from` (ms), out of place again over `lost` if given. */
const camera = (from: number, lost?: [number, number]) => (t: number): SetupInput => {
  const locked = t >= from && !(lost && t >= lost[0] && t < lost[1]);
  return { frame: person(), seen: true, tooClose: false, posture: { legs: "seated", hipY: 0.7, torso: 0.3 },
    tracked: locked ? LOCKED : MOVE, want: "either", gauge: { size: 0.3, cx: 0.5 } };
};
const check = (t: number) => new ReachCheck({ side: "right", kind: "forward", start: 40, target: 110, nowMs: t, rest: false });
const exercise = (_t: number, v: { setStage: (s: "exercise") => void }) => v.setStage("exercise");
const started = (r: SimResult) => r.events.filter((e) => e.event === "started");
const at = (r: SimResult, text: string) => started(r).find((e) => e.text === text)?.t ?? null;
const ended = (r: SimResult, text: string) => r.events.find((e) => e.event === "ended" && e.text === text)?.t ?? null;
const openedAt = (r: SimResult) => Number(r.log.find((l) => /goal opening reached/.test(l))?.split(" ")[0] ?? NaN);
const INTRO = "Lift your right arm forward to shoulder height.";

describe("the opening goal (docs/OPENING.md)", () => {
  it("says it is placed only after the instruction has ended, then calibrates, introduces, and opens the reps once quiet", () => {
    let calls = 0;
    const goal = new OpeningGoal({ nextCheck: (t) => (calls++ ? null : check(t)) });
    const r = simulate([goal], COOPERATIVE, { setup: camera(3000), opening: () => ({ intro: INTRO }), onTick: exercise, maxMs: 120000 });
    const instruction = started(r).find((e) => /Move back/.test(e.text));
    expect(instruction).toBeTruthy();
    const placed = at(r, PLACED_LINE)!;
    expect(placed).toBeGreaterThan(ended(r, instruction!.text) ?? Infinity);
    const firstReach = started(r).find((e) => e.kind !== "confirm" && e.t > placed && e.text !== PLACED_LINE)!;
    expect(firstReach.t).toBeGreaterThan(placed);
    const intro = at(r, INTRO)!;
    expect(intro).toBeGreaterThan(firstReach.t);
    expect(openedAt(r)).toBeGreaterThanOrEqual(ended(r, INTRO)!);
    expect(goal.done()).toBe(true);
  });

  it("says a reported set-up remark after the confirmation, before the calibration; one reported later is not said", () => {
    const goal = new OpeningGoal({ nextCheck: (() => { let n = 0; return (t: number) => (n++ ? null : check(t)); })() });
    goal.report("That chair has wheels. If you can, use one that doesn't roll.", "look");
    let late = false;
    const r = simulate([goal], COOPERATIVE, {
      setup: camera(1000), opening: () => ({ intro: INTRO }), maxMs: 120000,
      onTick: (t, v) => { v.setStage("exercise"); if (!late && goal.stepNow === "calibrate") { late = true; goal.report("Your lamp is bright.", "look"); } },
    });
    const chair = at(r, "That chair has wheels. If you can, use one that doesn't roll.")!;
    expect(chair).toBeGreaterThan(at(r, PLACED_LINE)!);
    expect(started(r).some((e) => e.text === "Your lamp is bright.")).toBe(false);
    const calib = started(r).find((e) => e.t > chair && e.text !== INTRO);
    expect(calib).toBeTruthy();
  });

  it("placement lost during the calibration: placed again, 'That's better', and the check carries on where it was", () => {
    const goal = new OpeningGoal({ nextCheck: (() => { let n = 0; return (t: number) => (n++ ? null : check(t)); })() });
    const r = simulate([goal], { ...COOPERATIVE, liftOn: "never" as const }, {
      setup: camera(0, [8000, 12000]), opening: () => ({ intro: INTRO }), onTick: exercise, maxMs: 60000,
    });
    const resume = at(r, RESUME_LINE);
    expect(resume).not.toBeNull();
    expect(resume!).toBeGreaterThan(12000);
    // The explanation isn't said twice: the check wasn't restarted.
    const explains = started(r).filter((e) => e.kind === "explain");
    expect(explains.length).toBe(1);
  });

  it("a re-entry: 'That's better', no intro, reps open once it has been said", () => {
    const goal = new OpeningGoal({ reentry: true });
    const r = simulate([goal], COOPERATIVE, { setup: camera(2000), opening: () => ({ intro: INTRO }), onTick: exercise, maxMs: 30000 });
    expect(at(r, RESUME_LINE)).not.toBeNull();
    expect(at(r, INTRO)).toBeNull();
    expect(openedAt(r)).toBeGreaterThanOrEqual(ended(r, RESUME_LINE)!);
  });

  it("v0.117.0 (run A-22AEC991): a re-entry's 'That's better' is left unsaid when the voice stays busy for over 3 s after placement", () => {
    const goal = new OpeningGoal({ reentry: true });
    const LONG = "Keep your arms still for a moment while I watch how you are sitting, then we will carry on together with the next part.";
    let said = false;
    const r = simulate([goal], COOPERATIVE, {
      setup: camera(2000), opening: () => ({ intro: INTRO }), maxMs: 40000,
      onTick: (t, v) => { v.setStage("exercise"); if (!said && t >= 1500) { said = true; v.say({ source: "system", text: LONG }); } },
    });
    expect(ended(r, LONG)!).toBeGreaterThan(2000 + RESUME_LATE_MS);
    expect(at(r, RESUME_LINE)).toBeNull();
    expect(r.moves.some((m) => /not said \(late/.test(String((m.ev as { text?: string }).text)))).toBe(true);
    expect(goal.done()).toBe(true);
  });

  it("an intro that isn't written in time: the reps open without it", () => {
    const goal = new OpeningGoal({});
    const r = simulate([goal], COOPERATIVE, { setup: camera(0), opening: () => ({}), onTick: exercise, maxMs: 30000 });
    expect(openedAt(r)).toBeGreaterThanOrEqual(INTRO_WAIT_MS);
    expect(goal.done()).toBe(true);
  });
});

describe("the opening goal in the live session (external: the screen places, calibrates and writes the intro)", () => {
  const run = (o: ConstructorParameters<typeof OpeningGoal>[0], opening: (t: number) => { placed: boolean; calibrating: boolean; setupCheck?: boolean }, intro?: (t: number, v: { say: (r: { source: "intro"; text: string }) => void }) => void) => {
    const goal = new OpeningGoal({ external: true, ...o });
    let introAt: number | null = null;
    const r = simulate([goal], COOPERATIVE, {
      opening, maxMs: 60000,
      onTick: (t, v) => {
        v.setStage("exercise");
        // The screen answers the opening's request for the intro (useCoachingBrain says it).
        if (goal.stepNow === "intro" && introAt === null && goal.timeline.length) { introAt = t; intro?.(t, v as never); }
      },
    });
    return { goal, r, asked: r.moves.filter((m) => m.ev.kind === "opening_intro").map((m) => m.t), opened: r.moves.find((m) => m.ev.kind === "opening_open")?.t ?? null };
  };

  it("waits for placement, says Perfect, waits out the calibration, asks for the intro once, then opens", () => {
    const { r, asked, opened } = run({}, (t) => ({ placed: t >= 2000, calibrating: t >= 2000 && t < 15000 }));
    expect(at(r, PLACED_LINE)!).toBeGreaterThanOrEqual(2000);
    expect(asked.length).toBe(1);
    expect(asked[0]).toBeGreaterThanOrEqual(15000);
    expect(opened!).toBeGreaterThan(asked[0]);
  });

  it("v0.140.0: with the set-up check, no Perfect (the check says how well she sees them)", () => {
    const { r, asked } = run({}, (t) => ({ placed: t >= 2000, calibrating: t >= 2000 && t < 15000, setupCheck: true }));
    expect(at(r, PLACED_LINE)).toBeNull();
    expect(asked.length).toBe(1);
  });

  it("a later exercise kept in place: no Perfect; a placement lost before the reps open: That's better", () => {
    const { r, opened } = run({ confirm: false }, (t) => ({ placed: !(t >= 300 && t < 3000), calibrating: false }));
    expect(at(r, PLACED_LINE)).toBeNull();
    expect(at(r, RESUME_LINE)!).toBeGreaterThanOrEqual(3000);
    expect(opened!).toBeGreaterThan(at(r, RESUME_LINE)!);
  });

  it("the intro's words keep the reps closed until they have been said", () => {
    const { r, opened } = run({ confirm: false }, () => ({ placed: true, calibrating: false }),
      (_t, v) => v.say({ source: "intro", text: INTRO }));
    expect(opened!).toBeGreaterThanOrEqual(ended(r, INTRO)!);
  });

  it("openNow: the start's time limit opens the reps at once", () => {
    const goal = new OpeningGoal({ external: true });
    goal.openNow(1000, "time");
    expect(goal.done()).toBe(true);
    expect(goal.takeEvents().some((e) => e.kind === "opening_open")).toBe(true);
  });
});

describe("v0.109.1: the patient may start while the coach talks (run A-AF4BADA2)", () => {
  const st = (t: number, busy: boolean, o: { introSaying?: boolean; started?: boolean; calibrating?: boolean } = {}) =>
    ({ t, voice: { busy }, arm: { metric: null, sample: { off: null, straight: true, elev3d: null } }, held: false,
      opening: { placed: true, calibrating: false, ...o } }) as never;
  const toIntro = (g: OpeningGoal) => { let t = 0; for (; t < 3000 && g.stepNow !== "intro"; t += 50) g.step(st(t, false)); g.step(st(t, false)); return t + 50; };

  it("the reps open the moment the intro starts being said", () => {
    const g = new OpeningGoal({ external: true, confirm: false, openWithIntro: true });
    let t = toIntro(g);
    expect(g.done()).toBe(false);
    const m = g.step(st(t += 50, true, { introSaying: true }));
    expect(g.done()).toBe(true);
    expect(m.holdReps).toBe(false);
    expect(m.events?.some((e) => e.kind === "opening_open")).toBe(true);
  });
  it("without the setting, they wait for the intro to end", () => {
    const g = new OpeningGoal({ external: true, confirm: false });
    let t = toIntro(g);
    g.step(st(t += 50, true, { introSaying: true }));
    expect(g.done()).toBe(false);
  });
  it("starting the movement during the wrap-up opens the reps and asks the screen to stop talking", () => {
    const g = new OpeningGoal({ external: true, confirm: false, openWithIntro: true });
    g.step(st(0, true));
    expect(g.stepNow).toBe("talk");
    const m = g.step(st(100, true, { started: true }));
    expect(g.done()).toBe(true);
    expect(m.events?.map((e) => e.kind).filter((k) => k.startsWith("opening_"))).toEqual(["opening_started", "opening_open"]);
  });
  it("v0.141.0, with the announcement: starting early still gets the announcement, and the reps open as it is heard", () => {
    const g = new OpeningGoal({ external: true, confirm: false, openWithIntro: true, announce: true });
    g.step(st(0, true));
    const m = g.step(st(100, true, { started: true }));
    expect(g.done()).toBe(false);
    expect(m.events?.map((e) => e.kind)).toContain("opening_started");
    const kinds: string[] = (m.events ?? []).map((e) => e.kind);
    let t = 100;
    for (; t < 1000 && !kinds.includes("opening_intro"); t += 50) kinds.push(...(g.step(st(t, true, { started: true })).events ?? []).map((e) => e.kind));
    expect(kinds).toContain("opening_intro");
    expect(g.done()).toBe(false);
    const o = g.step(st(t + 50, true, { started: true, introSaying: true }));
    expect(g.done()).toBe(true);
    expect(o.holdReps).toBe(false);
  });
  it("v0.141.0: an announcement that never starts holds the reps at most ANNOUNCE_WAIT_MS", () => {
    const g = new OpeningGoal({ external: true, confirm: false, openWithIntro: true, announce: true });
    g.step(st(0, true));
    let t = 100;
    for (; t < 100 + ANNOUNCE_WAIT_MS + 200 && !g.done(); t += 50) g.step(st(t, true, { started: true }));
    expect(g.done()).toBe(true);
    expect(t).toBeGreaterThanOrEqual(100 + ANNOUNCE_WAIT_MS);
  });
  it("never during a calibration", () => {
    const g = new OpeningGoal({ external: true, confirm: false, openWithIntro: true });
    g.step(st(0, false, { calibrating: true }));
    g.step(st(100, false, { calibrating: true, started: true }));
    expect(g.done()).toBe(false);
  });
});
