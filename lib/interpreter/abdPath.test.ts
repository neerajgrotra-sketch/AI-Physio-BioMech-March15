import { describe, expect, it } from "vitest";
import { abdArmVerdict, abdVerdict, emptyAbdPath, nextAbdPath, OUT_SIDE } from "./liftPath";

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
    expect(p.right).toHaveLength(1);                       // not on the way down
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
