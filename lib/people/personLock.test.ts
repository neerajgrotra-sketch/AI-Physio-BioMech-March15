import { describe, it, expect } from "vitest";
import { PersonLock, bodyOf, STEADY_MS, GAP_MS, lockLine, ASK_AFTER_MS, CONFIRM_GIVE_MS, peopleLine } from "./personLock";
import { RAISE_MS } from "@/lib/session/handRaise";
import type { V3 } from "@/lib/biomechanics/world3d";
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
    // v0.79.0: someone else in view at placement: locked on the pick, but asking for a hand before counting.
    expect(l).toMatchObject({ index: 1, state: "unsure", asking: "confirm" });
    expect(l.events).toEqual(expect.arrayContaining(["locked", "ask"]));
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

// ---------------------------------------------------------------- v0.79.0
/** The same person with the right hand raised (elbow above the shoulder, wrist above the head). */
function raised(lm: PoseLandmarksMap): PoseLandmarksMap {
  const ls = lm.left_shoulder!, rs = lm.right_shoulder!;
  const sw = Math.abs(ls.x - rs.x);
  return { ...lm, nose: { x: (ls.x + rs.x) / 2, y: ls.y - sw, score: 0.9 },
    right_elbow: { x: rs.x - sw * 0.2, y: rs.y - sw * 1.2, score: 0.9 }, right_wrist: { x: rs.x - sw * 0.2, y: rs.y - sw * 2.4, score: 0.9 } };
}
/** A 3D body (33 points, metres) with these proportions against a 0.5 m torso; `j` jitters it a little. */
function world(o: { sh: number; ua: number; fa: number; hip: number; th: number }, j = 0): V3[] {
  const T = 0.5, w = (k: number) => 1 + Math.sin(j * 7.3 + k) * 0.015;
  const kp: V3[] = Array.from({ length: 33 }, () => ({ x: 0, y: 0, z: 0, score: 0.2 }));
  const P = (i: number, x: number, y: number, z = 0) => { kp[i] = { x, y, z, score: 0.9 }; };
  const sh = o.sh * T * w(1) / 2, hip = o.hip * T * w(2) / 2, ua = o.ua * T * w(3), fa = o.fa * ua * w(4), th = o.th * T * w(5);
  P(11, sh, -T); P(12, -sh, -T); P(23, hip, 0); P(24, -hip, 0);
  P(13, sh, -T + ua); P(14, -sh, -T + ua); P(15, sh, -T + ua + fa); P(16, -sh, -T + ua + fa);
  P(25, hip, 0, th); P(26, -hip, 0, th);
  return kp;
}
const PATIENT = { sh: 0.75, ua: 0.62, fa: 0.85, hip: 0.55, th: 0.85 };
const HELPER = { sh: 1.0, ua: 0.75, fa: 0.95, hip: 0.45, th: 1.0 };

describe("PersonLock v0.79.0: the patient's build", () => {
  it("someone built differently sitting in the patient's chair is not taken; they ask for a hand", () => {
    const k = new PersonLock();
    let t = 0;
    for (; t < 3000; t += 33) expect(k.update(t, [person(0.4, 0.35)], A, true, [world(PATIENT, t)]).state).toBe("patient");
    k.update(t, [], A, true); t += 4000;                                  // the patient leaves
    let r = k.update(t, [person(0.41, 0.35)], A, true, [world(HELPER, t)]); // the care worker sits in the chair
    for (let n = 0; n < 60 && !r.events.includes("stranger"); n++) { t += 33; r = k.update(t, [person(0.41, 0.35)], A, true, [world(HELPER, t)]); }
    expect(r.events).toContain("stranger");
    expect(r).toMatchObject({ state: "unsure", asking: "stranger" });
    expect(r.diff).toBeGreaterThan(0.14);
    expect(lockLine(r)).toMatch(/not built like the patient.*build difference/);
    for (const end = t + 5000; t < end; t += 33) expect(k.update(t, [person(0.41, 0.35)], A, true, [world(HELPER, t)]).state).toBe("unsure");
    // The patient comes back (the helper gets up): taken again.
    k.update(t, [], A, true); t += 1000;
    let b = k.update(t, [person(0.4, 0.35)], A, true, [world(PATIENT, t)]);
    for (let n = 0; n < 60 && b.state !== "patient"; n++) { t += 33; b = k.update(t, [person(0.4, 0.35)], A, true, [world(PATIENT, t)]); }
    expect(b.state).toBe("patient");
    expect(b.asking).toBeNull();
  });

  it("v0.123.2: after a change of position the build is learned again once placed (run A-C6F01AAD)", () => {
    // Side-on and seated the same patient's 3D build reads differently (here: HELPER's proportions).
    const k = new PersonLock();
    let t = 0;
    for (; t < 3000; t += 33) k.update(t, [person(0.4, 0.35)], A, true, [world(PATIENT, t)]);
    k.newPosition();
    // Turning side-on: not placed for a while, then placed in the new position.
    for (const end = t + 2000; t < end; t += 33) k.update(t, [person(0.42, 0.36)], A, false, [world(HELPER, t)]);
    for (const end = t + 3000; t < end; t += 33) expect(k.update(t, [person(0.42, 0.36)], A, true, [world(HELPER, t)]).state).toBe("patient");
    // A short gap (out of view a moment): the same patient comes back and is taken, built as learned here.
    k.update(t, [], A, true); t += 4000;
    let r = k.update(t, [person(0.42, 0.36)], A, true, [world(HELPER, t)]);
    for (let n = 0; n < 60 && r.state !== "patient"; n++) { t += 33; r = k.update(t, [person(0.42, 0.36)], A, true, [world(HELPER, t)]); }
    expect(r.state).toBe("patient");
    expect(r.events).not.toContain("stranger");
  });

  it("v0.123.2: without a change of position the same return is still a stranger", () => {
    const k = new PersonLock();
    let t = 0;
    for (; t < 3000; t += 33) k.update(t, [person(0.4, 0.35)], A, true, [world(PATIENT, t)]);
    k.update(t, [], A, true); t += 4000;
    let r = k.update(t, [person(0.42, 0.36)], A, true, [world(HELPER, t)]);
    for (let n = 0; n < 60 && !r.events.includes("stranger"); n++) { t += 33; r = k.update(t, [person(0.42, 0.36)], A, true, [world(HELPER, t)]); }
    expect(r.events).toContain("stranger");
  });

  it("a lone stranger steady somewhere else is not relocked; the patient is", () => {
    const k = new PersonLock();
    let t = 0;
    for (; t < 3000; t += 33) k.update(t, [person(0.4, 0.35)], A, true, [world(PATIENT, t)]);
    k.update(t, [], A, true); t += 2000;
    for (const end = t + 3 * STEADY_MS; t < end; t += 33) expect(k.update(t, [person(0.8, 0.3, 0.25)], A, true, [world(HELPER, t)]).state).toBe("unsure");
    k.update(t, [], A, true); t += 2000;
    let r = k.update(t, [person(0.75, 0.3, 0.25)], A, true, [world(PATIENT, t)]);
    for (const end = t + 2 * STEADY_MS; t < end && r.state !== "patient"; t += 33) r = k.update(t, [person(0.75, 0.3, 0.25)], A, true, [world(PATIENT, t)]);
    expect(r.state).toBe("patient");
    expect(r.events).toContain("relocked");
  });

  it("without 3D the return is taken as before", () => {
    const k = new PersonLock();
    let t = 0;
    for (; t < 3000; t += 33) k.update(t, [person(0.4, 0.35)], A, true);
    k.update(t, [], A, true);
    expect(k.update(t + 5000, [person(0.41, 0.35)], A, true).state).toBe("patient");
  });
});

describe("PersonLock v0.79.0: a raised hand settles it", () => {
  it("placed with someone else in view: the patient raises a hand and is chosen", () => {
    const k = new PersonLock();
    const helper = person(0.4, 0.35, 0.32), patient = person(0.75, 0.38, 0.28);
    let t = 0;
    let r = k.update(t, [helper, patient], A, true);               // the helper is bigger: the wrong pick
    expect(r).toMatchObject({ index: 0, asking: "confirm", state: "unsure" });
    for (t = 33; t < RAISE_MS + 200 && !r.events.includes("chosen"); t += 33) r = k.update(t, [helper, raised(patient)], A, true);
    expect(r.events).toContain("chosen");
    expect(r).toMatchObject({ index: 1, state: "patient", asking: null });
    // and then followed, whatever order
    r = k.update(t + 33, [patient, helper], A, true);
    expect(r).toMatchObject({ index: 0, state: "patient" });
  });

  it("placed with someone else in view and no hand: carries on with the pick after CONFIRM_GIVE_MS, or once alone", () => {
    const k = new PersonLock();
    let t = 0, r = k.update(t, [person(0.4, 0.35, 0.3), person(0.85, 0.3, 0.2)], A, true);
    for (t = 33; t < CONFIRM_GIVE_MS; t += 33) r = k.update(t, [person(0.4, 0.35, 0.3), person(0.85, 0.3, 0.2)], A, true);
    expect(r.state).toBe("unsure");
    r = k.update(t + 33, [person(0.4, 0.35, 0.3), person(0.85, 0.3, 0.2)], A, true);
    expect(r.events).toContain("confirmed");
    expect(r).toMatchObject({ index: 0, state: "patient" });
    const k2 = new PersonLock();
    k2.update(0, [person(0.4, 0.35, 0.3), person(0.85, 0.3, 0.2)], A, true);
    expect(k2.update(33, [person(0.4, 0.35, 0.3)], A, true)).toMatchObject({ state: "patient", asking: null });
  });

  it("unsure for ASK_AFTER_MS: asks for a hand", () => {
    const k = new PersonLock();
    k.update(0, [person(0.4, 0.35)], A, true);
    let r = k.update(33, [person(0.41, 0.35), person(0.4, 0.352)], A, true);
    for (let t = 66; t <= 33 + ASK_AFTER_MS + 33 && !r.asking; t += 33) r = k.update(t, [person(0.41, 0.35), person(0.4, 0.352)], A, true);
    expect(r.asking).toBe("unsure");
    expect(r.events).toContain("ask");
  });

  it("a hand raised for less than RAISE_MS doesn't count", () => {
    const k = new PersonLock();
    const a = person(0.4, 0.35, 0.32), b = person(0.75, 0.38, 0.28);
    k.update(0, [a, b], A, true);
    let r = k.update(33, [a, b], A, true);
    for (let t = 66; t < 66 + RAISE_MS - 300; t += 33) r = k.update(t, [a, raised(b)], A, true);
    expect(r.events).not.toContain("chosen");
    expect(r.state).toBe("unsure");
  });
});

describe("peopleLine", () => {
  it("waiting, asking, with a helper", () => {
    expect(peopleLine({ asking: null, retry: false })).toMatch(/someone else close to you/);
    expect(peopleLine({ asking: null, retry: false, helper: true })).toMatch(/Your helper is quite close/);
    expect(peopleLine({ asking: "confirm", retry: false, name: "Rajan", helper: true })).toBe("Hello to your helper too. Rajan, please raise one hand for a moment, so I know which one is you.");
    expect(peopleLine({ asking: "confirm", retry: false })).toMatch(/^I can see more than one person\. Please raise one hand/);
    expect(peopleLine({ asking: "stranger", retry: false, name: "Rajan" })).toBe("Rajan, please raise one hand for a moment, so I know it's you.");
    expect(peopleLine({ asking: "unsure", retry: true })).toMatch(/Just raise one hand/);
  });
});

describe("PersonLock v0.136.0: a slip is not a stranger (run A-A80A615E)", () => {
  it("alone in view, the skeleton jumps off the patient and reads as built differently: paused, no hand asked for; back when it fits", () => {
    const k = new PersonLock();
    let t = 0;
    for (; t < 3000; t += 33) k.update(t, [person(0.4, 0.35)], A, true, [world(PATIENT, t)]);
    // The tracker puts the hips on the table: the body jumps (much bigger torso), and the 3D build reads differently.
    let sawSlip = false;
    for (const end = t + ASK_AFTER_MS + 5000; t < end; t += 33) {
      const r = k.update(t, [person(0.4, 0.35, 0.55)], A, true, [world(HELPER, t)]);
      if (r.events.includes("slip")) { sawSlip = true; expect(lockLine(r)).toMatch(/slipped/); }
      expect(r.events).not.toContain("stranger");
      expect(r.asking).toBeNull();
      if (t > 3300) { expect(r.state).toBe("unsure"); expect(k.slipping).toBe(true); }
    }
    expect(sawSlip).toBe(true);
    // The points come back onto the patient.
    let r = k.update(t, [person(0.4, 0.35)], A, true, [world(PATIENT, t)]);
    for (let n = 0; n < 90 && r.state !== "patient"; n++) { t += 33; r = k.update(t, [person(0.4, 0.35)], A, true, [world(PATIENT, t)]); }
    expect(r.state).toBe("patient");
    expect(k.slipping).toBe(false);
  });

  it("someone else in view, or the patient leaving the picture first, is still the stranger path", () => {
    const k = new PersonLock();
    let t = 0;
    for (; t < 3000; t += 33) k.update(t, [person(0.4, 0.35)], A, true, [world(PATIENT, t)]);
    k.update(t, [], A, true); t += 4000;
    let r = k.update(t, [person(0.41, 0.35)], A, true, [world(HELPER, t)]);
    for (let n = 0; n < 60 && !r.events.includes("stranger"); n++) { t += 33; r = k.update(t, [person(0.41, 0.35)], A, true, [world(HELPER, t)]); }
    expect(r.events).toContain("stranger");
    expect(k.slipping).toBe(false);
  });
});
