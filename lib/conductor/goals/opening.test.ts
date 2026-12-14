import { describe, expect, it } from "vitest";
import type { PoseFrame } from "@/lib/types/pose";
import type { TrackedPosition } from "@/lib/positioning/positionCoach";
import { ReachCheck } from "@/lib/session/reachCheck";
import { COOPERATIVE, simulate, type SimResult } from "../simulator";
import type { SetupInput } from "./setup";
import { INTRO_WAIT_MS, OpeningGoal, PLACED_LINE, RESUME_LINE } from "./opening";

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

  it("an intro that isn't written in time: the reps open without it", () => {
    const goal = new OpeningGoal({});
    const r = simulate([goal], COOPERATIVE, { setup: camera(0), opening: () => ({}), onTick: exercise, maxMs: 30000 });
    expect(openedAt(r)).toBeGreaterThanOrEqual(INTRO_WAIT_MS);
    expect(goal.done()).toBe(true);
  });
});
