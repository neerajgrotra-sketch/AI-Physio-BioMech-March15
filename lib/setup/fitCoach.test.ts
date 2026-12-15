import { describe, expect, it } from "vitest";
import type { PositionIssue } from "@/lib/positioning/positionCoach";
import { FIT_LINES, FitCoach, KEEP_GOING_MAX, KEEP_GOING_MS, NOBODY_MS, RETRY_MS, gaugeOf } from "./fitCoach";

const CLOSE: PositionIssue = { id: "too_close", say: "You're a little close. Step back.", retry: "Back a little.", arrow: "back" };
const LEFT: PositionIssue = { id: "move_left", say: "Step to your left.", retry: "A little to your left.", arrow: "left" };

/** Plays frames every 100 ms; `at(t)` gives the issue, seen and the body size. Returns what was said, with times. */
function play(ms: number, at: (t: number) => { issue?: PositionIssue | null; seen?: boolean; size?: number; cx?: number; state?: "adjusting" | "hold_still" | "locked" }) {
  const c = new FitCoach();
  const said: { t: number; text: string; kind: string }[] = [];
  for (let t = 0; t <= ms; t += 100) {
    const f = at(t);
    const l = c.update(t, f.issue ?? null, f.state ?? "adjusting", f.seen ?? true, { size: f.size ?? 0.3, cx: f.cx ?? 0.5 }, true);
    if (l) said.push({ t, text: l.text, kind: l.kind });
  }
  return said;
}

describe("FitCoach: getting them into the outline by voice", () => {
  it("moving back slowly as asked: the instruction once, then 'keep going back', never the opening line again", () => {
    const said = play(20000, (t) => ({ issue: CLOSE, size: 0.6 - t / 50000 }));
    expect(said[0].text).toBe(CLOSE.say);
    expect(said.filter((s) => s.text === CLOSE.say).length).toBe(1);
    const keep = said.filter((s) => s.kind === "keep_going");
    expect(keep.length).toBe(KEEP_GOING_MAX);
    expect(keep[0].text).toBe(FIT_LINES.keepGoingBack);
    expect(keep[0].t).toBeGreaterThanOrEqual(KEEP_GOING_MS);
  });

  it("no progress: the short repeat after RETRY_MS", () => {
    const said = play(10000, () => ({ issue: CLOSE }));
    expect(said.map((s) => s.kind)).toEqual(["issue", "retry"]);
    expect(said[1].t).toBe(RETRY_MS);
    expect(said[1].text).toBe(CLOSE.retry);
  });

  it("stepping to the side counts as progress toward the middle", () => {
    const said = play(5000, (t) => ({ issue: LEFT, cx: 0.8 - t / 20000 }));
    expect(said.some((s) => s.text === FIT_LINES.keepGoing)).toBe(true);
  });

  it("lost from view right after being too close: 'keep stepping back', not 'I can't see you'", () => {
    const said = play(12000, (t) => (t < 3000 ? { issue: CLOSE } : { seen: false }));
    expect(said.some((s) => s.text === FIT_LINES.lostClose)).toBe(true);
    expect(said.some((s) => s.text === FIT_LINES.nobody)).toBe(false);
  });

  it("nobody in view from the start: 'I can't see you yet' after NOBODY_MS", () => {
    const said = play(5000, () => ({ seen: false }));
    expect(said).toEqual([{ t: NOBODY_MS, text: FIT_LINES.nobody, kind: "nobody" }]);
  });

  it("holding still: said once", () => {
    const said = play(5000, () => ({ state: "hold_still" }));
    expect(said.map((s) => s.text)).toEqual([FIT_LINES.hold]);
  });

  it("gaugeOf: shoulder width in picture heights, null without both shoulders", () => {
    const g = gaugeOf({ sourceWidth: 1280, sourceHeight: 720, landmarks: { left_shoulder: { x: 0.6, y: 0.4, score: 0.9 }, right_shoulder: { x: 0.4, y: 0.4, score: 0.9 } } });
    expect(g!.size).toBeCloseTo(0.2 * 16 / 9);
    expect(g!.cx).toBeCloseTo(0.5);
    expect(gaugeOf({ landmarks: { left_shoulder: { x: 0.6, y: 0.4, score: 0.9 } } })).toBeNull();
  });
});

describe("v0.115.0 (run A-880C2AA6): too close and not getting further back", () => {
  it("a wobble in the shoulders' width while sitting still is not 'keep going back'", () => {
    // Every 2 s one frame reads 10% narrower (the patient sat still, too close, for 50 s).
    const said = play(30000, (t) => ({ issue: CLOSE, size: t % 2000 === 0 ? 0.27 : 0.3 }));
    expect(said.filter((s) => s.kind === "keep_going")).toEqual([]);
  });
  it("still too close after two repeats: moving the camera is offered, once", () => {
    const said = play(60000, () => ({ issue: CLOSE }));
    expect(said.map((s) => s.kind)).toEqual(["issue", "retry", "retry", "retry", "retry", "retry", "retry", "retry"]);
    expect(said.filter((s) => s.text === FIT_LINES.backStuck).length).toBe(1);
    expect(said[2].text).toBe(FIT_LINES.backStuck);
  });
  it("a sideways instruction never offers the camera", () => {
    const said = play(40000, () => ({ issue: LEFT }));
    expect(said.some((s) => s.text === FIT_LINES.backStuck)).toBe(false);
  });
});
