import { describe, expect, it } from "vitest";
import { crossScore } from "./elbowToKnee";
import { crossFront, frameFromPixels } from "@/lib/testing/poses";
import { extractMovementFeatures } from "@/lib/biomechanics/extractMovementFeatures";

const feats = (b: ReturnType<typeof crossFront>) => extractMovementFeatures(frameFromPixels(b, 1280, 720, {}));

describe("v0.175.0: Standing Elbow to Knee's reading", () => {
  it("0 standing tall with the hands behind the head, about 100 knee to elbow, the other side untouched", () => {
    expect(crossScore(feats(crossFront(0)).rightKneeToLeftElbow)).toBeLessThan(10);
    expect(crossScore(feats(crossFront(1)).rightKneeToLeftElbow)).toBeGreaterThan(95);
    expect(crossScore(feats(crossFront(1)).leftKneeToRightElbow)).toBeLessThan(10);
    expect(feats(crossFront(1)).handsUp).toBe(true);
  });
  it("an arm hanging down can't count: the knee up to an elbow by the side reads 0, and the hands read down", () => {
    const b = crossFront(1);
    const el = b.left_elbow!;
    const down = { ...b, left_wrist: { x: el.x, y: el.y + 110 } };
    expect(crossScore(feats(down).rightKneeToLeftElbow)).toBe(0);
    expect(feats(down).handsUp).toBe(false);
  });
});
