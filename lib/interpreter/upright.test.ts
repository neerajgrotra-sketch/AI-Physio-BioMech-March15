import { describe, it, expect } from "vitest";
import { existsSync } from "fs";
import { uprightOk, UPRIGHT_LINE } from "./upright";
import { makeForm, settingsOf } from "./formSettings";
import { RepCoach, type RepCoachInput } from "@/lib/coaching/repCoach";
import { COACH_DEFAULTS } from "@/lib/coach/coachSettings";
import { FORM_KEYS } from "@/lib/testing/previewKeys";
import { repCueOf } from "@/lib/conductor/setVoice";
import { SHAKE_TAGS } from "@/lib/coach/nudge";

// v0.135.0 (run A-A80A615E: side bends with the arm over the head counted as arm raises).
const on = { uprightTiltDeg: 24, uprightLeanDeg: 12 };

describe("uprightOk", () => {
  it("judges the shoulders' tilt and the body's sideways lean, either way", () => {
    expect(uprightOk({ shoulderTiltDeg: 10, torsoLeanDeg: 4 }, on)).toBe(true);
    expect(uprightOk({ shoulderTiltDeg: 34, torsoLeanDeg: 11 }, on)).toBe(false); // the run's side bends
    expect(uprightOk({ shoulderTiltDeg: 12, torsoLeanDeg: -14 }, on)).toBe(false);
    expect(uprightOk({ shoulderTiltDeg: null, torsoLeanDeg: null }, on)).toBeNull();
  });
  it("is off when the exercise's settings don't set it (recordings made before)", () => {
    expect(uprightOk({ shoulderTiltDeg: 40, torsoLeanDeg: 20 }, makeForm({}))).toBeNull();
  });
  it("travels with the form settings, clamped", () => {
    const f = makeForm({ uprightTiltDeg: 99, uprightLeanDeg: 12 });
    expect(f).toMatchObject({ uprightTiltDeg: 60, uprightLeanDeg: 12 });
    expect(settingsOf(f)).toMatchObject({ uprightTiltDeg: 60, uprightLeanDeg: 12 });
    expect("uprightTiltDeg" in settingsOf(makeForm({}))).toBe(false);
  });
  it("the Coach Lab has it on by default, and the preview can replay it", () => {
    expect(COACH_DEFAULTS).toMatchObject({ uprightOn: true, uprightTiltDeg: 24, uprightLeanDeg: 12 });
    expect(FORM_KEYS.uprightTiltDeg!(20)).toEqual({ uprightTiltDeg: 20 });
    expect(FORM_KEYS.uprightOn!(false)).toEqual({ uprightTiltDeg: null, uprightLeanDeg: null });
    expect(makeForm({ ...makeForm(on), ...(FORM_KEYS.uprightOn!(false) as object) }).uprightTiltDeg).toBeUndefined();
  });
});

describe("Leena says it at the height, as a cue that can be a head shake", () => {
  const base: Omit<RepCoachInput, "nowMs" | "phase" | "metric"> = { target: 110, repCount: 0, repTarget: 6, elbowBent: false, wrongPlane: false, movement: "forward", side: "left", startThreshold: 50 };
  it("held leaning at the top: 'Keep your body upright'; not while still lifting", () => {
    const c = new RepCoach();
    const said: string[] = [];
    for (let k = 0; k < 15; k++) { const o = c.update({ ...base, nowMs: k * 100, phase: "lifting", metric: 90, notUpright: true }); if (o) said.push(o); }
    expect(said).not.toContain(UPRIGHT_LINE);
    for (let k = 15; k < 30; k++) { const o = c.update({ ...base, nowMs: k * 100, phase: "top", metric: 130, notUpright: true }); if (o) said.push(o); }
    expect(said).toContain(UPRIGHT_LINE);
    expect(repCueOf("upright")).toEqual({ kind: "cue", phases: ["lifting", "top"] });
    expect(SHAKE_TAGS.has("upright")).toBe(true);
  });
});

// The run itself, when its recording is here (never committed).
const REC = "lib/testing/recordings/A-A80A615E-4-shoulder_flexion_left.json.gz";
describe.skipIf(!existsSync(REC))("run A-A80A615E, Left Arm Raise", () => {
  it("the four side bends miss for posture; the two real raises still count", async () => {
    const { loadRecording } = await import("@/lib/testing/loadRecording");
    const { replayRecording } = await import("@/lib/testing/replay");
    const rec = loadRecording(REC);
    const r = replayRecording({ ...rec, settings: { ...rec.settings, ...on } });
    expect(r.repCount).toBe(2);
    expect(r.events.filter((e) => e.kind === "fail" && e.reason === "failed_balance")).toHaveLength(4);
  }, 120000);
});
