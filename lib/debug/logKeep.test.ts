import { describe, it, expect } from "vitest";
import { keepLog } from "@/lib/debug/logKeep";

describe("the session log keeps its decisions (v0.87.2, run A-25DE63B1)", () => {
  it("drops the oldest TRACE and framing lines first, never the session's start", () => {
    // Newest first: lots of recent TRACE, then the session's start further back.
    const entries = [
      ...Array.from({ length: 50 }, (_, i) => ({ category: "TRACE", i })),
      { category: "PLAN-AI", i: -1 },
      ...Array.from({ length: 50 }, (_, i) => ({ category: "FRAMING", i })),
      { category: "SESSION", i: -2 },
    ];
    const kept = keepLog(entries, 20, 100);
    expect(kept.filter((e) => e.category === "TRACE" || e.category === "FRAMING")).toHaveLength(20);
    expect(kept.map((e) => e.category)).toContain("PLAN-AI");
    expect(kept.map((e) => e.category)).toContain("SESSION");
    expect(kept[0]).toBe(entries[0]); // the order is kept
  });

  it("caps the other entries too, newest kept", () => {
    const entries = Array.from({ length: 10 }, (_, i) => ({ category: "VOICE", i }));
    expect(keepLog(entries, 5, 3).map((e) => e.i)).toEqual([0, 1, 2]);
  });
});
