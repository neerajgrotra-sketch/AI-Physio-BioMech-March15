import { describe, expect, it } from "vitest";
import { armPosture, choosesPosture, cleanMobility, exerciseCheck, mobilitySummary, supportLine } from "./mobility";

describe("patient mobility profile (v0.21.0)", () => {
  it("keeps only known values", () => {
    expect(cleanMobility({ sitting: "wheelchair", standing: "flying", limits: "  no overhead  ", x: 1 })).toEqual({ sitting: "wheelchair", limits: "no overhead" });
    expect(cleanMobility(null)).toEqual({});
  });
  it("seated or standing for arm exercises", () => {
    expect(armPosture({}, "either")).toBe("either");                       // no profile: the template decides
    expect(armPosture({}, "standing")).toBe("standing");
    expect(armPosture({ standing: "cannot", exercisePosture: "standing" }, "standing")).toBe("seated");
    expect(armPosture({ sitting: "wheelchair" }, "either")).toBe("seated");
    expect(armPosture({ exercisePosture: "seated" }, "standing")).toBe("seated");
    expect(armPosture({ exercisePosture: "standing" }, "seated")).toBe("standing");
    expect(armPosture({ exercisePosture: "standing_when_able" }, "seated")).toBe("either");
  });
  it("standing exercises: not for someone who can't stand, a warning when support is needed", () => {
    expect(exerciseCheck("shoulder_flexion_right", { standing: "cannot" }).allowed).toBe(true);
    expect(exerciseCheck("sit_to_stand", { standing: "cannot" }).allowed).toBe(false);
    expect(exerciseCheck("sit_to_stand", { standing: "with_support" }).warning).toMatch(/support/);
    expect(exerciseCheck("sit_to_stand", { balance: "fall_risk" }).warning).toMatch(/Fall risk/);
    expect(exerciseCheck("sit_to_stand", {}).warning).toBeNull();
  });
  it("a support line when needed, and a summary for the AI coach", () => {
    expect(supportLine({ standing: "independent", balance: "good" })).toBeNull();
    expect(supportLine({ balance: "needs_support" })).toMatch(/hold it/);
    expect(mobilitySummary({})).toBeNull();
    // Sex is only for the physio's typical-range comparison: kept, but never in the AI coach's summary.
    expect(cleanMobility({ sex: "female", dominantHand: "x" })).toEqual({ sex: "female" });
    expect(mobilitySummary({ sex: "female" })).toBeNull();
    expect(mobilitySummary({ sex: "male", standing: "cannot" })).not.toMatch(/male/i);
    const s = mobilitySummary({ standing: "cannot", affectedSide: "left", limits: "no overhead" })!;
    expect(s).toContain("Can't stand");
    expect(s).toContain("never ask them to stand");
    expect(s).toContain("limits: no overhead");
  });
});

describe("v0.24.2: dominant hand", () => {
  it("keeps it, and puts hand buttons on that side unless it is the affected side", async () => {
    const { cleanMobility, buttonSide } = await import("./mobility");
    expect(cleanMobility({ dominantHand: "left" }).dominantHand).toBe("left");
    expect(cleanMobility({ dominantHand: "both" }).dominantHand).toBeUndefined();
    expect(buttonSide({})).toBe("right");
    expect(buttonSide({ dominantHand: "left" })).toBe("left");
    expect(buttonSide({ dominantHand: "right", affectedSide: "right" })).toBe("left");
  });
});

describe("aids (v0.48.0)", () => {
  it("are kept, shown and used in the support line", async () => {
    const { cleanMobility, mobilitySummary, supportLine } = await import("./mobility");
    const m = cleanMobility({ aids: ["walker", "rocket", "caregiver"], balance: "needs_support" });
    expect(m.aids).toEqual(["walker", "caregiver"]);
    expect(cleanMobility({ aids: [] }).aids).toBeUndefined();
    expect(mobilitySummary(m)).toMatch(/aids: uses a walker, a caregiver is with them/);
    expect(supportLine(m)).toMatch(/your walker.*stand close by/);
  });
});

describe("choosesPosture (v0.58.0)", () => {
  it("arm raises and side bends follow the profile; knees and sit to stand don't", () => {
    expect(choosesPosture("shoulder_flexion_right")).toBe(true);
    expect(choosesPosture("standing_side_bend_left")).toBe(true);
    expect(choosesPosture("standing_side_bend_right")).toBe(true);
    expect(choosesPosture("standing_side_bend_alternating")).toBe(true);
    expect(choosesPosture("knee_extension_left")).toBe(false);
    expect(choosesPosture("sit_to_stand")).toBe(false);
  });
});
