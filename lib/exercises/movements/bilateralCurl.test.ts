// v0.160.0 (the owner, after the curl run on 2026-12-28): Both Arms Bicep Curl. Side on, the far arm hides behind the
// body (seen in 1-2% of the owner's side-on frames), so the arm nearer the camera counts and the far arm is judged
// only when seen.
import { describe, expect, it } from "vitest";
import { pretendPlay, pretendPrescription } from "@/lib/testing/pretendPatient";
import { curlBoth, curlSide, type PixelBody } from "@/lib/testing/poses";
import { positionSetupFor } from "@/lib/positioning/positionCoach";
import { getMetricValue } from "@/lib/interpreter/movementInterpreter";
import { extractMovementFeatures } from "@/lib/biomechanics/extractMovementFeatures";
import { frameFromPixels } from "@/lib/testing/poses";

const SLUG = "elbow_flexion_bilateral";
const hideLeftArm = (b: PixelBody): PixelBody => { const o = { ...b }; delete o.left_elbow; delete o.left_wrist; return o; };

describe("Both Arms Bicep Curl", () => {
  it("is built as both arms, side on, either side towards the camera, upper body", () => {
    const p = pretendPrescription(SLUG);
    expect(p.side).toBe("both");
    expect(p.target.metric).toBe("bilateralElbowFlexionDeg");
    const s = positionSetupFor(p);
    expect(s.view).toBe("side");
    expect(s.coverage).toBe("upper_body");
  });

  it("reads the lower of the two arms when both are seen, the near one when the far one is hidden", () => {
    const f = (b: PixelBody) => extractMovementFeatures(frameFromPixels(b));
    expect(getMetricValue(f(curlBoth(120)), "bilateralElbowFlexionDeg")).toBeCloseTo(120, 0);
    expect(getMetricValue(f(hideLeftArm(curlSide(120, "right"))), "bilateralElbowFlexionDeg")).toBeCloseTo(120, 0);
    // One arm curled, the other seen hanging: the lower one (the hanging arm).
    expect(getMetricValue(f(curlSide(120, "right")), "bilateralElbowFlexionDeg")!).toBeLessThan(20);
  });

  it("counts by the near arm when the far arm is hidden", () => {
    const m = pretendPlay(SLUG, { reps: 3, body: (v) => hideLeftArm(curlSide(v, "right")) });
    expect(m.repCount).toBe(3);
  });

  it("does not count one arm curling while the other is seen hanging", () => {
    const m = pretendPlay(SLUG, { reps: 3, body: (v) => curlSide(v, "right") });
    expect(m.repCount).toBe(0);
  });
});
