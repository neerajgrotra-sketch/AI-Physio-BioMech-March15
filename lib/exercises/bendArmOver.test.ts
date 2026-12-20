// v0.124.0 (run A-C6F01AAD, the owner: "leena did not care if the arm was proper over the head.. it should be a
// setting in the exercise"): the Watch for tick "arm_over" makes a side bend's hold need the hand over the head.
import { describe, it, expect } from "vitest";
import { existsSync } from "node:fs";
import { loadRecording } from "@/lib/testing/loadRecording";
import { replayRecording } from "@/lib/testing/replay";
import { bendArmOk, bendArmOver, OVER_HEAD } from "@/lib/exercises/bendArm";
import { defaultWatch } from "@/lib/brief/watchFor";

const dir = "lib/testing/recordings";
const run = (file: string, over: boolean) => {
  const rec = loadRecording(`${dir}/${file}`);
  return replayRecording({ ...rec, settings: { ...rec.settings, bendArmUp: true, bendArmOver: over } } as typeof rec);
};
const counted = (r: ReturnType<typeof run>) => r.events.filter((e) => e.kind === "rep").length;
const formMisses = (r: ReturnType<typeof run>) => r.events.filter((e) => e.kind === "fail" && e.reason === "failed_form").length;

describe("v0.124.0 side bends: the arm up and over the head", () => {
  it("over the head, above the shoulder or not checked, by the exercise's settings", () => {
    const f = { leftWristOverHead: 0.3, rightWristOverHead: 0.8, leftWristToShoulderDy: 0.1, rightWristToShoulderDy: 0.1 };
    expect(bendArmOver(f, "right")).toBe(false); // leaning right: the left arm reaches over, by the ear
    expect(bendArmOver(f, "left")).toBe(true);
    expect(bendArmOk(f, "right", { bendArmUp: true, bendArmOver: true })).toBe(false);
    expect(bendArmOk(f, "right", { bendArmUp: true })).toBe(true); // above the shoulder is enough without the tick
    expect(bendArmOk(f, "right", { bendArmUp: false })).toBe(true);
    expect(bendArmOk({ leftWristOverHead: null, rightWristOverHead: null, leftWristToShoulderDy: null, rightWristToShoulderDy: null }, "right", { bendArmUp: true, bendArmOver: true })).toBeNull();
    expect(OVER_HEAD).toBe(0.55);
  });

  it("ticked by default for side bends", () => {
    expect(defaultWatch("standing_side_bend_right")[0]).toBe("arm_over");
  });

  const owner = "A-C6F01AAD-6-standing_side_bend_right.json.gz";
  it.runIf(existsSync(`${dir}/${owner}`))("the run's hand-by-the-ear side bends no longer count with the tick", () => {
    const before = run(owner, false), after = run(owner, true);
    expect(counted(before)).toBe(6);
    // v0.128.0: the first ones are missed and coached; then Leena eases the line once, out loud and logged
    // (lib/exercises/sideBendFlow.ts easedOver, never under ARM_FLOOR), and the later ones may count.
    expect(formMisses(after)).toBeGreaterThan(0);
    expect(counted(after)).toBeLessThan(counted(before));
    const ease = after.bends.find((b) => b.kind === "armEase");
    expect(ease).toBeTruthy();
    for (const e of after.events.filter((x) => x.kind === "rep")) expect(e.t).toBeGreaterThan(ease!.t);
  }, 60000);

  const full = "A-80B599BE-6-standing_side_bend_right.json.gz";
  it.runIf(existsSync(`${dir}/${full}`))("full reaches over the head still count with the tick", () => {
    expect(counted(run(full, true))).toBe(counted(run(full, false)));
  }, 60000);
});
