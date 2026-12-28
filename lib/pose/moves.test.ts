// docs/LEENA_SKELETON.md, PR B: the move lab's pure parts.
import { describe, expect, it } from "vitest";
import { ANGLES, addKey, blend, fromJSON, getAngle, lengthOf, newMove, poseAt, removeKey, setAngle, setKeyPose, setKeyTime, toJSON, type Move } from "./moves";
import { LIMITS, SIDE_JOINTS, pointsOf } from "./skeleton";

const curl = (): Move => {
  let m = newMove("Curl", "standing");
  m = addKey(m, 0, 1000).move;
  m = setKeyPose(m, 1, setAngle(m.keys[1].pose, "r.elbowFlex", 120));
  m = addKey(m, 1, 1000).move;
  m = setKeyPose(m, 2, setAngle(m.keys[2].pose, "r.elbowFlex", 0));
  return m;
};

describe("angles", () => {
  it("there is a slider for every joint, each with its normal range", () => {
    for (const k of ["r", "l"]) for (const j of SIDE_JOINTS) expect(ANGLES.find((a) => a.path === `${k}.${j}`)).toBeTruthy();
    expect(ANGLES.find((a) => a.path === "r.elbowFlex")).toMatchObject({ min: LIMITS.elbowFlex[0], max: LIMITS.elbowFlex[1] });
    expect(new Set(ANGLES.map((a) => a.path)).size).toBe(ANGLES.length);
  });

  it("setAngle holds a value inside its range and leaves the rest of the pose alone", () => {
    const p = setAngle({ r: { shoulderFlex: 30 } }, "r.elbowFlex", 400);
    expect(getAngle(p, "r.elbowFlex")).toBe(LIMITS.elbowFlex[1]);
    expect(getAngle(p, "r.shoulderFlex")).toBe(30);
    expect(getAngle(p, "trunk.lean")).toBe(0);
  });
});

describe("playing a move", () => {
  it("passes through each key at its time, eased in between, and loops", () => {
    const m = curl();
    expect(m.keys.map((k) => k.at)).toEqual([0, 1000, 2000]);
    expect(lengthOf(m)).toBe(2000);
    expect(getAngle(poseAt(m, 0), "r.elbowFlex")).toBe(0);
    expect(getAngle(poseAt(m, 1000), "r.elbowFlex")).toBeCloseTo(120, 6);
    expect(getAngle(poseAt(m, 500), "r.elbowFlex")).toBeCloseTo(60, 6);       // half way, eased
    expect(getAngle(poseAt(m, 250), "r.elbowFlex")).toBeLessThan(30);          // slow to start
    expect(getAngle(poseAt(m, 2500), "r.elbowFlex")).toBeCloseTo(60, 6);       // looped
    expect(getAngle(poseAt(m, 2500, false), "r.elbowFlex")).toBe(0);           // not looped: holds the end
  });

  it("blending keeps the other joints and moves the pelvis too", () => {
    const b = blend({ r: { shoulderFlex: 10 }, pelvis: { y: 0 } }, { r: { shoulderFlex: 90 }, pelvis: { y: -0.4 } }, 1);
    expect(getAngle(b, "r.shoulderFlex")).toBe(90);
    expect(b.pelvis?.y).toBeCloseTo(-0.4, 6);
    expect(blend({}, {}, 0.5).pelvis).toEqual({ x: 0, y: 0, z: 0 });
  });

  it("every pose along a move draws (pointsOf), no matter the keys", () => {
    const m = curl();
    for (let t = 0; t <= 2000; t += 50) expect(Number.isFinite(pointsOf(poseAt(m, t)).wr.r.z)).toBe(true);
  });
});

describe("editing keys", () => {
  it("a key added between two lands half way; at the end, a second later", () => {
    const m = curl();
    const mid = addKey(m, 0);
    expect(mid.move.keys.map((k) => k.at)).toEqual([0, 500, 1000, 2000]);
    expect(mid.index).toBe(1);
    expect(addKey(m, 2).move.keys.map((k) => k.at)).toEqual([0, 1000, 2000, 3000]);
  });

  it("a key moved in time stays in order; the first key stays at 0", () => {
    const m = setKeyTime(curl(), 1, 2500);
    expect(m.keys.map((k) => k.at)).toEqual([0, 2000, 2500]);
    expect(getAngle(m.keys[2].pose, "r.elbowFlex")).toBe(120);
    expect(setKeyTime(curl(), 0, 400).keys[0].at).toBe(0);
  });

  it("deleting keeps at least one key", () => {
    let m = curl();
    m = removeKey(removeKey(m, 2), 1);
    expect(m.keys).toHaveLength(1);
    expect(removeKey(m, 0).keys).toHaveLength(1);
  });
});

describe("feet planted (sit to stand, made in the lab)", () => {
  it("with plant on, the feet stay where the first key has them while the hips rise and come forward", () => {
    let m: Move = { ...newMove("Sit to stand", "seated"), plant: true };
    m = addKey(m, 0, 2000).move;
    m = setKeyPose(m, 1, setAngle(setAngle(setAngle(m.keys[1].pose, "pelvis.y", -0.75), "pelvis.z", 0.75), "trunk.lean", 0));
    const start = pointsOf(poseAt(m, 0)).ankle.r;
    for (const t of [0, 500, 1000, 1500, 1999]) {
      const a = pointsOf(poseAt(m, t)).ankle.r;
      expect(Math.hypot(a.y - start.y, a.z - start.z)).toBeLessThan(1e-6);
    }
    // Standing over the feet, the legs are straight.
    const top = poseAt(m, 1999.999, false);
    expect(getAngle(top, "r.kneeFlex")).toBeLessThan(1);
    expect(getAngle(top, "r.hipFlex")).toBeLessThan(1);
  });

  it("plant is saved and loaded; the hips are saved to the hundredth", () => {
    const m: Move = { ...newMove("x", "seated"), plant: true, keys: [{ at: 0, pose: { pelvis: { y: -0.333 } } }] };
    const j = JSON.parse(toJSON(m));
    expect(j.plant).toBe(true);
    expect(j.keys[0].pose.pelvis.y).toBe(-0.33);
    const r = fromJSON(toJSON(m));
    expect("move" in r && r.move.plant).toBe(true);
  });
});

describe("saving and loading", () => {
  it("a saved move loads back the same", () => {
    const m = curl();
    const r = fromJSON(toJSON(m));
    expect("move" in r && r.move).toBeTruthy();
    if (!("move" in r)) return;
    expect(r.move.name).toBe("Curl");
    expect(r.move.keys.map((k) => k.at)).toEqual([0, 1000, 2000]);
    for (const t of [0, 400, 1000, 1700]) expect(getAngle(poseAt(r.move, t), "r.elbowFlex")).toBeCloseTo(getAngle(poseAt(m, t), "r.elbowFlex"), 1);
  });

  it("the saved file lists only the angles that aren't 0", () => {
    const j = JSON.parse(toJSON(curl()));
    expect(j.keys[1].pose).toEqual({ r: { shoulderFlex: 4, elbowFlex: 120 }, l: { shoulderFlex: 4 } });
  });

  it("a bad file says why, and out-of-range angles are held inside their limits", () => {
    expect(fromJSON("nope")).toEqual({ error: "That isn't valid JSON." });
    expect(fromJSON(JSON.stringify({ v: 2, keys: [] }))).toMatchObject({ error: expect.stringContaining("format") });
    expect(fromJSON(JSON.stringify({ v: 1, keys: [] }))).toMatchObject({ error: expect.stringContaining("key") });
    expect(fromJSON(JSON.stringify({ v: 1, keys: [{ at: "x", pose: {} }] }))).toMatchObject({ error: expect.stringContaining("time") });
    const r = fromJSON(JSON.stringify({ v: 1, name: "x", keys: [{ at: 0, pose: { r: { kneeFlex: 999 }, evil: 1 } }] }));
    expect("move" in r && getAngle(r.move.keys[0].pose, "r.kneeFlex")).toBe(LIMITS.kneeFlex[1]);
    expect("move" in r && (r.move.keys[0].pose as Record<string, unknown>).evil).toBeUndefined();
  });
});
