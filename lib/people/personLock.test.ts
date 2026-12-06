import { describe, it, expect } from "vitest";
import { PersonLock, bodyOf, STEADY_MS, GAP_MS, lockLine } from "./personLock";
import type { PoseLandmarksMap } from "@/lib/types/pose";

const A = 16 / 9;
/** A person facing the camera: shoulders' middle at (x, y), torso `size` picture heights. */
function person(x: number, y: number, size = 0.3, score = 0.9): PoseLandmarksMap {
  const half = (size / 1.4) / 2 / A; // shoulder half-width in picture widths
  return {
    left_shoulder: { x: x + half, y, score }, right_shoulder: { x: x - half, y, score },
    left_hip: { x: x + half * 0.8, y: y + size, score }, right_hip: { x: x - half * 0.8, y: y + size, score },
  };
}

describe("bodyOf", () => {
  it("the shoulders' middle and the torso as the size; nothing without both shoulders", () => {
    const b = bodyOf(person(0.4, 0.3, 0.3), A)!;
    expect(b.x).toBeCloseTo(0.4); expect(b.y).toBeCloseTo(0.3); expect(b.size).toBeCloseTo(0.3, 2);
    expect(bodyOf({ left_shoulder: { x: 0.5, y: 0.3, score: 0.9 } }, A)).toBeNull();
    expect(bodyOf(person(0.4, 0.3, 0.3, 0.2), A)).toBeNull();
  });
});

describe("PersonLock", () => {
  it("before placement follows the biggest; locks on placement", () => {
    const k = new PersonLock();
    const r = k.update(0, [person(0.8, 0.3, 0.15), person(0.4, 0.35, 0.3)], A, false);
    expect(r).toMatchObject({ index: 1, state: "free" });
    const l = k.update(33, [person(0.8, 0.3, 0.15), person(0.4, 0.35, 0.3)], A, true);
    expect(l).toMatchObject({ index: 1, state: "patient" });
    expect(l.events).toContain("locked");
  });

  it("keeps the patient when someone else walks in, whatever order the model lists them in", () => {
    const k = new PersonLock();
    k.update(0, [person(0.4, 0.35)], A, true);
    let x = 0.95;
    for (let t = 33; t < 2000; t += 33) {
      x -= 0.01; // a caregiver walking across, bigger (nearer the camera)
      const r = k.update(t, [person(x, 0.3, 0.4), person(0.4 + Math.sin(t / 300) * 0.005, 0.35)], A, true);
      if (Math.abs(x - 0.4) > 0.25) expect(r).toMatchObject({ index: 1, state: "patient" });
    }
  });

  it("two people where the patient is: unsure, then sure again once they part", () => {
    const k = new PersonLock();
    k.update(0, [person(0.4, 0.35)], A, true);
    const r = k.update(33, [person(0.41, 0.35), person(0.4, 0.352)], A, true);
    expect(r.state).toBe("unsure");
    expect(r.events).toContain("unsure");
    const s = k.update(66, [person(0.7, 0.35), person(0.4, 0.35)], A, true);
    expect(s).toMatchObject({ index: 1, state: "patient" });
    expect(s.events).toContain("sure");
  });

  it("the jump guard: the (single-person) tracker jumps to someone else: unsure, then that person steady takes over", () => {
    const k = new PersonLock();
    k.update(0, [person(0.4, 0.35)], A, true);
    let r = k.update(33, [person(0.8, 0.3, 0.2)], A, true);
    expect(r.state).toBe("unsure");
    for (let t = 66; t < 33 + STEADY_MS - 33; t += 33) expect(k.update(t, [person(0.8, 0.3, 0.2)], A, true).state).toBe("unsure");
    r = k.update(33 + STEADY_MS + 1, [person(0.8, 0.3, 0.2)], A, true);
    expect(r.state).toBe("patient");
    expect(r.events).toContain("relocked");
  });

  it("a jump straight back to the patient is fine", () => {
    const k = new PersonLock();
    k.update(0, [person(0.4, 0.35)], A, true);
    expect(k.update(33, [person(0.8, 0.3, 0.2)], A, true).state).toBe("unsure");
    expect(k.update(66, [person(0.4, 0.35)], A, true).state).toBe("patient");
  });

  it("someone else alone in view while the patient is gone: unsure while others are there", () => {
    const k = new PersonLock();
    k.update(0, [person(0.4, 0.35)], A, true);
    k.update(33, [], A, true);                       // the patient leaves
    const r = k.update(2000, [person(0.85, 0.3, 0.2), person(0.1, 0.3, 0.2)], A, true);
    expect(r.state).toBe("unsure");
    for (let t = 2033; t < 2033 + 3 * STEADY_MS; t += 33)
      expect(k.update(t, [person(0.85, 0.3, 0.2), person(0.1, 0.3, 0.2)], A, true).state).toBe("unsure");
  });

  it("the patient coming back to where they were after a gap is the patient", () => {
    const k = new PersonLock();
    k.update(0, [person(0.4, 0.35)], A, true);
    k.update(33, [], A, true);
    const r = k.update(33 + GAP_MS + 5000, [person(0.45, 0.36), person(0.9, 0.3, 0.2)], A, true);
    expect(r).toMatchObject({ index: 0, state: "patient" });
  });

  it("follows gradual change: standing up, moving closer", () => {
    const k = new PersonLock();
    k.update(0, [person(0.4, 0.5, 0.25)], A, true);
    let y = 0.5, size = 0.25;
    for (let t = 33; t < 3000; t += 33) {
      y -= 0.003; size *= 1.004;
      expect(k.update(t, [person(0.4, y, size), person(0.9, 0.3, 0.2)], A, true)).toMatchObject({ index: 0, state: "patient" });
    }
  });

  it("nobody in view: none; shoulders unseen: the first pose, as before", () => {
    const k = new PersonLock();
    expect(k.update(0, [], A, false)).toMatchObject({ index: null, state: "none" });
    expect(k.update(33, [person(0.4, 0.35, 0.3, 0.1)], A, false)).toMatchObject({ index: 0 });
  });

  it("log lines", () => {
    const k = new PersonLock();
    k.update(0, [person(0.4, 0.35)], A, true);
    const r = k.update(33, [person(0.8, 0.3, 0.4), person(0.4, 0.35)], A, true);
    expect(r.events).toContain("others");
    expect(lockLine(r)).toMatch(/someone else in view \(people in view: 2\)/);
  });
});

describe("PersonLock: someone walking right in front of the patient", () => {
  it("the merged pose pulls `last` away, but the patient is recognised at home once the other has gone", () => {
    const k = new PersonLock();
    for (let t = 0; t < 4000; t += 33) k.update(t, [person(0.3, 0.4, 0.3)], A, true);
    // A walker covers the patient: the model gives one pose drifting to the walker, then the walker alone.
    let t = 4000, x = 0.3;
    for (; t < 4500; t += 33) { x += 0.02; k.update(t, [person(x, 0.38, 0.32)], A, true); }
    for (; t < 5500; t += 33) { x -= 0.004; expect(k.update(t, [person(x + 0.4, 0.2, 0.6)], A, true).state).toBe("unsure"); }
    const r = k.update(t, [person(0.3, 0.4, 0.3)], A, true);
    expect(r.state).toBe("patient");
  });
});
