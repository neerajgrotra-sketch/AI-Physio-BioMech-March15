import { afterEach, describe, expect, it } from "vitest";
import { TUNING, TUNING_DEFAULTS, applyTuning, resetTuning, tuningOf } from "./tuning";
import { COACH_DEFAULTS, COACH_SETTING_DEFS, resolveCoachSettings } from "./coachSettings";
import { Nudger } from "./nudge";
import { StuckExplainer } from "@/lib/session/stuckExplain";
import { greetingOk } from "./opening";
import { bendArmOk } from "@/lib/exercises/bendArm";
import { easedOver } from "@/lib/exercises/sideBendFlow";
import { makeForm, settingsOf } from "@/lib/interpreter/formSettings";

afterEach(() => resetTuning());

describe("v0.130.0 (the owner: \"we should be building these as settings … to fine tune\"): Leena's numbers in the Coach Lab", () => {
  it("the Coach Lab's defaults are the values the modules were tuned to", () => {
    expect(tuningOf(COACH_DEFAULTS)).toEqual(TUNING_DEFAULTS);
    for (const k of ["quietCorrectionSeconds", "holdCountFinishSeconds", "stuckTriedSeconds", "armOverLine", "armOverFloor"])
      expect(COACH_SETTING_DEFS.find((d) => d.key === k)?.group).toBe("How Leena coaches");
  });

  it("a saved value changes what Leena does: no repeat window, no explanations, a shorter greeting", () => {
    applyTuning({ ...COACH_DEFAULTS, quietCorrectionSeconds: 0, stuckExplainOn: false, greetingMaxWords: 15 });
    const n = new Nudger();
    n.shakeOnSaid("plane", { now: 0, phase: "lifting", countedAt: -1e9 });
    expect(n.decide("plane", { now: 5000, phase: "lifting", countedAt: -1e9 })).toBe("say");   // always said
    const x = new StuckExplainer();
    let any = null;
    for (let t = 0; t < 60000; t += 100) any ??= x.update(t, { tried: { placement: t }, holds: ["placement"], judged: false, peak: null, start: 1, target: 2 });
    expect(any).toBeNull();
    expect(greetingOk(Array(20).fill("word").join(" "), [])).toBe(false);
    resetTuning();
    expect(TUNING).toEqual(TUNING_DEFAULTS);
  });

  it("values stay in range; the floor never above the line", () => {
    const s = resolveCoachSettings({ quietCorrectionSeconds: 999, armOverLine: 0.5, armOverFloor: 0.8 });
    expect(s.quietCorrectionSeconds).toBe(60);
    expect(s.armOverFloor).toBe(0.5);
  });

  it("the side bend arm goes with the exercise's form (recordings keep it)", () => {
    const f = makeForm({ bendArmOver: true, bendOverLine: 0.7, bendOverFloor: 0.6 });
    const hand = (v: number) => ({ leftWristOverHead: v, rightWristOverHead: 0, leftWristToShoulderDy: 0.3, rightWristToShoulderDy: 0 });
    expect(bendArmOk(hand(0.6), "right", f)).toBe(false);
    expect(bendArmOk(hand(0.6), "right", makeForm({ bendArmOver: true }))).toBe(true);
    expect(settingsOf(f)).toMatchObject({ bendOverLine: 0.7, bendOverFloor: 0.6 });
    expect(easedOver(0.7, 0.5, 0.6)).toBe(0.6);
    expect(easedOver(0.55, 0.5, 0.55)).toBeNull();   // floor = line: never eases
  });
});
