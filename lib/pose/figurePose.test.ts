// docs/LEENA_SKELETON.md, PR C: the guide figure's pose from the move library, driven by its one number.
import { describe, expect, it } from "vitest";
import { figurePose, FOLLOW } from "./figurePose";
import { getAngle } from "./moves";
import { BONES, pointsOf, TOP_CURVE } from "./skeleton";

const fp = (over: Partial<Parameters<typeof figurePose>[0]>) =>
  figurePose({ movement: "forward", armDeg: 4, targetDeg: 150, side: "right", seated: false, ...over });

describe("the figure follows its number", () => {
  it("arm raise: the number is the shoulder's angle, exactly; the other arm rests", () => {
    const p = fp({ armDeg: 90 });
    expect(getAngle(p, "r.shoulderFlex")).toBe(90);
    expect(getAngle(p, "l.shoulderFlex")).toBe(4);
    expect(pointsOf(p).wr.r.y).toBeCloseTo(0.55, 6);
  });

  it("left is the mirror image, and both arms take their own numbers", () => {
    expect(getAngle(fp({ armDeg: 120, side: "left" }), "l.shoulderFlex")).toBe(120);
    expect(getAngle(fp({ armDeg: 120, side: "left" }), "r.shoulderFlex")).toBe(4);
    const b = fp({ armDeg: 120, armDegLeft: 60, side: "both" });
    expect(getAngle(b, "r.shoulderFlex")).toBe(120);
    expect(getAngle(b, "l.shoulderFlex")).toBe(60);
  });

  it("arm out and the curl follow their joints", () => {
    expect(getAngle(fp({ movement: "side", armDeg: 100 }), "r.shoulderAbd")).toBe(100);
    expect(getAngle(fp({ movement: "curl", armDeg: 70 }), "r.elbowFlex")).toBe(70);
    const both = fp({ movement: "curl", armDeg: 100, armDegLeft: 40, side: "both" });
    expect([getAngle(both, "r.elbowFlex"), getAngle(both, "l.elbowFlex")]).toEqual([100, 40]);
  });

  it("seated or standing, whatever the move was made as", () => {
    const s = fp({ armDeg: 90, seated: true });
    expect(getAngle(s, "r.hipFlex")).toBe(90); expect(getAngle(s, "r.kneeFlex")).toBe(90);
    // The resting arm lies along the thigh seated.
    expect(getAngle(s, "l.shoulderFlex")).toBe(25); expect(getAngle(s, "l.elbowFlex")).toBe(65);
    expect(getAngle(s, "r.shoulderFlex")).toBe(90);
  });

  it("knee: the number is the knee's interior angle (90 bent, 180 straight)", () => {
    expect(getAngle(fp({ movement: "knee", armDeg: 90, seated: true }), "r.kneeFlex")).toBe(90);
    expect(getAngle(fp({ movement: "knee", armDeg: 180, seated: true }), "r.kneeFlex")).toBe(0);
    expect(pointsOf(fp({ movement: "knee", armDeg: 180, seated: true })).ankle.r.y).toBeCloseTo(1.55, 6);
  });

  it("sit to stand: 0 seated, 1 standing over the feet, which stay planted", () => {
    const a0 = pointsOf(fp({ movement: "stand", armDeg: 0, seated: true }));
    const a1 = pointsOf(fp({ movement: "stand", armDeg: 1, seated: true }));
    const half = pointsOf(fp({ movement: "stand", armDeg: 0.5, seated: true }));
    expect(a0.knee.r.y).toBeCloseTo(a0.hip.r.y, 6);
    expect(a1.ankle.r.y - a1.hip.r.y).toBeCloseTo(BONES.thigh + BONES.shin, 3);
    for (const b of [a1, half]) { expect(b.ankle.r.y).toBeCloseTo(a0.ankle.r.y, 5); expect(b.ankle.r.z).toBeCloseTo(a0.ankle.r.z, 5); }
    // Half way the trunk leans forward.
    expect(half.neck.z).toBeGreaterThan(half.pelvis.z + 0.3);
  });

  it("side bend: the number is the trunk's tilt; the reaching arm is up by half the target", () => {
    const p = fp({ movement: "bend", armDeg: 15, targetDeg: 30 });
    expect(getAngle(p, "trunk.side")).toBe(15);
    const peakArm = getAngle(FOLLOW.bend.move.keys[1].pose, "l.shoulderAbd");
    expect(getAngle(p, "l.shoulderAbd")).toBe(peakArm);
    // The bend-side arm follows the trunk, not the arm (it doesn't swing out half way).
    expect(getAngle(p, "r.shoulderAbd")).toBeLessThan(getAngle(FOLLOW.bend.move.keys[1].pose, "r.shoulderAbd"));
    // The spine curves: the shoulder line tilts more than the hips-to-neck line.
    const b = pointsOf(p);
    const tilt = (Math.atan2(b.sh.r.y - b.sh.l.y, b.sh.r.x - b.sh.l.x) * 180) / Math.PI;
    expect(tilt).toBeCloseTo(15 * TOP_CURVE, 4);
    // A left bend is the mirror image.
    expect(getAngle(fp({ movement: "bend", armDeg: 15, targetDeg: 30, side: "left" }), "trunk.side")).toBe(-15);
  });

  it("every figure draws at every number in its range", () => {
    for (const movement of ["forward", "side", "curl", "knee", "stand", "bend"] as const) {
      const [lo, hi] = movement === "knee" ? [60, 185] : movement === "stand" ? [0, 1] : movement === "bend" ? [0, 60] : [0, 180];
      for (let k = 0; k <= 10; k++) {
        const b = pointsOf(fp({ movement, armDeg: lo + ((hi - lo) * k) / 10, seated: movement === "knee", side: k % 2 ? "left" : "both" }));
        expect(Number.isFinite(b.wr.l.x + b.ankle.r.y + b.head.z)).toBe(true);
      }
    }
  });
});
