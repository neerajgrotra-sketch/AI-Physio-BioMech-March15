import { describe, expect, it } from "vitest";
import { abdArmVerdict, abdVerdict, emptyAbdPath, nextAbdPath, nextPath, OUT_SIDE } from "./liftPath";

const arm = (elev: number | null, out: number | null, plane: number | null = null) => ({ elev, out, plane });
const climb = (outR: number, outL: number, n = 6) => {
  let p = emptyAbdPath();
  for (let i = 0; i < n; i++) p = nextAbdPath(p, "lifting", 80, { right: arm(70 + i * 5, outR), left: arm(70 + i * 5, outL) });
  return p;
};

describe("abduction: out to the side or in front (v0.18.0)", () => {
  it("a lift with the elbow out to the side is abduction; a forward raise is not", () => {
    expect(abdArmVerdict(climb(0.9, 0.9).right)).toBe("side");
    expect(abdArmVerdict(climb(0.4, 0.4).right)).toBe("front");
    expect(abdArmVerdict(climb(OUT_SIDE, 0.4).right)).toBe("side");
  });
  it("samples only through mid-range, on the way up and at the top, and clears at rest", () => {
    let p = nextAbdPath(emptyAbdPath(), "lifting", 50, { right: arm(40, 0.9), left: arm(40, 0.9) });
    expect(p.right).toHaveLength(0);                       // below mid-range
    p = nextAbdPath(p, "top", 120, { right: arm(90, 0.3), left: arm(90, 0.3) });
    expect(p.right).toHaveLength(1);                       // a forward raise reads high at once: sampled at the top
    p = nextAbdPath(p, "lowering", 80, { right: arm(90, 0.3), left: arm(90, 0.3) });
    expect(p.right).toHaveLength(0);                       // not on the way down: cleared (v0.121.0, a new lift starts fresh)
    p = nextAbdPath(p, "ready", 20, { right: arm(10, 0.1), left: arm(10, 0.1) });
    expect(p.right).toHaveLength(0);
  });
  it("needs a few samples, and both arms out for a both-arms exercise", () => {
    expect(abdVerdict(climb(0.9, 0.9, 2), "right")).toBeNull();
    expect(abdVerdict(climb(0.9, 0.4), "right")).toBe("side");
    expect(abdVerdict(climb(0.9, 0.4), "both")).toBe("front");
    expect(abdVerdict(climb(0.9, 0.9), "both")).toBe("side");
  });
  it("falls back to the 3D plane when the 2D share is missing", () => {
    let p = emptyAbdPath();
    for (let i = 0; i < 5; i++) p = nextAbdPath(p, "lifting", 80, { right: arm(80, null, 75), left: arm(80, null, 20) });
    expect(abdArmVerdict(p.right)).toBe("side");
    expect(abdArmVerdict(p.left)).toBe("front");
  });
});

describe("abduction: quick lifts and lifts made while the reps wait (v0.121.0, run A-22AEC991, the fifth)", () => {
  const both = (elev: number, out: number) => ({ right: arm(elev, out), left: arm(null, null) });
  it("a quick forward raise (three frames through mid-range) is judged once the arm is past it", () => {
    let p = emptyAbdPath();
    for (const [e, o] of [[71, 0.54], [84, 0.52], [95, 0.47]] as const) p = nextAbdPath(p, "lifting", 100, both(e, o));
    expect(abdVerdict(p, "right")).toBeNull();             // still climbing: more samples may come
    p = nextAbdPath(p, "holding", 175, both(122, 0.24));
    expect(abdVerdict(p, "right")).toBe("front");
  });
  it("a lift that starts again on the way down does not keep the last lift's side readings", () => {
    let p = emptyAbdPath();
    for (let i = 0; i < 12; i++) p = nextAbdPath(p, "lifting", 100, both(65 + i * 3, 0.88));
    expect(abdVerdict(p, "right")).toBe("side");
    p = nextAbdPath(p, "lowering", 68, both(71, 0.7));      // straight into the next lift, never back at rest
    for (const [e, o] of [[71, 0.54], [84, 0.52], [95, 0.47], [108, 0.41]] as const) p = nextAbdPath(p, "lifting", 120, both(e, o));
    expect(abdVerdict(p, "right")).toBe("front");
  });
  it("is sampled while still ready above the start (the reps held), not at rest", () => {
    let p = nextAbdPath(emptyAbdPath(), "ready", 30, both(63, 0.8));
    expect(p.right).toHaveLength(0);
    for (const [m, e, o] of [[76, 68, 0.51], [105, 84, 0.52], [133, 99, 0.48]] as const) p = nextAbdPath(p, "ready", m, both(e, o));
    p = nextAbdPath(p, "ready", 162, both(130, 0.34));
    expect(abdVerdict(p, "right")).toBe("front");
  });
  it("the forward path clears on the way down too", () => {
    expect(nextPath([20, 25, 30, 35], "lowering", 80, 30)).toEqual([]);
  });
});
