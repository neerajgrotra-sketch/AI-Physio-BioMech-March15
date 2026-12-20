// v0.121.0 (run A-22AEC991, the fifth): Arm Out let forward raises count, a re-check in Arm Out asked for forward lifts,
// and a miss on direction was told "hold it for the full three seconds".
import { describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { createInitialRepState, updateRepState } from "@/lib/interpreter/repStateMachine";
import { makeForm } from "@/lib/interpreter/formSettings";
import { planFor, reachChecksFor } from "@/lib/session/scanPlan";
import { countdownBeats, countdownLine } from "@/lib/voice/countdown";
import { loadRecording } from "@/lib/testing/loadRecording";
import { replayRecording } from "@/lib/testing/replay";
import type { ExercisePrescription } from "@/lib/types/exercise";

const rx = {
  id: "shoulder_abduction_right", side: "right", name: "Right Arm Out", startThreshold: 35, targetThreshold: 100, finishThreshold: 30,
  repTarget: 6, hold: { required: true, durationMs: 3000 },
  target: { metric: "rightShoulderAbductionDeg", tolerance: 3, targetValue: 100 }, form: makeForm({}),
} as unknown as ExercisePrescription;

/** Up to 170, held `heldMs`, the form issue seen only once holding, then down; 30 frames a second. */
function lift(issue: "plane" | "elbow" | null, heldMs: number) {
  let rep = createInitialRepState();
  const pts: Array<[number, number]> = [[0, 10], [600, 170], [600 + heldMs, 170], [1400 + heldMs, 10], [2400 + heldMs, 10]];
  let reason: string | null = null;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ta, va] = pts[i], [tb, vb] = pts[i + 1];
    for (let t = ta; t < tb; t += 33) {
      const v = va + (vb - va) * ((t - ta) / (tb - ta));
      rep = updateRepState(rep, v, rx, t, true, true, true, rep.phase === "holding" || (t > 700 && v > 60) ? issue : null); // the verdict arrives once the hold has started, as live
      if (rep.justFailedRep) reason = rep.lastRepEvaluation.reason;
    }
  }
  return reason;
}

describe("a miss on direction is called a miss on direction", () => {
  it("an arm lifted the wrong way and lowered inside the slip grace is failed_form, not failed_hold", () => {
    expect(lift("plane", 300)).toBe("failed_form");
    expect(lift(null, 300)).toBe("failed_hold");
  });
});

describe("a check is for the movement of the exercise it runs in", () => {
  const plans = reachChecksFor([{ slug: "shoulder_flexion_left", side: "left" }, { slug: "shoulder_abduction_left", side: "left" }]);
  it("the planned checks keep the session's first movement; a re-check in Arm Out is out to the side", () => {
    expect(plans[0].kind).toBe("forward");
    expect(planFor(plans[0], "shoulder_flexion_left").kind).toBe("forward");
    expect(planFor(plans[0], "shoulder_abduction_left")).toEqual({ kind: "side", side: "left" });
    expect(planFor(plans[0], "knee_extension_left")).toBe(plans[0]);
  });
});

describe("the browser voice says the count a beat a second", () => {
  it("splits a countdown into its beats, and nothing else", () => {
    expect(countdownBeats(countdownLine(3, true))).toEqual(["Hold", "3", "2", "1"]);
    expect(countdownBeats(countdownLine(2, true))).toEqual(["Hold", "2", "1"]);
    expect(countdownBeats(countdownLine(5, true))).toEqual(["Hold", "5", "4", "3", "2", "1"]);
    expect(countdownBeats(countdownLine(3, false))).toEqual(["Hold", "3", "2", "1"]);
    expect(countdownBeats("Hold it at the top for three full seconds.")).toBeNull();
  });
});

const DIR = join(__dirname, "../testing/recordings");
const at = (f: string) => join(DIR, f);
describe.skipIf(!existsSync(at("A-22AEC991-4-shoulder_abduction_right.json.gz")))("run A-22AEC991 (the fifth): Arm Out recordings", () => {
  it("Right Arm Out: the four quick forward raises are misses on direction; none counts", () => {
    const out = replayRecording(loadRecording(at("A-22AEC991-4-shoulder_abduction_right.json.gz")));
    const t = (e: { t: number }) => e.t / 1000;
    const forward = [[16, 19.6], [30.4, 33.6], [45.4, 50.5], [50.8, 54.5]];
    for (const [a, b] of forward) {
      const inside = out.events.filter((e) => t(e) > a && t(e) < b);
      expect(inside.some((e) => e.kind === "rep"), `lift ${a}-${b}`).toBe(false);
      expect(inside.some((e) => e.kind === "fail" && e.reason === "failed_form"), `lift ${a}-${b}`).toBe(true);
    }
  });
  it.skipIf(!existsSync(at("A-22AEC991-5-shoulder_abduction_bilateral.json.gz")))("Both Arms Out: the forward raise made before the reps opened does not count", () => {
    const out = replayRecording(loadRecording(at("A-22AEC991-5-shoulder_abduction_bilateral.json.gz")));
    expect(out.events[0]).toMatchObject({ kind: "fail", reason: "failed_form" });
  });
});

describe("v0.123.0: Arm Out checks the elbow, as Arm Raise does", () => {
  it("an Arm Out lift held with the elbow bent is a bent-elbow miss, and the direction comes first", async () => {
    const { interpretMovement } = await import("@/lib/interpreter/movementInterpreter");
    const { emptyMovementFeatures } = await import("@/lib/biomechanics/extractMovementFeatures");
    let rep = createInitialRepState();
    let reason: string | null = null;
    for (let t = 0; t < 7000; t += 33) {
      const v = t < 600 ? 10 + t / 4 : t < 4000 ? 160 : Math.max(10, 160 - (t - 4000) / 4);
      const f = { ...emptyMovementFeatures(), rightShoulderAbductionDeg: v, rightArmElevationDeg: Math.min(v, 120), rightArmOutShare: 0.9, rightElbowBent: t > 700 };
      const out = interpretMovement(rep, f as any, rx, { timestampMs: t, personDetected: true, balanceOk: true, activeMetricValue: null });
      rep = out.repState;
      if (rep.justFailedRep) reason = rep.lastRepEvaluation.reason;
      expect(rep.justCompletedRep).toBe(false);
    }
    expect(reason).toBe("failed_straight_arm");
  });
});
