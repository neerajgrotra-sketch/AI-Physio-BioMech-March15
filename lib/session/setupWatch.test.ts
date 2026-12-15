import { describe, expect, it } from "vitest";
import {
  AWAY_MS, LONG_AWAY_MS, MAX_RECHECKS, SetupWatch, differences, isAway, readBody, recheckLines, type BodyReading,
} from "@/lib/session/setupWatch";
import { TURNED_LINE } from "@/lib/positioning/positionCoach";

/** A frame facing the camera: shoulders `w` apart (x units), torso `h` tall, upper arms `arm` long, centred. */
function frame(o: { w?: number; h?: number; arm?: number; cx?: number; nose?: number } = {}) {
  const w = o.w ?? 0.12, h = o.h ?? 0.3, arm = o.arm ?? 0.18, cx = o.cx ?? 0.5;
  const sy = 0.35;
  return {
    personDetected: true, sourceWidth: 1600, sourceHeight: 900,
    landmarks: {
      left_shoulder: { x: cx + w / 2, y: sy, score: 0.9 }, right_shoulder: { x: cx - w / 2, y: sy, score: 0.9 },
      left_hip: { x: cx + w / 3, y: sy + h, score: 0.9 }, right_hip: { x: cx - w / 3, y: sy + h, score: 0.9 },
      left_elbow: { x: cx + w / 2, y: sy + arm, score: 0.9 }, right_elbow: { x: cx - w / 2, y: sy + arm, score: 0.9 },
      // v0.114.0: the nose `nose` shoulder widths off the middle (0: facing the camera square on).
      nose: { x: cx + (o.nose ?? 0) * w, y: sy - 0.12, score: 0.9 },
    },
  };
}
const body = (o: Parameters<typeof frame>[0] = {}, posture = "seated") => readBody(frame(o), posture, true)!;

/** Feeds the watch for `ms` at 30 fps; returns the changes. */
function feed(w: SetupWatch, t0: number, ms: number, b: BodyReading | null, o: { present?: boolean; placed?: boolean; atRest?: boolean; front?: boolean } = {}) {
  const out = [];
  for (let t = t0; t < t0 + ms; t += 33) {
    const c = w.update({ t, present: o.present ?? true, placed: o.placed ?? true, atRest: o.atRest ?? true, body: b, front: o.front });
    if (c) out.push(c);
  }
  return out;
}
function calibrated(b = body()) {
  const w = new SetupWatch();
  w.remember();
  feed(w, 0, 2000, b);
  expect(w.remembered()).not.toBeNull();
  return w;
}

describe("readBody", () => {
  it("reads sizes in true picture proportions", () => {
    const b = body();
    expect(b.shoulderW).toBeCloseTo(0.12 * 16 / 9, 3);
    expect(b.torso).toBeCloseTo(0.3, 1);
    expect(b.facing).toBeGreaterThan(0.5);
    expect(b.armShare).toBeCloseTo(0.6, 1);
    expect(readBody({ ...frame(), landmarks: { ...frame().landmarks, left_hip: undefined as any } }, "seated")!.torso).toBeNull();
    expect(readBody({ personDetected: false, landmarks: {} }, null)).toBeNull();
  });
  it("tells closer, turned, sitting or standing, and other proportions apart", () => {
    const ref = body();
    expect(differences(ref, body({ w: 0.15, h: 0.375, arm: 0.225 }))).toEqual(["closer"]);
    expect(differences(ref, body({ w: 0.09, h: 0.225, arm: 0.135 }))).toEqual(["further"]);
    expect(differences(ref, body({ w: 0.07 }))).toEqual(["turned"]);
    expect(differences(ref, body({}, "standing"))).toEqual(["posture"]);
    expect(differences(ref, body({ arm: 0.24 }), true)).toEqual(["body"]);
    expect(differences(ref, body({ cx: 0.4, w: 0.125 }))).toEqual([]); // a little to the side: nothing
  });
});

describe("SetupWatch: staying calibrated", () => {
  it("a short dropout changes nothing", () => {
    const w = calibrated();
    feed(w, 2000, AWAY_MS - 1000, null, { present: false });
    expect(feed(w, 2000 + AWAY_MS - 1000, 4000, body())).toEqual([]);
  });

  it("back after a while, the same: the resting position is taken again, nothing said", () => {
    const w = calibrated();
    feed(w, 2000, 20000, null, { present: false });
    const c = feed(w, 22000, 3000, body());
    expect(c).toHaveLength(1);
    expect(c[0]).toMatchObject({ kind: "rebase", why: "back", line: null });
    expect(c[0].detail).toMatch(/back after 20 s away; the same/);
  });

  it("back after a while, changed (standing now, closer): a re-check, said why", () => {
    const w = calibrated();
    feed(w, 2000, 15000, null, { present: false });
    const c = feed(w, 17000, 3000, body({ w: 0.15, h: 0.375, arm: 0.225 }, "standing"));
    expect(c[0]).toMatchObject({ kind: "recheck", why: "back_changed", diffs: ["closer", "posture"] });
    expect(c[0].line).toBe("You're closer to the camera and you're standing now since I last checked, so let's do a quick re-check.");
  });

  it("back after a long time: a re-check even if nothing looks different", () => {
    const w = calibrated();
    feed(w, 2000, LONG_AWAY_MS + 1000, null, { present: false });
    const c = feed(w, LONG_AWAY_MS + 3000, 3000, body());
    expect(c[0]).toMatchObject({ kind: "recheck", why: "back_long" });
  });

  it("waits until the patient is placed and at rest before judging", () => {
    const w = calibrated();
    feed(w, 2000, 15000, null, { present: false });
    expect(feed(w, 17000, 3000, body({}, "standing"), { placed: false })).toEqual([]);
    expect(feed(w, 20000, 3000, body({}, "standing"), { atRest: false })).toEqual([]);
    expect(feed(w, 23000, 3000, body({}, "standing"))[0]).toMatchObject({ kind: "recheck", why: "back_changed" });
  });

  it("in view: turning re-checks; moving closer or standing up only retakes the resting position, once steady", () => {
    const w = calibrated();
    expect(feed(w, 2000, 2000, body({ w: 0.07 }))).toEqual([]); // not yet steady for CHANGE_MS
    const t = feed(w, 4000, 3000, body({ w: 0.07 }));
    expect(t[0]).toMatchObject({ kind: "recheck", why: "turned" });
    expect(t[0].line).toMatch(/^You've turned a little since I last checked/);
    const w2 = calibrated();
    expect(feed(w2, 2000, 6000, body({ w: 0.15, h: 0.375, arm: 0.225 }))[0]).toMatchObject({ kind: "rebase", why: "moved", diffs: ["closer"] });
    const w3 = calibrated();
    expect(feed(w3, 2000, 6000, body({}, "standing"))[0]).toMatchObject({ kind: "rebase", why: "posture" });
    // ...and the new body is remembered: no second change.
    expect(feed(w3, 8000, 6000, body({}, "standing"))).toEqual([]);
  });

  it("at most MAX_RECHECKS re-checks a session, then only the resting position", () => {
    const w = calibrated();
    let t = 2000;
    const kinds: string[] = [];
    for (let i = 0; i < MAX_RECHECKS + 1; i++) {
      feed(w, t, 15000, null, { present: false }); t += 15000;
      const c = feed(w, t, 3000, body({}, i % 2 ? "seated" : "standing")); t += 3000;
      kinds.push(c[0].kind);
    }
    expect(kinds).toEqual([...Array(MAX_RECHECKS).fill("recheck"), "rebase"]);
  });

  it("nothing to compare with before a calibration (a new station)", () => {
    const w = calibrated();
    w.forget();
    feed(w, 2000, 15000, null, { present: false });
    expect(feed(w, 17000, 3000, body({}, "standing"))).toEqual([]);
  });

  it("every re-check line can be made ahead", () => {
    const lines = recheckLines();
    expect(lines.length).toBeGreaterThan(8);
    expect(lines.every((l) => !/\d/.test(l))).toBe(true); // never a number
  });
});

describe("v0.62.1: the body is remembered at rest (run A-C6F01AAD)", () => {
  // With an arm up the hip points sit lower (the torso reads longer), so the facing reads lower: 0.8-0.9 against
  // 1.1-1.2 at rest in that run. Remembered as the last arm came down, every rest after read as "you've turned".
  const armUp = body({ h: 0.36 }), rest = body({ h: 0.27 });

  it("readings while the arm is still coming down are not the ones remembered", () => {
    const w = new SetupWatch();
    feed(w, 0, 1600, armUp, { atRest: false });
    w.remember();
    expect(feed(w, 1600, 400, armUp, { atRest: false })).toEqual([]);
    expect(w.remembered()).toBeNull();
    expect(feed(w, 2000, 6000, rest)).toEqual([]);
    expect(w.remembered()!.torso).toBeCloseTo(0.27, 1);
  });
  it("a little wobble of the facing at rest is not a turn; a real turn still is", () => {
    const ref = body();
    expect(differences(ref, body({ h: 0.245 }))).not.toContain("turned"); // 0.71 -> 0.87: over 0.15, under a quarter
    expect(differences(ref, body({ w: 0.07 }))).toContain("turned");
    const w = calibrated();
    expect(feed(w, 2000, 6000, body({ w: 0.07 }))[0]).toMatchObject({ kind: "recheck", why: "turned" });
  });
});

describe("v0.114.0 (run A-880C2AA6): turned away from the camera", () => {
  it("reads how far the nose is off the shoulders' middle", () => {
    expect(body().turn).toBeCloseTo(0, 2);
    expect(body({ nose: 0.35 }).turn).toBeCloseTo(0.35, 2);
  });
  it("on a front exercise, turning away for CHANGE_MS at rest is said and placed again, past the re-check limit too", () => {
    const w = calibrated();
    for (let i = 0; i < MAX_RECHECKS; i++) w.rechecks += 1; // the limit already reached
    expect(feed(w, 2000, 2000, body({ nose: 0.4 }), { front: true })).toEqual([]); // not yet CHANGE_MS
    const c = feed(w, 4000, 2000, body({ nose: 0.4 }), { front: true });
    expect(c[0]).toMatchObject({ kind: "rebase", why: "away", line: TURNED_LINE });
    // The body remembered is kept: facing the camera again is no change.
    expect(w.remembered()!.turn).toBeCloseTo(0, 2);
    expect(feed(w, 6000, 6000, body(), { front: true })).toEqual([]);
  });
  it("back after a dropout, turned away: at once", () => {
    const w = calibrated();
    feed(w, 2000, AWAY_MS + 1000, null, { present: false });
    const c = feed(w, 2000 + AWAY_MS + 1000, 2000, body({ nose: 0.4 }), { front: true });
    expect(c[0]).toMatchObject({ why: "away" });
    expect(c[0].detail).toMatch(/^back after/);
  });
  it("not on a side-on exercise, nor a little turn of the head, nor side on (an 'either' exercise)", () => {
    expect(feed(calibrated(), 2000, 6000, body({ nose: 0.4 }))).toEqual([]);
    expect(feed(calibrated(), 2000, 6000, body({ nose: 0.15 }), { front: true })).toEqual([]);
    const side = body({ w: 0.03, nose: 2 });
    expect(isAway(side)).toBe(false);
  });
});
