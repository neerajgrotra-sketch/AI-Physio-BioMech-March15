import { describe, expect, it } from "vitest";
import { SeatedGuard, seatedOnly, STAND_MS, SIT_MS } from "@/lib/interpreter/seatedGuard";

describe("knee exercises must be done seated (v0.53.2, run A-27B2B914)", () => {
  it("only guards the knee extensions", () => {
    expect(seatedOnly("knee_extension_bilateral")).toBe(true);
    expect(seatedOnly("sit_to_stand")).toBe(false);
    expect(seatedOnly("shoulder_flexion_right")).toBe(false);
  });
  it("a seated leg, bent or straightened (0.40-0.44 in the run), is never standing", () => {
    const g = new SeatedGuard(true);
    for (let t = 0; t < 5000; t += 33) expect(g.update(t, t % 2000 < 1000 ? 0.40 : 0.44)).toBe(false);
  });
  it("standing (0.62-0.76 in the run) for half a second is standing; seated again for half a second is seated", () => {
    const g = new SeatedGuard(true);
    let t = 0;
    for (; t < STAND_MS - 50; t += 33) expect(g.update(t, 0.65)).toBe(false);
    for (; t < STAND_MS + 100; t += 33) g.update(t, 0.65);
    expect(g.now).toBe(true);
    const back = t;
    for (; t < back + SIT_MS - 50; t += 33) expect(g.update(t, 0.42)).toBe(true);
    for (; t < back + SIT_MS + 100; t += 33) g.update(t, 0.42);
    expect(g.now).toBe(false);
  });
  it("knees out of view change nothing, and an inactive guard never says standing", () => {
    const g = new SeatedGuard(true);
    for (let t = 0; t < 1000; t += 33) g.update(t, 0.7);
    expect(g.update(2000, null)).toBe(true);
    const off = new SeatedGuard(false);
    for (let t = 0; t < 1000; t += 33) expect(off.update(t, 0.9)).toBe(false);
  });
});
