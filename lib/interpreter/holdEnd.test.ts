// v0.125.1 (run A-C6F01AAD, Right Leg Straighten): holds lowered at 2.7-2.9 s of a 3 s hold, as the count ended,
// were all failed_hold. A hold lowered within HOLD_END_GRACE_MS of its end, the form right, now counts.
import { describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import { HOLD_END_GRACE_MS, createInitialRepState, updateRepState } from "@/lib/interpreter/repStateMachine";
import { makeForm } from "@/lib/interpreter/formSettings";
import { loadRecording } from "@/lib/testing/loadRecording";
import { decodeFrames } from "@/lib/testing/recording";
import { replay } from "@/lib/testing/replay";
import type { ExercisePrescription } from "@/lib/types/exercise";

describe("v0.125.1 a hold lowered within HOLD_END_GRACE_MS of its end counts (run A-C6F01AAD's knee)", () => {
  const knee = "lib/testing/recordings/A-C6F01AAD-8-knee_extension_right.json.gz";
  it.runIf(existsSync(knee))("the knee's 2.7-2.9 s holds, once the person check lets them through, count", () => {
    const rec = loadRecording(knee);
    const d = decodeFrames(rec);
    const p = { ...rec.prescription, form: makeForm(rec.settings) };
    const r = replay(p, d.map((x) => x.frame), { positioned: (i) => d[i].positioned, repHold: (i) => d[i].repHold,
      world3d: (i) => d[i].world3d, frozen: () => false, people: (i) => d[i].frozen });
    expect(r.repCount).toBeGreaterThanOrEqual(3);
    expect(HOLD_END_GRACE_MS).toBe(500);
  }, 60000);
});

const knee = {
  id: "knee_extension_right", side: "right", name: "Right Leg Straighten", startThreshold: 105, targetThreshold: 150, finishThreshold: 100,
  repTarget: 6, hold: { required: true, durationMs: 3000 },
  target: { metric: "rightKneeExtensionDeg", tolerance: 0, targetValue: 150 }, form: makeForm({}),
} as unknown as ExercisePrescription;

/** Straighten to 160 (above the line from about 0.55 s), stay `stayMs` from there, then bend back: what was said. */
function attempt(stayMs: number) {
  let rep = createInitialRepState();
  const pts: Array<[number, number]> = [[0, 80], [600, 160], [600 + stayMs, 160], [1000 + stayMs, 80], [2500 + stayMs, 80]];
  let out = "none";
  for (let k = 0; k < pts.length - 1; k++) {
    const [ta, va] = pts[k], [tb, vb] = pts[k + 1];
    for (let t = ta; t < tb; t += 33) {
      rep = updateRepState(rep, va + (vb - va) * ((t - ta) / (tb - ta)), knee, t, true, true, true, null);
      if (rep.justCompletedRep) out = "rep";
      if (rep.justFailedRep) out = rep.lastRepEvaluation.reason ?? "fail";
    }
  }
  return out;
}

describe("v0.125.1 the end of a hold", () => {
  it("lowered 0.3 s early counts; a second early is still too short", () => {
    expect(attempt(3000)).toBe("rep");
    expect(attempt(2700)).toBe("rep");
    expect(attempt(2000)).toBe("failed_hold");
  });
});
