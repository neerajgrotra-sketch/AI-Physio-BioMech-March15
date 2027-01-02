// docs/LEENA_SKELETON.md, PR C: the guide figure's pose from the move library, driven by its one number.
import { describe, expect, it } from "vitest";
import { figurePose, FOLLOW } from "./figurePose";
import { getAngle } from "./moves";
import { BONES, pointsOf, SPINE_SEGS, TOP_CURVE } from "./skeleton";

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

  // v0.163.0 (the owner: "it will look more flexible, especially with the spine, but I really didn't see a huge
  // difference"): the spine is a curve in segments, the hips shift out the other way standing (not seated).
  it("the side bend curves the spine in segments, the hips-to-neck line keeping the angle", () => {
    const b = pointsOf(fp({ movement: "bend", armDeg: 15, targetDeg: 15, side: "right" }));
    expect(b.spine).toHaveLength(SPINE_SEGS + 1);
    expect(b.spine[0]).toEqual(b.pelvis);
    expect(b.spine[SPINE_SEGS]).toEqual(b.neck);
    const ang = (a: { x: number; y: number }, c: { x: number; y: number }) => (Math.atan2(c.x - a.x, a.y - c.y) * 180) / Math.PI;
    // The line the camera measures, hips to neck: the bend's angle.
    expect(ang(b.pelvis, b.neck)).toBeCloseTo(15, 4);
    // Each segment turns further than the one under it (a C, not a straight trunk tipping over).
    const segs = b.spine.slice(1).map((q, i) => ang(b.spine[i], q));
    for (let i = 1; i < segs.length; i++) expect(segs[i]).toBeGreaterThan(segs[i - 1] + 3);
    // The hips shift out the other way (to the left for a bend to the right), the feet staying about where they were.
    const stand = pointsOf(fp({ movement: "bend", armDeg: 0, targetDeg: 15, side: "right" }));
    expect(b.pelvis.x).toBeLessThan(stand.pelvis.x - 0.02);
    expect(Math.abs(b.ankle.r.x - stand.ankle.r.x)).toBeLessThan(0.04);
    // Seated, the hips stay on the chair.
    expect(pointsOf(fp({ movement: "bend", armDeg: 15, targetDeg: 15, side: "right", seated: true })).pelvis.x).toBe(0);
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

describe("v0.175.0: the elbow to knee figure", () => {
  it("starts with the hands behind the head and ends knee to elbow, mirrored for the left", () => {
    const at = (armDeg: number, side: "right" | "left") => figurePose({ movement: "cross", armDeg, targetDeg: 1, side, seated: false });
    const rest = at(0, "right"), top = at(1, "right"), left = at(1, "left");
    expect(rest.r?.shoulderAbd).toBeGreaterThan(100);          // hands up behind the head
    expect(rest.r?.hipFlex ?? 0).toBeLessThan(5);                // standing
    expect(top.r?.hipFlex).toBeGreaterThan(100);                 // the right knee up
    expect(top.r?.hipER).toBeGreaterThan(0);                     // with the hip rotation
    expect(top.trunk?.turn).toBeGreaterThan(30);                 // the trunk turned
    expect(left.l?.hipFlex).toBeGreaterThan(100);
    expect(left.trunk?.turn).toBeLessThan(-30);
  });
});
