import { describe, expect, it } from "vitest";
import { SideBendFlow, easedOver, armEaseLine, ARM_FLOOR, MAX_EASES } from "@/lib/exercises/sideBendFlow";
import { OVER_HEAD, bendArmOk } from "@/lib/exercises/bendArm";
import { makeForm, formOf } from "@/lib/interpreter/formSettings";
import type { ExercisePrescription } from "@/lib/types/exercise";

// v0.128.0 (run A-E8A38423, the owner: "patient struggle to meet the exercise and leena could not make adjustments"):
// the reaching hand, 0.4-0.7 over the head against the 0.55 line, kept dipping under it; the line now eases.
const presc = () => ({ id: "standing_side_bend_right", side: "right", startThreshold: 8, targetThreshold: 15,
  target: { metric: "sideBendRightDeg" }, form: makeForm({ bendArmOver: true }) } as unknown as ExercisePrescription);
const rep = (phase: string, failed = false, reason = "failed_form") =>
  ({ phase, justFailedRep: failed, justCompletedRep: false, lastRepEvaluation: { outcome: failed ? "fail" : "none", reason: failed ? reason : null } }) as never;
const arm = (v: number) => ({ leftWristOverHead: v, rightWristOverHead: 0, leftWristToShoulderDy: 0.3, rightWristToShoulderDy: -0.2 });

function attempt(flow: SideBendFlow, p: ExercisePrescription, t0: number, armAt: (k: number) => number, failed = true) {
  const out = [];
  for (let k = 0; k < 30; k++) out.push(...flow.update(rep("top"), p, 16, arm(armAt(k)), t0 + k * 33));
  out.push(...flow.update(rep("ready", failed), p, 6, arm(0.1), t0 + 30 * 33));
  return out;
}

describe("v0.128.0: the arm over the head eases on a side bend", () => {
  it("easedOver: a little under the hand's usual height, at least a step, never under the floor", () => {
    expect(easedOver(OVER_HEAD, 0.5)).toBe(0.4);
    expect(easedOver(OVER_HEAD, 0.3)).toBe(ARM_FLOOR);  // never under the floor
    expect(easedOver(ARM_FLOOR, 0.2)).toBeNull();
    expect(easedOver(OVER_HEAD, 0.9)).toBe(0.45);     // a dip from a high reach: one step
  });

  it("a miss with the hand under the line at the top lowers it (the reaching arm is the left for a right bend), not under the floor", () => {
    const p = presc(); const flow = new SideBendFlow(p);
    const a = attempt(flow, p, 0, (k) => (k % 2 ? 0.5 : 0.45));
    expect(a).toEqual([{ kind: "armEase", from: OVER_HEAD, to: 0.4, usual: 0.5, n: 1 }]);
    expect(formOf(p).bendOverMin).toBe(0.4);
    expect(bendArmOk(arm(0.42), "right", formOf(p))).toBe(true);
    expect(attempt(flow, p, 5000, () => 0.3)).toEqual([]);
    expect(formOf(p).bendOverMin).toBe(ARM_FLOOR);
    expect(MAX_EASES).toBe(2);
    expect(armEaseLine(1)).toMatch(/doesn't need to go any further/);
  });

  it("not when the hand was over the line, nor a counted rep, nor without the over-the-head check", () => {
    const p = presc(); const flow = new SideBendFlow(p);
    expect(attempt(flow, p, 0, () => 0.7)).toEqual([]);
    expect(attempt(flow, p, 5000, () => 0.4, false)).toEqual([]);
    const q = presc(); q.form = makeForm({ bendArmOver: false, bendArmUp: true });
    expect(attempt(new SideBendFlow(q), q, 0, () => 0.1)).toEqual([]);
    const c = presc(); c.form = makeForm({ bendArmOver: true, easeFloorPct: 100 });   // the clinic allows no easing
    expect(attempt(new SideBendFlow(c), c, 0, () => 0.45)).toEqual([]);
  });
});
