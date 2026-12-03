import { describe, expect, it } from "vitest";
import { attemptTag, labelRows, parseLabelRows, scriptAttempts, scriptsFor, stepText, suggestedTarget } from "@/lib/library/captureScripts";

describe("scripts", () => {
  it("offers the abduction scripts on abduction only", () => {
    expect(scriptsFor("shoulder_abduction_left").map((s) => s.id)).toEqual(["clean", "abduction", "abduction_limited", "free"]);
    expect(scriptsFor("knee_extension_left").map((s) => s.id)).toEqual(["clean", "free"]);
  });
  it("plans the attempts, leaving the other-arm attempt out on both arms", () => {
    expect(scriptAttempts("abduction", "shoulder_abduction_left", 6)).toHaveLength(8);
    expect(scriptAttempts("abduction", "shoulder_abduction_bilateral", 6)).toHaveLength(7);
    expect(scriptAttempts("abduction_limited", "shoulder_abduction_bilateral", 6)).toHaveLength(8); // no other-arm attempt in it
    expect(scriptAttempts("clean", "knee_extension_left", 10)).toHaveLength(10);
    expect(scriptAttempts("free", "knee_extension_left", 10)).toEqual([]);
  });
  it("suggests the lower target for the limited script", () => {
    expect(suggestedTarget("abduction_limited", 100)).toBe(65);
    expect(suggestedTarget("abduction", 100)).toBe(100);
  });
  it("says what to do on each attempt", () => {
    const [a1, a2, , a4, a5, a6, a7] = scriptAttempts("abduction", "shoulder_abduction_left", 6);
    expect(stepText(a1)).toBe("A good one: up to the target and hold");
    expect(stepText(a2)).toBe("Lift it forward, in front of you, not out to the side");
    expect(stepText(a4)).toBe("Lift it with the elbow bent");
    expect(stepText(a5)).toBe("Stop short of the target (only half way)");
    expect(stepText(a6)).toBe("Reach the target, then drop straight back down");
    expect(stepText(a7)).toBe("Lift the other arm a little too");
    expect(attemptTag(a2)).toBe("Forward, not out");
    expect(attemptTag(a5)).toBe("Short of target");
    expect(attemptTag(a1)).toBe("Clean");
  });
});

describe("labels from the operator's check", () => {
  const planned = scriptAttempts("abduction", "shoulder_abduction_left", 6);
  it("keeps the plan, records what went differently, drops skipped attempts and adds extras", () => {
    const rows = labelRows(planned, [
      { kind: "planned" },
      { kind: "different", reached: true, held: true, faults: [], note: "went out to the side after all" },
      { kind: "skipped" },
      { kind: "planned" }, { kind: "planned" }, { kind: "planned" }, { kind: "planned" }, { kind: "planned" },
      { kind: "different", reached: false, held: false, faults: ["trunk_lean"] },
    ]);
    expect(rows.map((r) => r.attempt)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(rows[1]).toMatchObject({ reached: true, held: true, faults: [], as_planned: false, note: "went out to the side after all" });
    expect(rows[2]).toMatchObject({ faults: ["bent_elbow"], as_planned: true });
    expect(rows[3]).toMatchObject({ reached: false, as_planned: true, note: "only half way" });
    expect(rows[7]).toMatchObject({ reached: false, held: false, faults: ["trunk_lean"], as_planned: false });
  });
  it("never says held when it wasn't reached", () => {
    expect(labelRows([], [{ kind: "different", reached: false, held: true, faults: [] }])[0].held).toBe(false);
  });
  it("checks rows from outside", () => {
    const rows = labelRows(planned, []);
    expect(parseLabelRows(JSON.parse(JSON.stringify(rows)))).toEqual(rows);
    expect(parseLabelRows([])).toBeNull();
    expect(parseLabelRows([{ ...rows[0], attempt: 3 }])).toBeNull();
    expect(parseLabelRows([{ ...rows[0], faults: ["sneeze"] }])).toBeNull();
    expect(parseLabelRows([{ ...rows[0], faults: ["hold", "bent_elbow", "bent_elbow"] }])?.[0].faults).toEqual(["bent_elbow"]);
  });
});
