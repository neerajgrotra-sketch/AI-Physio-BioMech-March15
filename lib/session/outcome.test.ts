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

describe("v0.137.0: protocols not finished in time close themselves", () => {
  const now = new Date("2026-12-20T12:00:00Z");
  const ago = (h: number) => new Date(now.getTime() - h * 3_600_000).toISOString();
  const row = (status: string, h: number | null, extra: Record<string, unknown> = {}) =>
    ({ status, pause_reason: null, progress: h === null ? null : { done: [0, 1], total: 6, updated_at: ago(h) }, ...extra });

  it("started and untouched for the clinic's days: overdue; sooner, or never started, or done: not", async () => {
    const { isOverdue, CLOSE_UNFINISHED_DAYS } = await import("@/lib/session/outcome");
    expect(CLOSE_UNFINISHED_DAYS).toBe(2);
    expect(isOverdue(row("paused", 49), now, 2)).toBe(true);
    expect(isOverdue(row("in_progress", 48), now, 2)).toBe(true);
    expect(isOverdue(row("completed", 72, { pause_reason: "finished_early" }), now, 2)).toBe(true);
    expect(isOverdue(row("paused", 47), now, 2)).toBe(false);
    expect(isOverdue(row("paused", 49), now, 7)).toBe(false);
    expect(isOverdue(row("pending", 500), now, 2)).toBe(false);
    expect(isOverdue(row("completed", 500, { progress: { done: [0, 1, 2, 3, 4, 5], total: 6, updated_at: ago(500) } }), now, 2)).toBe(false);
    expect(isOverdue(row("completed", 500, { pause_reason: "closed_by_physio" }), now, 2)).toBe(false);
    expect(isOverdue(row("paused", null), now, 2)).toBe(false);
  });

  it("closed for that reason: no longer to do, its own outcome", () => {
    const s = row("completed", 100, { pause_reason: "closed_unfinished" });
    expect(outcomeOf(s)).toBe("closed_unfinished");
    expect(isToDo(s)).toBe(false);
  });

  it("closeOverdue writes only the overdue rows and updates them in place", async () => {
    const { closeOverdue } = await import("@/lib/session/closeOverdue");
    const calls: { patch: unknown; ids: unknown }[] = [];
    const db = { from: () => ({ update: (patch: unknown) => ({ in: (_c: string, ids: unknown) => ({ in: async () => { calls.push({ patch, ids }); return { error: null }; } }) }) }) };
    const rows = [{ id: "a", ...row("paused", 60) }, { id: "b", ...row("paused", 10) }, { id: "c", ...row("pending", null) }];
    expect(await closeOverdue(db, rows, 2, now)).toEqual(["a"]);
    expect(calls).toHaveLength(1);
    expect(calls[0].ids).toEqual(["a"]);
    expect(calls[0].patch).toMatchObject({ status: "completed", pause_reason: "closed_unfinished" });
    expect(rows[0]).toMatchObject({ status: "completed", pause_reason: "closed_unfinished" });
    expect(rows[1].status).toBe("paused");
    // A failed write changes nothing shown.
    const bad = { from: () => ({ update: () => ({ in: () => ({ in: async () => ({ error: { message: "no" } }) }) }) }) };
    const r2 = [{ id: "d", ...row("paused", 60) }];
    expect(await closeOverdue(bad, r2, 2, now)).toEqual([]);
    expect(r2[0].status).toBe("paused");
  });
});
