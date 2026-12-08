import { describe, expect, it } from "vitest";
import { applySettled, MAX_REST_DEG, RestSettle, SETTLE_MS } from "./restSettle";

const lines = () => ({ startThreshold: 38, targetThreshold: 110, finishThreshold: 33 });

function feed(rs: RestSettle, phase: string, values: number[], p = lines(), t0 = 0) {
  let out = null;
  values.forEach((v, k) => { const r = rs.update(t0 + k * 33, phase, v, p); if (r) out = r; });
  return out as ReturnType<RestSettle["update"]>;
}
const still = (v: number, ms: number) => Array.from({ length: Math.ceil(ms / 33) + 1 }, (_, i) => v + (i % 2 ? 2 : -2));

describe("RestSettle (run A-8A613FCB: the arm rested at 45-50°, above the 33° finish line)", () => {
  it("an arm settled at 48° after a rep becomes the new rest: finish and start move up to it", () => {
    const s = feed(new RestSettle(), "lowering", still(48, SETTLE_MS + 100));
    expect(s).not.toBeNull();
    expect(s!.rest).toBeCloseTo(48, 0);
    expect(s!.finish).toBeGreaterThan(48);           // the machine now sees it as back at rest
    expect(s!.start).toBeGreaterThanOrEqual(63);
    const p = lines(); applySettled(p, s!);
    expect(p.finishThreshold).toBe(s!.finish);
  });

  it("not before it has been still long enough, and not while moving", () => {
    expect(feed(new RestSettle(), "lowering", still(48, SETTLE_MS - 300))).toBeNull();
    const moving = Array.from({ length: 80 }, (_, i) => 90 - i * 0.6);
    expect(feed(new RestSettle(), "lowering", moving)).toBeNull();
  });

  it("only while lowering after a rep, never high up, never down, never squeezing the target", () => {
    expect(feed(new RestSettle(), "ready", still(48, 2000))).toBeNull();
    expect(feed(new RestSettle(), "lowering", still(MAX_REST_DEG + 15, 2000))).toBeNull();  // a pause on the way down
    expect(feed(new RestSettle(), "lowering", still(25, 2000))).toBeNull();                 // below finish: already rest
    expect(feed(new RestSettle(), "lowering", still(55, 2000), { startThreshold: 50, targetThreshold: 85, finishThreshold: 40 })).toBeNull();
  });
});
