import { describe, expect, it } from "vitest";
import type { PoseFrame } from "@/lib/types/pose";
import type { TrackedPosition } from "@/lib/positioning/positionCoach";
import { FirstLook, LOOK_LINES, NOBODY_MS } from "@/lib/session/firstLook";
import { LINES, SIT_ACCEPT_MS, StandInvite, askLines } from "@/lib/session/standInvite";
import { COOPERATIVE, simulate, type SimResult } from "../simulator";
import { ASK_RETRY_MS, SetupGoal, type SetupInput } from "./setup";

// The opening of a session on the conductor: Leena looks, asks the stand question, and waits until the patient is
// placed, played with the real voice on the simulator's clock.

const p = (x: number, y: number) => ({ x, y, score: 0.9 });
/** A person facing the camera; `hand` up or down. */
function person(hand: "up" | "down" = "down"): PoseFrame {
  return {
    timestamp: 0, personDetected: true, sourceWidth: 1280, sourceHeight: 720,
    landmarks: {
      nose: p(0.5, 0.3), left_shoulder: p(0.58, 0.4), right_shoulder: p(0.42, 0.4),
      left_elbow: p(0.58, 0.55), left_wrist: p(0.58, 0.7),
      right_elbow: hand === "up" ? p(0.42, 0.3) : p(0.42, 0.55), right_wrist: hand === "up" ? p(0.42, 0.18) : p(0.42, 0.7),
    } as PoseFrame["landmarks"],
  };
}
const ADJUSTING: TrackedPosition = { state: "adjusting", issue: { id: "move_back", say: "Move back a little.", retry: "Back a little.", arrow: "back" }, progress: 0 };
const LOCKED: TrackedPosition = { state: "locked", issue: null, progress: 1 };

type Scene = { seen?: boolean; legs?: "seated" | "standing" | "unknown"; hand?: "up" | "down"; close?: boolean; placed?: boolean; click?: number | null };
/** The camera over time: `at(t)` gives the scene at t. */
const camera = (at: (t: number) => Scene, want: SetupInput["want"] = "either") => (t: number): SetupInput => {
  const s = at(t);
  const seen = s.seen ?? true;
  return {
    frame: seen ? person(s.hand) : null, seen, tooClose: !!s.close,
    posture: seen ? { legs: s.legs ?? "seated", hipY: 0.7, torso: 0.3 } : { legs: "unknown", hipY: null, torso: null },
    tracked: s.placed ? LOCKED : ADJUSTING, want, click: s.click ?? null,
  };
};

const STILL = { ...COOPERATIVE, liftOn: "never" as const };
const heard = (r: SimResult) => r.events.filter((e) => e.event === "started").map((e) => e.text);
const startOf = (r: SimResult, text: string) => r.events.find((e) => e.event === "started" && e.text === text);
const endOf = (r: SimResult, text: string) => r.events.find((e) => e.event === "ended" && e.text === text);
const logs = (r: SimResult) => r.moves.filter((m) => m.ev.kind === "setup_log").map((m) => (m.ev as { text: string }).text);

describe("the session's set-up on the conductor", () => {
  it("no stand question: 'I can't see you yet', then what she saw, then the goal waits for placement", () => {
    const g = new SetupGoal(new FirstLook(), null);
    let placedAt = Infinity;
    const r = simulate([g], STILL, {
      setup: camera((t) => ({ seen: t >= 5000, legs: "seated", placed: t >= placedAt }), "seated"),
      onTick: (t) => { if (placedAt === Infinity && g.view.stage === "placing") placedAt = t + 4000; },
      maxMs: 40000,
    });
    expect(heard(r)[0]).toBe(LOOK_LINES.nobody);
    expect(startOf(r, LOOK_LINES.nobody)!.t).toBeGreaterThanOrEqual(NOBODY_MS);
    expect(heard(r)).toContain("There you are, I can see you're sitting. I'll grab a chair and sit with you. Now let's get you lined up with the outline.");
    expect(r.moves.some((m) => m.ev.kind === "setup_restart")).toBe(true);
    expect(g.done()).toBe(true);
    expect(r.log.some((l) => l.includes("goal setup reached: saw them seated, no stand question, placed"))).toBe(true);
  });

  it("while she looks, the rep gate waits on 'looking' and says nothing", () => {
    const g = new SetupGoal(new FirstLook(), null);
    const views: string[] = [];
    simulate([g], STILL, { setup: camera(() => ({ legs: "seated" })), maxMs: 1000, onTick: () => views.push(g.view.failure?.id ?? "none") });
    expect(views.slice(2).every((v) => v === "looking")).toBe(true);
  });

  /** Plays the stand question; `scene(t, askAt)` sees when the ask began (the gate's "stand_choice"). */
  function ask(scene: (t: number, askAt: number) => Scene, mode: "soft" | "firm" = "soft", maxMs = 70000) {
    const invite = new StandInvite(mode, null);
    const g = new SetupGoal(new FirstLook(), invite);
    let askAt = Infinity, placedAt = Infinity;
    const r = simulate([g], STILL, {
      setup: camera((t) => ({ ...scene(t, askAt), placed: t >= placedAt })),
      onTick: (t) => {
        if (askAt === Infinity && g.view.failure?.id === "stand_choice") askAt = t;
        if (placedAt === Infinity && g.view.stage === "placing") placedAt = t + 3000;
      },
      maxMs,
    });
    return { r, g, invite, askAt };
  }
  const ASK = askLines("soft", null, true);

  it("the stand question: asked once she has looked, repeated, and a hand raised after it was heard keeps them seated", () => {
    const { r, g, invite, askAt } = ask((t, a) => ({ legs: "seated", hand: t >= a + 15000 && t < a + 17500 ? "up" : "down" }));
    expect(heard(r)).toContain(ASK.ask);
    expect(heard(r)).toContain(ASK.retry);
    // The repeat waits for the ask to end, then ASK_RETRY_MS from when it was asked.
    expect(startOf(r, ASK.retry)!.t).toBeGreaterThanOrEqual(Math.max(endOf(r, ASK.ask)!.t, askAt + ASK_RETRY_MS));
    expect(heard(r)).toContain(LINES.sit);
    expect(invite.choice).toBe("seated");
    expect(logs(r)).toContain("hand raised: staying seated");
    expect(g.done()).toBe(true);
  });

  it("a hand raised while she is still asking doesn't count (it must be heard first)", () => {
    // Up from 1 s into the ask until 4 s in, while the ~11 s question is still being said.
    const { r, invite } = ask((t, a) => ({ legs: "seated", hand: t >= a + 1000 && t < a + 4000 ? "up" : "down" }), "soft", 30000);
    expect(invite.choice).toBeNull();
    expect(logs(r)).not.toContain("hand raised: staying seated");
  });

  it("v0.93.1 (run A-635414C9): legs out of the picture, standing, a hand raised: Leena's look settles it as standing", () => {
    const invite = new StandInvite("soft", null);
    const g = new SetupGoal(new FirstLook(), invite);
    let askAt = Infinity, placedAt = Infinity, hinted = false;
    const r = simulate([g], STILL, {
      setup: camera((t) => ({ legs: "unknown", hand: t >= askAt + 15000 && t < askAt + 17500 ? "up" : "down", placed: t >= placedAt })),
      onTick: (t) => {
        if (askAt === Infinity && g.view.failure?.id === "stand_choice") askAt = t;
        if (!hinted && t >= askAt + 19000) { hinted = true; invite.hint("standing"); } // the look's answer
        if (placedAt === Infinity && g.view.stage === "placing") placedAt = t + 3000;
      },
      maxMs: 60000,
    });
    expect(r.moves.filter((m) => m.ev.kind === "posture_look").length).toBeGreaterThanOrEqual(1);
    expect(invite.choice).toBe("standing");
    expect(heard(r)).toContain(LINES.seenStanding);
    expect(heard(r)).not.toContain(LINES.sit);
    expect(logs(r)).not.toContain("hand raised: staying seated");
  });

  it("standing up answers it: 'Great job standing up!'", () => {
    const { r, invite } = ask((t, a) => ({ legs: t >= a + 13000 ? "standing" : "seated" }));
    expect(heard(r)).toContain(LINES.stood);
    expect(invite.choice).toBe("standing");
  });

  it("already standing when she looks: no question", () => {
    const { r, invite } = ask(() => ({ legs: "standing" }), "soft", 30000);
    expect(heard(r)).toContain(LINES.alreadyStanding);
    expect(heard(r).some((h) => h.includes("please stand up"))).toBe(false);
    expect(invite.choice).toBe("standing");
  });

  it("too close to tell while asking: 'step back', then the question again once they're back", () => {
    const { r } = ask((t, a) => ({ legs: "seated", close: t >= a + 12000 && t < a + 22000 }), "soft", 40000);
    const back = startOf(r, LINES.close)!;
    expect(back).toBeTruthy();
    const again = r.events.filter((e) => e.event === "started" && e.text === ASK.ask);
    expect(again.length).toBe(2);
    expect(again[1].t).toBeGreaterThan(back.t);
  });

  it("staying seated without answering is accepted after SIT_ACCEPT_MS", () => {
    const { r, invite, askAt } = ask(() => ({ legs: "seated" }), "soft", 70000);
    expect(invite.choice).toBe("seated");
    expect(startOf(r, LINES.sit)!.t - askAt).toBeGreaterThanOrEqual(SIT_ACCEPT_MS.soft);
  });

  it("answered, then standing up while still being placed: praised, and the invite keeps the posture", () => {
    const invite = new StandInvite("soft", null);
    const g = new SetupGoal(new FirstLook(), invite);
    let askAt = Infinity;
    const r = simulate([g], STILL, {
      setup: camera((t) => ({ legs: t >= askAt + 25000 ? "standing" : "seated", hand: t >= askAt + 15000 && t < askAt + 17500 ? "up" : "down" })),
      onTick: (t) => { if (askAt === Infinity && g.view.failure?.id === "stand_choice") askAt = t; },
      maxMs: 40000,
    });
    expect(invite.choice).toBe("seated");
    expect(heard(r)).toContain(LINES.stoodLater);
    expect(invite.watch.get()).toBe("standing");
    expect(g.done()).toBe(false); // never placed in this scene
  });

  it("a click on 'stay seated' fills the ring and counts when full", () => {
    let clickAt: number | null = null;
    const { invite, g } = ask((t, a) => {
      if (clickAt === null && t >= a + 3000) clickAt = t;
      return { legs: "seated", click: clickAt };
    }, "soft", 30000);
    expect(invite.choice).toBe("seated");
    expect(g.view.clickDone).toBe(true);
  });
});
