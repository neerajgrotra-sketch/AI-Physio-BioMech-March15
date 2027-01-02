// v0.165.0 (the owner: "Are you sure Leena is able to rotate the elbow and hip and move towards the hip as it is lifted
// up? Have you tested the full range of motion?"): every joint, from its minimum to its maximum, alone and mixed.
import { describe, expect, it } from "vitest";
import { BONES, LIMITS, SEATED, STANDING, pointsOf, type BodyPoints, type Pose } from "./skeleton";
import { ANGLES, getAngle, setAngle, poseAt, type Move } from "./moves";
import elbowKnee from "./library/elbow-to-knee.json";
import crossKnee from "./library/cross-knee-raise.json";

const d = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const finite = (b: BodyPoints) => Object.values(b).every((v) => (Array.isArray(v) ? v : "x" in (v as object) ? [v] : Object.values(v as object))
  .every((q: any) => Number.isFinite(q.x) && Number.isFinite(q.y) && Number.isFinite(q.z)));
/** Every bone keeps its length, whatever the angles. */
function bonesKept(b: BodyPoints) {
  for (const k of ["r", "l"] as const) {
    expect(d(b.sh[k], b.el[k])).toBeCloseTo(BONES.upper, 6);
    expect(d(b.el[k], b.wr[k])).toBeCloseTo(BONES.fore, 6);
    expect(d(b.hip[k], b.knee[k])).toBeCloseTo(BONES.thigh, 6);
    expect(d(b.knee[k], b.ankle[k])).toBeCloseTo(BONES.shin, 6);
    expect(d(b.ankle[k], b.toe[k])).toBeCloseTo(BONES.foot, 6);
  }
  expect(d(b.sh.r, b.sh.l)).toBeCloseTo(2 * BONES.shoulderHalf, 6);
}

describe("full range of motion", () => {
  it("every joint, minimum to maximum, standing and seated: drawable, bones their length, and moving", () => {
    for (const base of [STANDING, SEATED]) for (const a of ANGLES) {
      let prev: BodyPoints | null = null, moved = 0;
      for (let k = 0; k <= 20; k++) {
        const v = a.min + ((a.max - a.min) * k) / 20;
        const b = pointsOf(setAngle(base, a.path, v));
        expect(finite(b), `${a.path} at ${v}`).toBe(true);
        bonesKept(b);
        if (prev) moved = Math.max(moved, ...(["head", "nose", "neck", "waist"] as const).map((j) => d(prev![j], b[j])),
          ...(["r", "l"] as const).flatMap((s) => [d(prev!.wr[s], b.wr[s]), d(prev!.ankle[s], b.ankle[s]), d(prev!.toe[s], b.toe[s]), d(prev!.knee[s], b.knee[s])]));
        prev = b;
      }
      // Each slider moves something (a rotation turns the bent limb's end, so it's tested bent: below).
      if (!/ER$/.test(a.path)) expect(moved, `${a.path} moves the body`).toBeGreaterThan(0.005);
    }
  });

  it("past a limit holds at the limit", () => {
    for (const a of ANGLES) {
      const at = (v: number) => pointsOf(setAngle(STANDING, a.path, v));
      expect(at(a.max + 40)).toEqual(at(a.max));
      expect(at(a.min - 40)).toEqual(at(a.min));
    }
  });

  it("rotations, full range, with the limb bent: the hand and foot sweep round, the upper bone stays put", () => {
    for (const [path, bend] of [["r.shoulderER", { "r.shoulderAbd": 90, "r.elbowFlex": 90 }], ["l.shoulderER", { "l.shoulderAbd": 90, "l.elbowFlex": 90 }],
      ["r.hipER", { "r.hipFlex": 90, "r.kneeFlex": 90 }], ["l.hipER", { "l.hipFlex": 90, "l.kneeFlex": 90 }]] as const) {
      let p: Pose = {};
      for (const [k, v] of Object.entries(bend)) p = setAngle(p, k, v);
      const [lo, hi] = path.endsWith("shoulderER") ? LIMITS.shoulderER : LIMITS.hipER;
      const s = path[0] as "r" | "l", hip = path.endsWith("hipER");
      const a = pointsOf(setAngle(p, path, lo)), b = pointsOf(setAngle(p, path, hi));
      expect(d(hip ? a.knee[s] : a.el[s], hip ? b.knee[s] : b.el[s])).toBeLessThan(1e-9);
      const sweep = d(hip ? a.ankle[s] : a.wr[s], hip ? b.ankle[s] : b.wr[s]);
      const len = hip ? BONES.shin : BONES.fore, deg = hi - lo;
      expect(sweep, path).toBeCloseTo(2 * len * Math.sin((deg * Math.PI) / 360), 5); // the chord of the turn
    }
  });

  it("a thousand random poses, every joint mixed: drawable, bones their length", () => {
    let seed = 7;
    const r = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
    for (let n = 0; n < 1000; n++) {
      let p: Pose = {};
      for (const a of ANGLES) p = setAngle(p, a.path, a.min + (a.max - a.min) * r());
      const b = pointsOf(p);
      expect(finite(b)).toBe(true);
      bonesKept(b);
    }
  });

  it("the spine curl rounds forward in the body's own frame: turned, the shoulders stay level", () => {
    const b = pointsOf({ trunk: { curl: 50, turn: 40 } });
    expect(Math.abs(b.sh.r.y - b.sh.l.y)).toBeLessThan(1e-9);
    expect(pointsOf({ trunk: { curl: 50 } }).neck.z).toBeGreaterThan(0.3); // the top comes forward
    expect(pointsOf({ trunk: { curl: -20 } }).neck.z).toBeLessThan(0);    // arched back
    expect(pointsOf({ trunk: { lean: 30 } })).toEqual(pointsOf({ trunk: { lean: 30, curl: 0 } })); // the lean alone unchanged
  });
});

describe("reaches the moves need (proven, not eyeballed)", () => {
  const peak = (m: Move, k = 2) => pointsOf(poseAt(m, m.keys[k].at, false));
  it("elbow to knee: the left elbow comes within 0.21 torso lengths (about 9 cm) of the raised right knee", () => {
    // v0.175.1: key 3 (key 2 is the way there, the hand kept by the head).
    const b = peak(elbowKnee as unknown as Move, 3);
    expect(d(b.el.l, b.knee.r)).toBeLessThan(0.21);
    expect(d(b.wr.l, b.head)).toBeLessThan(0.45); // the hand still by the head
    expect(b.knee.r.y).toBeLessThan(b.hip.r.y);    // the knee above the hip
  });
  it("elbow to knee (v0.175.1): on the way there the hand stays by the head (it swung out to 0.63 torso lengths before)", () => {
    const m = elbowKnee as unknown as Move;
    for (let t = m.keys[1].at; t <= m.keys[3].at; t += 50) { const b = pointsOf(poseAt(m, t, false)); expect(d(b.wr.l, b.head)).toBeLessThan(0.52); }
  });
  it("cross-body knee raise: the knee comes up past level and across, the foot hangs by the other knee, hands by the head", () => {
    const b = peak(crossKnee as unknown as Move);
    expect(b.knee.r.y).toBeLessThan(b.hip.r.y);
    expect(b.knee.r.x).toBeLessThan(b.hip.r.x - 0.2); // across toward the other side
    expect(Math.abs(b.ankle.r.x - b.knee.l.x)).toBeLessThan(0.2);
    for (const s of ["r", "l"] as const) expect(d(b.wr[s], b.head)).toBeLessThan(0.45);
  });
});

it("getAngle reads back what setAngle wrote, for every joint", () => {
  for (const a of ANGLES) expect(getAngle(setAngle({}, a.path, (a.min + a.max) / 2), a.path)).toBeCloseTo((a.min + a.max) / 2, 9);
});
