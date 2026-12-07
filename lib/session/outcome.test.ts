import { describe, expect, it } from "vitest";
import { doneCount, isToDo, outcomeOf } from "@/lib/session/outcome";

describe("how a session ended (v0.62.2, run A-C6F01AAD)", () => {
  it("finished now with exercises left is finished early, not complete", () => {
    expect(outcomeOf({ status: "completed", pause_reason: null, progress: { done: [], total: 12 } })).toBe("finished_early");
    expect(outcomeOf({ status: "completed", pause_reason: "finished_early", progress: null })).toBe("finished_early");
    expect(outcomeOf({ status: "completed", progress: { done: [0, 1], total: 2 } })).toBe("complete");
    expect(outcomeOf({ status: "completed", progress: null })).toBe("complete");
    expect(outcomeOf({ status: "completed", pause_reason: "closed_by_physio", progress: { done: [], total: 12 } })).toBe("closed_by_physio");
  });
  it("finished early stays to do until the physio closes it", () => {
    expect(isToDo({ status: "completed", progress: { done: [3], total: 12 } })).toBe(true);
    expect(isToDo({ status: "completed", pause_reason: "closed_by_physio", progress: { done: [3], total: 12 } })).toBe(false);
    expect(isToDo({ status: "completed", progress: { done: [0], total: 1 } })).toBe(false);
    expect(isToDo({ status: "paused" })).toBe(true);
    expect(isToDo({ status: "pending" })).toBe(true);
  });
  it("counts done exercises from the list of indexes", () => {
    expect(doneCount({ done: [0, 2] })).toBe(2);
    expect(doneCount({ done: 3 })).toBe(3);
    expect(doneCount(null)).toBe(0);
  });
});
