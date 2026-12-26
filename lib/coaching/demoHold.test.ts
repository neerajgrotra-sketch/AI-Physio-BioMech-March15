import { describe, expect, it } from "vitest";
import { demoHeldByMovement } from "./demoHold";

// v0.151.0 (the run on 2026-12-23): the arms resting at 18-31° (start line 38°) with the tracking wobbling held Leena's
// demonstration for 90 s. Only a real try holds it.
const base = { recentlyActive: true, firstShowing: false, metric: 20, startThreshold: 38, wrongArm: false, wrongWay: false };
describe("what holds Leena's demonstration back", () => {
  it("the tracking's wobble with the arms at rest does not", () => {
    expect(demoHeldByMovement(base)).toBe(false);
    expect(demoHeldByMovement({ ...base, metric: 31 })).toBe(false);
  });
  it("an arm lifting to the start line does", () => {
    expect(demoHeldByMovement({ ...base, metric: 36 })).toBe(true);
    expect(demoHeldByMovement({ ...base, metric: 10, opposite: 60 })).toBe(true);
  });
  it("a wrong arm or wrong way always does; the first showing never waits", () => {
    expect(demoHeldByMovement({ ...base, recentlyActive: false, wrongArm: true })).toBe(true);
    expect(demoHeldByMovement({ ...base, metric: 90, firstShowing: true })).toBe(false);
    expect(demoHeldByMovement({ ...base, metric: 90, recentlyActive: false })).toBe(false);
  });
  // v0.154.0 (the run on 2026-12-26): sitting read 90-113 on the stand score (start 100, target 170), and Leena's
  // demonstration of standing up restarted on every frame.
  const stand = { ...base, startThreshold: 100, target: 170, fixedLines: true };
  it("sitting in the chair does not hold the sit to stand demonstration", () => {
    for (const m of [89, 96, 104, 113, 116]) expect(demoHeldByMovement({ ...stand, metric: m })).toBe(false);
  });
  it("getting up out of the chair does", () => {
    expect(demoHeldByMovement({ ...stand, metric: 130 })).toBe(true);
    expect(demoHeldByMovement({ ...stand, metric: 155 })).toBe(true);
  });
});
