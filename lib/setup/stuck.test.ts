import { describe, expect, it } from "vitest";
import { cleanStuck, kindOfKey, MOVES_FOR, PLACING_ANY_MS, PLACING_SAME_MS, STUCK_LOOKS, StuckWatch, stuckLine, stuckMove, movesText, stuckCheckOpen } from "@/lib/setup/stuck";
import { cleanVerdict, lookText, VisionWatch } from "@/lib/vision/look";

describe("StuckWatch (v0.94.0)", () => {
  it("placing: the same problem for 20 s with the patient in view, once per station", () => {
    const w = new StuckWatch();
    let fired = null;
    for (let t = 0; t <= PLACING_SAME_MS; t += 500) fired = w.placing(t, "front", true, false, "too_close", "Please move back a bit.") ?? fired;
    expect(fired).toMatchObject({ kind: "placing", key: "placing:front" });
    expect(fired!.detail).toMatch(/too_close.*Please move back/);
    let again = null;
    for (let t = 21_000; t <= 120_000; t += 500) again = w.placing(t, "front", true, false, "too_close") ?? again;
    expect(again).toBeNull();
  });

  it("placing: a changing problem only after 35 s unplaced; nothing while away or once placed", () => {
    const w = new StuckWatch();
    const ids = ["too_close", "turn_side", "fit_top"];
    let at: number | null = null;
    for (let t = 0; t <= PLACING_ANY_MS + 1000 && at === null; t += 500) if (w.placing(t, "front", true, false, ids[Math.floor(t / 10_000) % 3])) at = t;
    expect(at).toBe(PLACING_ANY_MS);
    const w2 = new StuckWatch();
    for (let t = 0; t <= 60_000; t += 500) expect(w2.placing(t, "front", t % 10_000 < 5000, false, "too_close")).toBeNull();
    const w3 = new StuckWatch();
    for (let t = 0; t <= 60_000; t += 500) expect(w3.placing(t, "front", true, t % 15_000 > 14_000, "too_close")).toBeNull();
  });

  it("calibration: the rest step after a nag, a refused lift; each once per check; at most STUCK_LOOKS a session", () => {
    const w = new StuckWatch();
    expect(w.calibration("c1", { rest: true, nags: 0, fails: 0, done: false })).toBeNull();
    expect(w.calibration("c1", { rest: true, nags: 1, fails: 0, done: false, arm: 41, other: 47 })).toMatchObject({ kind: "rest_still", key: "rest_still:c1" });
    expect(w.calibration("c1", { rest: true, nags: 2, fails: 0, done: false })).toBeNull();
    expect(w.calibration("c1", { rest: false, nags: 2, fails: 1, done: false, lastRefused: "both arms" })!.detail).toMatch(/refused \(both arms\)/);
    expect(w.calibration("c2", { rest: false, nags: 0, fails: 1, done: false })).not.toBeNull();
    expect(w.count).toBe(STUCK_LOOKS);
    expect(w.calibration("c3", { rest: false, nags: 0, fails: 1, done: false })).toBeNull();
    expect(new StuckWatch().calibration("c", { rest: true, nags: 1, fails: 1, done: true })).toBeNull();
  });
});

describe("the guardrails", () => {
  it("cleanStuck: unknown choices fall back; a line with degrees or too long is dropped", () => {
    expect(cleanStuck({ cause: "aliens", move: "fly", say: "Hi", detail: "x" })).toMatchObject({ cause: "unclear", move: "none", say: "Hi" });
    expect(cleanStuck({ cause: "in_hand", move: "say", say: "Lift to 90 degrees", detail: "" })!.say).toBeNull();
    expect(cleanStuck({ cause: "in_hand", move: "say", say: Array(30).fill("word").join(" "), detail: "" })!.say).toBeNull();
    expect(cleanStuck(null)).toBeNull();
  });
  it("stuckMove: only the moves the kind allows; a refused move keeps its line as a plain 'say'", () => {
    const a = cleanStuck({ cause: "natural_rest", move: "accept_rest", say: "That's fine, rest them just like that.", detail: "hands on lap" })!;
    expect(stuckMove("rest_still", a)!.move).toBe("accept_rest");
    const p = stuckMove("placing", a)!;
    expect(p.move).toBe("say");
    expect(p.refused).toMatch(/accept_rest isn't allowed/);
    expect(stuckMove("placing", { ...a, say: null })!.move).toBe("none");
    expect(stuckMove("lift_refused", { ...a, move: "say", say: null })!.move).toBe("none");
    for (const k of Object.keys(MOVES_FOR) as (keyof typeof MOVES_FOR)[]) expect(MOVES_FOR[k]).not.toContain("ease" as never);
  });
  it("words: the key's kind, the look's text, the log line", () => {
    expect(kindOfKey("rest_still:3:first:100")).toBe("rest_still");
    expect(kindOfKey("posture:1")).toBeNull();
    expect(movesText("lift_refused")).toMatch(/say, show_again, standard_settings, none/);
    const text = lookText({ why: "stuck", view: "front", posture: "seated", exercises: ["Right Arm Raise"], standing: false, detail: "a lift was refused", stuckKind: "lift_refused" });
    expect(text).toMatch(/set-up is stuck/);
    expect(text).toMatch(/ONE move from: say, show_again/);
    const a = cleanStuck({ cause: "in_hand", move: "say", say: "Could you put the phone down for a moment?", detail: "phone in right hand" })!;
    expect(stuckLine("placing", a, true)).toBe("placing is stuck; Leena's look: something in a hand (phone in right hand); asked in other words");
    expect(stuckLine("rest_still", { ...a, move: "accept_rest" }, false)).toMatch(/moment had passed/);
  });
  it("cleanVerdict keeps the stuck part; VisionWatch takes a stuck look past the gap, once per key", () => {
    const v = cleanVerdict({ ok: true, issues: [], scene: "s", say: "", stuck: { cause: "in_hand", move: "say", say: "Put the phone down, please.", detail: "phone" } });
    expect(v!.stuck).toMatchObject({ cause: "in_hand", move: "say" });
    expect(cleanVerdict({ ok: true, issues: [], scene: "s", say: "" })!.stuck).toBeUndefined();
    const vw = new VisionWatch();
    expect(vw.placed(0, "front")).not.toBeNull();
    expect(vw.stuck(1000, "placing:front", "d")).toBeNull(); // the first look still in flight
    vw.done();
    expect(vw.stuck(1000, "placing:front", "d")).toMatchObject({ why: "stuck", key: "placing:front" });
    vw.done();
    expect(vw.stuck(2000, "placing:front", "d")).toBeNull();
  });
});

describe("stuckCheckOpen (v0.113.0, run A-AF4BADA2)", () => {
  it("a calibration look's answer is for the check it was asked about, while that check still runs", () => {
    const left = { stage: "intro" }, right = { stage: "intro" };
    expect(stuckCheckOpen(left, left)).toBe(true);
    // That run: the left arm's check gave up, the right arm's began, and the look about the left arm came back.
    expect(stuckCheckOpen(left, right)).toBe(false);
    expect(stuckCheckOpen({ stage: "done" }, null)).toBe(false);
    const done = { stage: "done" };
    expect(stuckCheckOpen(done, done)).toBe(false);
    expect(stuckCheckOpen(null, right)).toBe(false); // not asked about a check (or forgotten): nothing done
  });
});
