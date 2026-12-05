import { describe, expect, it } from "vitest";
describe("guardrails with a precaution (v0.48.0)", () => {
  it("refuses encouraging more when the target is at the ceiling", async () => {
    const { check, freshGuard } = await import("./guardrails");
    const l = { target: 118, start: 30, repTarget: 6, holdMs: 2000, counted: 2, tried: 2 };
    const d = { say: "Reach a little higher!", action: { type: "encourage_more" as const } };
    expect(check(d, { ...l, ceiling: 120 }, freshGuard(), 0).decision).toBeNull();
    expect(check(d, { ...l, ceiling: 160 }, freshGuard(), 0).decision?.action.type).toBe("encourage_more");
    expect(check(d, l, freshGuard(), 0).decision?.action.type).toBe("encourage_more");
  });
});
