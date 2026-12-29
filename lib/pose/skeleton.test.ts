// docs/LEENA_SKELETON.md, PR A: the skeleton's points, checked against today's drawing (lib/pose/exampleCard.ts) and
// against what each clinical angle should do.
import { describe, expect, it } from "vitest";
import { BONES, LIMITS, SEATED, STANDING, clampPose, mirrorPose, pointsOf, type P3, type Pose } from "./skeleton";
import { bones, drawStick, project } from "./stickFigure";

const near = (a: P3, b: P3, d = 1e-6) => {
  expect(a.x).toBeCloseTo(b.x, 5); expect(a.y).toBeCloseTo(b.y, 5); expect(a.z).toBeCloseTo(b.z, 5);
  void d;
};
const rad = (d: number) => (d * Math.PI) / 180;
const len = (a: P3, b: P3) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

describe("the skeleton matches today's drawing", () => {
  it("standing tall: shoulders, hips, head, knees and ankles where exampleCard puts them", () => {
    const b = pointsOf(STANDING);
    near(b.sh.r, { x: 0.36, y: 0.55, z: 0 }); near(b.sh.l, { x: -0.36, y: 0.55, z: 0 });
    near(b.hip.r, { x: 0.2, y: 1.55, z: 0 }); near(b.hip.l, { x: -0.2, y: 1.55, z: 0 });
    near(b.head, { x: 0, y: 0.15, z: 0.02 });
    near(b.knee.r, { x: 0.2, y: 2.3, z: 0 }); near(b.ankle.r, { x: 0.2, y: 3.05, z: 0 });
    // The arms hang 4° forward (exampleCard's restDeg standing).
    near(b.el.r, { x: 0.36, y: 0.55 + 0.58 * Math.cos(rad(4)), z: 0.58 * Math.sin(rad(4)) });
    near(b.wr.r, { x: 0.36, y: 0.55 + 1.1 * Math.cos(rad(4)), z: 1.1 * Math.sin(rad(4)) });
    // The foot points forward from the ankle.
    near(b.toe.r, { x: 0.2, y: 3.05, z: BONES.foot });
  });

  it("seated: the knees out in front at hip height, the shins straight down (exampleCard's seated legs)", () => {
    const b = pointsOf(SEATED);
    near(b.knee.r, { x: 0.2, y: 1.55, z: 0.75 }); near(b.ankle.r, { x: 0.2, y: 2.3, z: 0.75 });
    near(b.toe.l, { x: -0.2, y: 2.3, z: 0.75 + BONES.foot });
  });

  it("the bones keep their lengths in any pose", () => {
    const b = pointsOf({ r: { shoulderFlex: 120, shoulderAbd: 40, shoulderER: 50, elbowFlex: 70, hipFlex: 60, hipAbd: 20, kneeFlex: 80 }, trunk: { lean: 20, side: 10, turn: 15 } });
    expect(len(b.sh.r, b.el.r)).toBeCloseTo(BONES.upper, 6);
    expect(len(b.el.r, b.wr.r)).toBeCloseTo(BONES.fore, 6);
    expect(len(b.hip.r, b.knee.r)).toBeCloseTo(BONES.thigh, 6);
    expect(len(b.knee.r, b.ankle.r)).toBeCloseTo(BONES.shin, 6);
    expect(len(b.ankle.r, b.toe.r)).toBeCloseTo(BONES.foot, 6);
  });
});

describe("each angle does what its name says", () => {
  // v0.165.0: hip rotation, seen with the knee bent: turned out takes the foot in toward the other leg.
  it("hip rotation out takes the foot in, rotation in takes it out (each side its own way)", () => {
    const seat = { hipFlex: 90, kneeFlex: 90 };
    const base = pointsOf({ r: seat, l: seat });
    const out = pointsOf({ r: { ...seat, hipER: 30 }, l: { ...seat, hipER: 30 } });
    const inn = pointsOf({ r: { ...seat, hipER: -30 }, l: { ...seat, hipER: -30 } });
    expect(out.ankle.r.x).toBeLessThan(base.ankle.r.x - 0.1);   // the right foot in, toward the left
    expect(out.ankle.l.x).toBeGreaterThan(base.ankle.l.x + 0.1); // the left foot in, toward the right
    expect(inn.ankle.r.x).toBeGreaterThan(base.ankle.r.x + 0.1);
    expect(out.knee.r).toEqual(base.knee.r);                   // the thigh stays where it is
    // A straight leg barely changes (only the foot turns).
    expect(pointsOf({ r: { hipER: 40 } }).ankle.r.x).toBeCloseTo(pointsOf({}).ankle.r.x, 6);
  });

  it("shoulder flexion 90: the arm straight out in front at shoulder height; 180 straight up", () => {
    const b = pointsOf({ r: { shoulderFlex: 90 } });
    near(b.wr.r, { x: 0.36, y: 0.55, z: 1.1 });
    near(pointsOf({ r: { shoulderFlex: 175 } }).wr.r, { x: 0.36, y: 0.55 - 1.1 * Math.cos(rad(5)), z: 1.1 * Math.sin(rad(5)) });
  });

  it("shoulder extension: the arm goes back", () => {
    expect(pointsOf({ r: { shoulderFlex: -40 } }).wr.r.z).toBeLessThan(-0.6);
  });

  it("abduction 90: the arm out to the side, each side away from the body", () => {
    near(pointsOf({ r: { shoulderAbd: 90 } }).wr.r, { x: 0.36 + 1.1, y: 0.55, z: 0 });
    near(pointsOf({ l: { shoulderAbd: 90 } }).wr.l, { x: -0.36 - 1.1, y: 0.55, z: 0 });
  });

  it("with the arm forward at 90, abduction sweeps it level: out, or across the body (horizontal adduction)", () => {
    const out = pointsOf({ r: { shoulderFlex: 90, shoulderAbd: 45 } }).wr.r;
    const across = pointsOf({ r: { shoulderFlex: 90, shoulderAbd: -40 } }).wr.r;
    expect(out.y).toBeCloseTo(0.55, 6); expect(across.y).toBeCloseTo(0.55, 6);
    expect(out.x).toBeGreaterThan(0.36 + 0.5);
    expect(across.x).toBeLessThan(0);
  });

  it("elbow flexion 90 with the arm by the side: the forearm forward (a curl)", () => {
    const b = pointsOf({ r: { elbowFlex: 90 } });
    near(b.el.r, { x: 0.36, y: 1.13, z: 0 }); near(b.wr.r, { x: 0.36, y: 1.13, z: 0.52 });
  });

  it("rotation with the elbow at the side: external takes the forearm out, internal across the belly", () => {
    expect(pointsOf({ r: { elbowFlex: 90, shoulderER: 60 } }).wr.r.x).toBeGreaterThan(0.36 + 0.4);
    expect(pointsOf({ r: { elbowFlex: 90, shoulderER: -60 } }).wr.r.x).toBeLessThan(0.36 - 0.4);
    expect(pointsOf({ l: { elbowFlex: 90, shoulderER: 60 } }).wr.l.x).toBeLessThan(-0.36 - 0.4);
  });

  it("90/90: external rotation 90 points the forearm straight up, internal rotation down", () => {
    near(pointsOf({ r: { shoulderAbd: 90, elbowFlex: 90, shoulderER: 90 } }).wr.r, { x: 0.36 + 0.58, y: 0.55 - 0.52, z: 0 });
    near(pointsOf({ l: { shoulderAbd: 90, elbowFlex: 90, shoulderER: 90 } }).wr.l, { x: -0.36 - 0.58, y: 0.55 - 0.52, z: 0 });
    near(pointsOf({ r: { shoulderAbd: 90, elbowFlex: 90, shoulderER: -60 } }).wr.r,
      { x: 0.94, y: 0.55 + 0.52 * Math.sin(rad(60)), z: 0.52 * Math.cos(rad(60)) });
  });

  it("standing knee raise: hip and knee at 90 lift the knee to hip height with the shin hanging", () => {
    const b = pointsOf({ r: { hipFlex: 90, kneeFlex: 90 } });
    near(b.knee.r, { x: 0.2, y: 1.55, z: 0.75 }); near(b.ankle.r, { x: 0.2, y: 2.3, z: 0.75 });
  });

  it("seated knee extension: knee flexion 0 with the hip at 90 puts the leg straight out", () => {
    near(pointsOf({ r: { hipFlex: 90, kneeFlex: 0 } }).ankle.r, { x: 0.2, y: 1.55, z: 1.5 });
  });

  it("knee flexion standing folds the heel back (a hamstring curl)", () => {
    const b = pointsOf({ r: { kneeFlex: 90 } });
    near(b.ankle.r, { x: 0.2, y: 2.3, z: -0.75 });
  });

  it("the trunk: lean forward takes the shoulders forward, side bend to the right takes them right, the legs stay", () => {
    const lean = pointsOf({ trunk: { lean: 30 } });
    expect(lean.neck.z).toBeCloseTo(Math.sin(rad(30)), 6);
    const bend = pointsOf({ trunk: { side: 20 } });
    expect(bend.neck.x).toBeCloseTo(Math.sin(rad(20)), 6);
    near(bend.knee.r, pointsOf({}).knee.r);
    // The shoulders tilt with the trunk (the right one lower), and the arms are carried with it.
    expect(bend.sh.r.y).toBeGreaterThan(bend.sh.l.y);
    expect(len(bend.sh.r, bend.wr.r)).toBeCloseTo(BONES.upper + BONES.fore, 6);
  });

  it("the head: nod down brings the face down, a turn to the right looks right", () => {
    const b0 = pointsOf({});
    expect(pointsOf({ neck: { nod: 30 } }).nose.y).toBeGreaterThan(b0.nose.y);
    expect(pointsOf({ neck: { turn: 40 } }).nose.x).toBeGreaterThan(0.1);
  });

  it("the pelvis moves the whole body", () => {
    const b = pointsOf({ pelvis: { y: -0.2, z: 0.3 } });
    near(b.head, { x: 0, y: -0.05, z: 0.32 }); near(b.ankle.l, { x: -0.2, y: 2.85, z: 0.3 });
  });
});

describe("limits and mirroring", () => {
  it("every angle is held inside normal range", () => {
    const c = clampPose({ r: { elbowFlex: 200, kneeFlex: -20, shoulderFlex: 260 }, trunk: { side: 80 } });
    expect(c.r.elbowFlex).toBe(LIMITS.elbowFlex[1]);
    expect(c.r.kneeFlex).toBe(0);
    expect(c.r.shoulderFlex).toBe(LIMITS.shoulderFlex[1]);
    expect(c.trunk.side).toBe(LIMITS.side[1]);
    // An impossible pose draws the same as the limit.
    near(pointsOf({ r: { elbowFlex: 200 } }).wr.r, pointsOf({ r: { elbowFlex: LIMITS.elbowFlex[1] } }).wr.r);
  });

  it("the mirrored pose is the reflection across the body's middle", () => {
    const pose: Pose = { r: { shoulderFlex: 70, shoulderAbd: 30, shoulderER: 40, elbowFlex: 60, hipFlex: 40, kneeFlex: 50 }, l: { shoulderFlex: 10 }, trunk: { side: 12, turn: 20, lean: 10 }, neck: { turn: 15, nod: 5 } };
    const a = pointsOf(pose), b = pointsOf(mirrorPose(pose));
    const flip = (q: P3): P3 => ({ x: -q.x, y: q.y, z: q.z });
    for (const k of ["sh", "el", "wr", "hip", "knee", "ankle", "toe"] as const) {
      near(b[k].l, flip(a[k].r)); near(b[k].r, flip(a[k].l));
    }
    near(b.head, flip(a.head)); near(b.nose, flip(a.nose));
  });
});

describe("the stick figure", () => {
  it("draws every bone and the head, the moving side in its own colour", () => {
    const calls: string[] = [];
    const ctx = new Proxy({}, {
      get: (_t, k: string) => (k === "beginPath" || k === "moveTo" || k === "lineTo" || k === "stroke" || k === "arc" || k === "fill" ? () => calls.push(k) : undefined),
      set: (_t, k: string, v) => { if (k === "strokeStyle") calls.push(`color:${v}`); return true; },
    }) as unknown as CanvasRenderingContext2D;
    const b = pointsOf({ r: { shoulderFlex: 90 } });
    drawStick(ctx, b, { yawDeg: 35, scale: 100, cx: 200, cy: 300 }, { color: "#888", highlight: "#0c0", highlightSide: "r" });
    expect(calls.filter((c) => c === "stroke")).toHaveLength(bones(b).length);
    expect(calls.filter((c) => c === "color:#0c0")).toHaveLength(5);
    expect(calls.filter((c) => c === "arc")).toHaveLength(2);
  });

  it("projects side on so forward is toward the screen's right, and nearer parts are deeper", () => {
    const v = { yawDeg: 90, scale: 100, cx: 0, cy: 0 };
    expect(project({ x: 0, y: 1.55, z: 1 }, v).x).toBeCloseTo(100, 6);
    expect(project({ x: -0.36, y: 0.55, z: 0 }, v).depth).toBeGreaterThan(project({ x: 0.36, y: 0.55, z: 0 }, v).depth);
  });
});

describe("planted feet (plantLegs)", () => {
  it("puts each ankle where asked, the knee bending forward", async () => {
    const { plantLegs } = await import("./skeleton");
    const anchors = pointsOf(SEATED).ankle;
    for (const pelvis of [{ y: 0, z: 0 }, { y: -0.3, z: 0.4 }, { y: -0.6, z: 0.7 }]) {
      const b = pointsOf(plantLegs({ ...SEATED, pelvis }, anchors));
      for (const k of ["r", "l"] as const) {
        expect(b.ankle[k].y).toBeCloseTo(anchors[k].y, 6); expect(b.ankle[k].z).toBeCloseTo(anchors[k].z, 6);
        expect(b.knee[k].z).toBeGreaterThan(Math.min(b.hip[k].z, b.ankle[k].z) - 1e-9);
      }
    }
    // Seated, it gives back hips and knees at 90.
    const s = plantLegs(SEATED, anchors);
    expect(s.r!.hipFlex).toBeCloseTo(90, 6); expect(s.r!.kneeFlex).toBeCloseTo(90, 6);
  });
});
