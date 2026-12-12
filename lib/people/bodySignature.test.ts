import { describe, it, expect } from "vitest";
import { sampleOf, BodySignature, sigDiff, compare, LEARN_MIN, CHECK_MIN } from "./bodySignature";
import type { V3 } from "@/lib/biomechanics/world3d";

function world(o: { sh: number; ua: number; fa: number; hip: number; th: number }, turn = 0, scale = 1): V3[] {
  const T = 0.5 * scale, c = Math.cos(turn), s = Math.sin(turn);
  const kp: V3[] = Array.from({ length: 33 }, () => ({ x: 0, y: 0, z: 0, score: 0.2 }));
  const P = (i: number, x: number, y: number, z = 0) => { kp[i] = { x: x * c - z * s, y, z: x * s + z * c, score: 0.9 }; };
  const sh = o.sh * T / 2, hip = o.hip * T / 2, ua = o.ua * T, fa = o.fa * ua, th = o.th * T;
  P(11, sh, -T); P(12, -sh, -T); P(23, hip, 0); P(24, -hip, 0);
  P(13, sh, -T + ua); P(14, -sh, -T + ua); P(15, sh, -T + ua + fa); P(16, -sh, -T + ua + fa);
  P(25, hip, 0, th); P(26, -hip, 0, th);
  return kp;
}
const A = { sh: 0.75, ua: 0.62, fa: 0.85, hip: 0.55, th: 0.85 };
const B = { sh: 1.0, ua: 0.75, fa: 0.95, hip: 0.45, th: 1.0 };

describe("bodySignature", () => {
  it("proportions don't change with turning or size", () => {
    const a = sampleOf(world(A))!, b = sampleOf(world(A, 1.2, 1.3))!;
    for (const f of ["shoulders", "upperArm", "forearm", "thigh", "hips"] as const) expect(b[f]).toBeCloseTo(a[f]!, 6);
    expect(a.shoulders).toBeCloseTo(0.75, 6);
  });
  it("nothing without shoulders and hips", () => {
    const k = world(A); k[23] = { ...k[23], score: 0.1 };
    expect(sampleOf(k)).toBeNull();
    expect(sampleOf(undefined)).toBeNull();
  });
  it("same, different, unknown", () => {
    const p = new BodySignature(), q = new BodySignature(), r = new BodySignature();
    for (let i = 0; i < LEARN_MIN; i++) p.add(sampleOf(world(A, i * 0.05)));
    for (let i = 0; i < CHECK_MIN; i++) { q.add(sampleOf(world(A, -i * 0.1))); r.add(sampleOf(world(B))); }
    expect(compare(p, q).verdict).toBe("same");
    expect(compare(p, r).verdict).toBe("different");
    const few = new BodySignature(); few.add(sampleOf(world(B)));
    expect(compare(p, few).verdict).toBe("unknown");
    expect(sigDiff({ shoulders: 1 }, { shoulders: 2 })).toBeNull();
  });
});
