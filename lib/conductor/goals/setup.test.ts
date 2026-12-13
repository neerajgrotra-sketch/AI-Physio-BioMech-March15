import { describe, expect, it } from "vitest";
import type { PoseFrame } from "@/lib/types/pose";
import type { TrackedPosition } from "@/lib/positioning/positionCoach";
import { StandInvite } from "@/lib/session/standInvite";
import { FIT_LINES } from "@/lib/setup/fitCoach";
import { COOPERATIVE, simulate, type SimResult } from "../simulator";
import { DECIDE_MAX_MS, SETUP_LINES, STAY_MS, SetupGoal, uprightIn, type SetupInput } from "./setup";

// The session's opening on the conductor (v0.96.0, outline first): find the patient, decide sitting or standing from
// the body (no buttons, no gestures), then fit them in the outline for that posture. Played with the real voice on the
// simulator's clock.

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
const restarts = (r: SimResult) => r.moves.filter((m) => m.ev.kind === "setup_restart").map((m) => m.t);

/** Runs the goal; the tracker locks `lockAfter` ms after each fit starts (a fresh tracker), unless the scene says so. */
function run(goal: SetupGoal, scene: (t: number, fitAt: number) => Scene, want: SetupInput["want"] = "either", maxMs = 60000, lockAfter = 3000) {
  let fitAt = Infinity;
  let doneAt = Infinity;
  let lastChoice: string | null = null;
  const r = simulate([goal], STILL, {
    setup: camera((t) => {
      const s = scene(t, fitAt);
      return { ...s, locked: s.locked ?? t >= fitAt + lockAfter };
    }, want),
    onTick: (t) => {
      // A fresh fit (stage fitting, or a new choice): the real tracker restarts on setup_restart.
      if (goal.stage === "fitting" && (fitAt === Infinity || goal.choice !== lastChoice)) { fitAt = t; lastChoice = goal.choice; }
      if (goal.done() && doneAt === Infinity) doneAt = t;
    },
    maxMs,
  });
  return { r, doneAt, fitAt: () => fitAt };
}

describe("the session's opening: outline first (v0.96.0)", () => {
  it("run A-F7435B4F: close, stands up while moving back, the tracker locked seated early: never asked to sit, placed standing", () => {
    const invite = new StandInvite("soft", null);
    const g = new SetupGoal(invite);
    // 0-9 s too close, getting smaller (moving back slowly); seated legs from 9 s; the old tracker "locked" 12-20 s
    // (the seated placement that ran in that run); stands up 22 s on, still a little close for 2 s; fits standing.
    const { r, doneAt } = run(g, (t, fitAt) => ({
      close: t < 9000 || (t >= 22000 && t < 24000),
      size: t < 9000 ? 0.6 - t / 30000 : 0.3,
      legs: t < 9000 ? "unknown" : t < 22000 ? "seated" : "standing",
      hipY: t < 22000 ? 0.7 : 0.45,
      locked: fitAt === Infinity ? t >= 12000 && t < 20000 : undefined,
    }), "either", 70000);
    const said = heard(r);
    expect(said).toContain(SETUP_LINES.close);
    expect(said).toContain(FIT_LINES.keepGoingBack);
    expect(said).not.toContain(FIT_LINES.nobody);
    expect(said).not.toContain(SETUP_LINES.sitAsk);
    expect(said.some((s) => /sit (down|on)/i.test(s))).toBe(false);
    expect(said.some((s) => s.includes(SETUP_LINES.offerSoft))).toBe(true);
    expect(said).toContain(SETUP_LINES.chooseStanding);
    expect(g.choice).toBe("standing");
    expect(g.done()).toBe(true);
    // The early lock never counted: placed only after the standing fit started afresh.
    expect(doneAt).toBeGreaterThan(Math.max(...restarts(r)));
    expect(doneAt).toBeGreaterThan(22000);
    expect(g.view.failure).toBeNull();
  });

  it("the outline is up from the first frame: neutral while she doesn't know, the needed posture when fixed", () => {
    const g = new SetupGoal(null);
    run(g, () => ({ seen: false }), "either", 1000);
    expect(g.view.stage).toBe("finding");
    expect(g.view.outline).toBeNull();
    expect(g.view.failure?.id).toBe("setup_finding");
    const f = new SetupGoal(null);
    run(f, () => ({ seen: false }), "standing", 1000);
    expect(f.view.outline).toBe("standing");
  });

  it("nobody in view: 'I can't see you yet' after a moment", () => {
    const g = new SetupGoal(null);
    const { r } = run(g, (t) => ({ seen: t >= 8000 }), "seated", 20000);
    expect(startOf(r, FIT_LINES.nobody)!.t).toBeGreaterThanOrEqual(2500);
  });

  it("standing when able, seated and staying seated: one offer, then seated after STAY_MS", () => {
    const g = new SetupGoal(new StandInvite("soft", null));
    const { r, doneAt } = run(g, () => ({ legs: "seated" }));
    const offers = heard(r).filter((s) => s.includes(SETUP_LINES.offerSoft));
    expect(offers.length).toBe(1);
    const chose = startOf(r, SETUP_LINES.chooseSeated)!;
    expect(chose.t - startOf(r, offers[0])!.t).toBeGreaterThanOrEqual(STAY_MS.soft);
    expect(g.choice).toBe("seated");
    expect(doneAt).toBeLessThan(Infinity);
  });

  it("getting up after the offer: 'take your time', never taken as seated meanwhile", () => {
    const g = new SetupGoal(new StandInvite("soft", null));
    let offerAt = Infinity;
    const { r } = run(g, (t) => {
      if (offerAt === Infinity && g.view.issue?.id === "setup_offer") offerAt = t;
      const since = t - offerAt;
      // Hips rising over 3 s from 6 s after the offer (legs unreadable mid-rise), the legs read standing at 16 s.
      if (since < 6000) return { legs: "seated", hipY: 0.7 };
      if (since < 16000) return { legs: "unknown", hipY: 0.7 - Math.min(0.15, (since - 6000) / 20000) };
      return { legs: "standing", hipY: 0.5 };
    });
    expect(heard(r)).toContain(SETUP_LINES.rising);
    expect(heard(r)).not.toContain(SETUP_LINES.chooseSeated);
    expect(g.choice).toBe("standing");
  });

  it("already standing when she decides: standing, no offer", () => {
    const g = new SetupGoal(new StandInvite("soft", null));
    const { r } = run(g, () => ({ legs: "standing", hipY: 0.5 }), "either", 20000);
    expect(heard(r)).toContain(SETUP_LINES.alreadyStanding);
    expect(heard(r).some((s) => s.includes(SETUP_LINES.offerSoft))).toBe(false);
    expect(g.choice).toBe("standing");
    expect(g.done()).toBe(true);
  });

  it("a session done seated, the patient standing: asked to sit, then fitted seated", () => {
    const g = new SetupGoal(null);
    let askedAt = Infinity;
    const { r } = run(g, (t) => {
      if (askedAt === Infinity && g.view.issue?.id === "setup_sit") askedAt = t;
      return t < askedAt + 6000 ? { legs: "standing", hipY: 0.5 } : { legs: "seated", hipY: 0.7 };
    }, "seated", 40000);
    expect(heard(r)).toContain(SETUP_LINES.sitAsk);
    expect(heard(r)).toContain(SETUP_LINES.fitSeated);
    expect(g.choice).toBe("seated");
    expect(g.done()).toBe(true);
  });

  it("legs out of the picture: one look, and its answer decides", () => {
    const g = new SetupGoal(null);
    let hinted = false, decAt = Infinity;
    const { r } = run(g, (t) => {
      if (decAt === Infinity && g.stage === "deciding") decAt = t;
      if (!hinted && t > decAt + 3500) { hinted = true; g.hint("standing"); } // the look's answer
      return { legs: "unknown", hipY: 0.5 };
    }, "either", 30000);
    const looks = r.moves.filter((m) => m.ev.kind === "posture_look");
    expect(looks.length).toBe(1);
    expect(g.choice).toBe("standing");
  });

  it("standing up while being fitted seated (either): the choice follows, and the fit starts again", () => {
    const g = new SetupGoal(null);
    const { r } = run(g, (t) => (t < 6000 ? { legs: "seated", hipY: 0.7 } : { legs: "standing", hipY: 0.45 }), "either", 30000, 10000);
    expect(heard(r)).toContain(SETUP_LINES.nowStanding);
    expect(restarts(r).length).toBe(2);
    expect(g.choice).toBe("standing");
    expect(logs(r)).toContain("placed in the standing outline");
  });

  it("v0.96.1 (run A-635414C9): hips read 'up' after the offer but never standing: never left waiting", () => {
    const g = new SetupGoal(new StandInvite("soft", null));
    let offerAt = Infinity;
    const { r } = run(g, (t) => {
      if (offerAt === Infinity && g.view.issue?.id === "setup_offer") offerAt = t;
      // Seated (legs unreadable, backlit); 9 s after the offer the hips read higher for good (a tracking shift).
      return { legs: t < offerAt ? "seated" : "unknown", hipY: t - offerAt > 9000 ? 0.6 : 0.7 };
    }, "either", 80000);
    expect(heard(r)).toContain(SETUP_LINES.rising);
    expect(logs(r)).toContain("no stand seen after the rise: watching again from here");
    expect(g.choice).toBe("seated");
    expect(g.done()).toBe(true);
    // Decided at the latest DECIDE_MAX_MS after the offer was heard (it lasts about 7 s).
    const chose = r.moves.find((m) => m.ev.kind === "setup_log" && (m.ev as { text: string }).text.startsWith("chose seated"))!;
    expect(chose.t - offerAt).toBeLessThan(DECIDE_MAX_MS + 10000);
  });

  it("v0.96.1: a hip glitch for a moment isn't 'getting up'", () => {
    const g = new SetupGoal(new StandInvite("soft", null));
    let offerAt = Infinity;
    const { r } = run(g, (t) => {
      if (offerAt === Infinity && g.view.issue?.id === "setup_offer") offerAt = t;
      const since = t - offerAt;
      return { legs: "seated", hipY: since > 9000 && since < 9400 ? 0.55 : 0.7 };
    });
    expect(heard(r)).not.toContain(SETUP_LINES.rising);
    expect(g.choice).toBe("seated");
  });

  it("v0.96.1: bright light behind and nobody seen: she says so, once", () => {
    const g = new SetupGoal(null);
    const { r } = run(g, (t) => ({ seen: t >= 20000, glare: 0.09 }), "seated", 40000);
    expect(heard(r).filter((s) => s === SETUP_LINES.light).length).toBe(1);
    expect(startOf(r, SETUP_LINES.light)!.t).toBeLessThan(5000);
  });

  it("v0.96.1: posture is read only from an upright body (not one tipped across the picture)", () => {
    const tipped = person();
    (tipped.landmarks as Record<string, unknown>).right_shoulder = p(0.55, 0.86);
    expect(uprightIn(person())).toBe(true);
    expect(uprightIn(tipped)).toBe(false);
    expect(uprightIn(null)).toBe(false);
  });
});
