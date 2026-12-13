import { describe, expect, it } from "vitest";
import type { PoseFrame } from "@/lib/types/pose";
import type { TrackedPosition } from "@/lib/positioning/positionCoach";
import { StandInvite } from "@/lib/session/standInvite";
import { FIT_LINES } from "@/lib/setup/fitCoach";
import { COOPERATIVE, simulate, type SimResult } from "../simulator";
import { SETUP_LINES, SetupGoal, uprightIn, type SetupInput } from "./setup";

// The session's opening on the conductor (v0.97.0): done the moment the exercise can be measured from where the patient
// is (the tracker locked); an instruction only for a real reason; sitting or standing followed, never waited for.
// Played with the real voice on the simulator's clock.

const p = (x: number, y: number) => ({ x, y, score: 0.9 });
function person(): PoseFrame {
  return {
    timestamp: 0, personDetected: true, sourceWidth: 1280, sourceHeight: 720,
    landmarks: {
      nose: p(0.5, 0.3), left_shoulder: p(0.58, 0.4), right_shoulder: p(0.42, 0.4),
      left_elbow: p(0.58, 0.55), left_wrist: p(0.58, 0.7), right_elbow: p(0.42, 0.55), right_wrist: p(0.42, 0.7),
      left_hip: p(0.55, 0.7), right_hip: p(0.45, 0.7),
    } as PoseFrame["landmarks"],
  };
}
const ADJUSTING: TrackedPosition = { state: "adjusting", issue: { id: "move_back", say: "Move back a little.", retry: "Back a little.", arrow: "back" }, progress: 0 };
const LOCKED: TrackedPosition = { state: "locked", issue: null, progress: 1 };

type Scene = { seen?: boolean; legs?: "seated" | "standing" | "unknown"; hipY?: number; close?: boolean; locked?: boolean; size?: number; glare?: number };
const camera = (at: (t: number) => Scene, want: SetupInput["want"] = "either") => (t: number): SetupInput => {
  const s = at(t);
  const seen = s.seen ?? true;
  return {
    frame: seen ? person() : null, seen, tooClose: !!s.close,
    posture: seen ? { legs: s.legs ?? "seated", hipY: s.hipY ?? 0.7, torso: 0.3 } : { legs: "unknown", hipY: null, torso: null },
    tracked: s.locked ? LOCKED : ADJUSTING, want,
    gauge: seen ? { size: s.size ?? 0.3, cx: 0.5 } : null,
    light: { glare: s.glare ?? 0, brightness: 110 },
  };
};

const STILL = { ...COOPERATIVE, liftOn: "never" as const };
const heard = (r: SimResult) => r.events.filter((e) => e.event === "started").map((e) => e.text);
const startOf = (r: SimResult, text: string) => r.events.find((e) => e.event === "started" && e.text === text);
const logs = (r: SimResult) => r.moves.filter((m) => m.ev.kind === "setup_log").map((m) => (m.ev as { text: string }).text);

/** Runs the goal over a scene; `locked` in the scene is the tracker saying the exercise can be measured. */
function run(goal: SetupGoal, scene: (t: number) => Scene, want: SetupInput["want"] = "either", maxMs = 60000) {
  const r = simulate([goal], STILL, { setup: camera(scene, want), maxMs });
  const placed = r.moves.find((m) => m.ev.kind === "setup_log" && (m.ev as { text: string }).text.startsWith("placed:"));
  return { r, doneAt: placed ? placed.t : Infinity };
}

describe("the session's opening: ready when the camera can measure (v0.97.0)", () => {
  it("run A-635414C9: measurable while seated far back: done at once, no figure to match, no waiting on sitting or standing", () => {
    const g = new SetupGoal(new StandInvite("soft", null));
    // Close to the camera for 8 s, out of view 8-20 s (stepping back), then seated and measurable from 24 s.
    const { r, doneAt } = run(g, (t) => t < 8000 ? { close: true, legs: "unknown", size: 0.6 }
      : t < 20000 ? { seen: false }
      : { legs: "seated", hipY: 0.6, locked: t >= 24000 });
    expect(doneAt).toBeGreaterThanOrEqual(24000);
    expect(doneAt).toBeLessThan(24200);
    expect(g.choice).toBe("seated");
    expect(heard(r)).toContain(SETUP_LINES.close);
    // Just after "too close", out of view is "keep stepping back", not "I can't see you".
    const said = heard(r);
    expect(said).toContain(FIT_LINES.lostClose);
    expect(said.indexOf(FIT_LINES.lostClose)).toBeLessThan(said.indexOf(FIT_LINES.nobody) === -1 ? Infinity : said.indexOf(FIT_LINES.nobody));
    expect(heard(r).some((s) => /sit down|stand up|outline/i.test(s))).toBe(false);
  });

  it("standing when able, seen seated: one line that they may stand, and nothing waits for it", () => {
    const g = new SetupGoal(new StandInvite("soft", null));
    const { r, doneAt } = run(g, (t) => ({ legs: "seated", locked: t >= 5000 }));
    expect(heard(r).filter((s) => s === SETUP_LINES.offerSoft).length).toBe(1);
    expect(doneAt).toBeLessThan(5200);
    expect(logs(r).some((l) => l.includes("not waiting"))).toBe(true);
  });

  it("already standing: no offer, placed standing", () => {
    const g = new SetupGoal(new StandInvite("soft", null));
    const { r } = run(g, (t) => ({ legs: "standing", hipY: 0.5, locked: t >= 4000 }), "either", 10000);
    expect(heard(r)).not.toContain(SETUP_LINES.offerSoft);
    expect(g.choice).toBe("standing");
  });

  it("not measurable: the tracker's reason once, then progress words or its short repeat; never done until it is", () => {
    const g = new SetupGoal(null);
    const { r } = run(g, () => ({ legs: "seated" }), "seated", 20000);
    expect(g.done()).toBe(false);
    expect(heard(r).filter((s) => s === "Move back a little.").length).toBe(1);
    expect(heard(r)).toContain("Back a little.");
    expect(g.view.failure?.id).toBe("setup_finding");
  });

  it("nobody in view: 'I can't see you yet' after a moment", () => {
    const g = new SetupGoal(null);
    const { r } = run(g, (t) => ({ seen: t >= 8000 }), "seated", 20000);
    expect(startOf(r, FIT_LINES.nobody)!.t).toBeGreaterThanOrEqual(2500);
  });

  it("v0.96.1: bright light behind and nobody seen: she says so, once", () => {
    const g = new SetupGoal(null);
    const { r } = run(g, (t) => ({ seen: t >= 20000, glare: 0.09 }), "seated", 40000);
    expect(heard(r).filter((s) => s === SETUP_LINES.light).length).toBe(1);
    expect(startOf(r, SETUP_LINES.light)!.t).toBeLessThan(5000);
  });

  it("legs out of the picture: Leena's look can say the posture; placing never waits for it", () => {
    const g = new SetupGoal(null);
    const { doneAt } = run(g, (t) => { if (t > 2000) g.hint("standing"); return { legs: "unknown", hipY: 0.5, locked: t >= 3000 }; }, "either", 10000);
    expect(doneAt).toBeLessThan(3200);
    expect(g.choice).toBe("standing");
  });

  it("v0.96.1: posture is read only from an upright body (not one tipped across the picture)", () => {
    const tipped = person();
    (tipped.landmarks as Record<string, unknown>).right_shoulder = p(0.55, 0.86);
    expect(uprightIn(person())).toBe(true);
    expect(uprightIn(tipped)).toBe(false);
    expect(uprightIn(null)).toBe(false);
  });
});

describe("v0.104.1 (run A-22AEC991)", () => {
  it("standing already offered in the set-up line: not offered again once placed", () => {
    const g = new SetupGoal(new StandInvite("soft", null), { offered: true });
    const { r, doneAt } = run(g, (t) => ({ legs: "unknown", locked: t >= 3000 }));
    expect(doneAt).toBeLessThan(3200);
    expect(heard(r)).not.toContain(SETUP_LINES.offerSoft);
    const plain = new SetupGoal(new StandInvite("soft", null));
    expect(heard(run(plain, (t) => ({ legs: "unknown", locked: t >= 3000 })).r)).toContain(SETUP_LINES.offerSoft);
  });
  it("too close is said in one wording (the tracker's own 'too close' becomes ours)", () => {
    const g = new SetupGoal(null);
    const TOO_CLOSE_T: TrackedPosition = { state: "adjusting", progress: 0,
      issue: { id: "too_close", say: "Move further from the camera, so I can see your arms when you lift them.", retry: "A little further back from the camera, please.", arrow: "back" } };
    const r = simulate([g], STILL, { setup: (t) => ({ ...camera(() => ({ legs: "unknown" }))(t), tracked: TOO_CLOSE_T, tooClose: t >= 0 }), maxMs: 6000 });
    const said = heard(r);
    expect(said[0]).toBe(SETUP_LINES.close);
    expect(said).not.toContain(TOO_CLOSE_T.issue!.say);
  });
});
