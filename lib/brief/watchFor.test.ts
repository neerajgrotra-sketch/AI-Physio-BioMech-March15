import { describe, expect, it } from "vitest";
import { alsoSeen, cleanWatch, defaultWatch, tallyLine, WATCH, watchFacts, watchFor, watchLine, watchTally } from "./watchFor";
import { compileBrief, exerciseFacts, knows } from "./brief";

describe("what to watch for", () => {
  it("offers only the faults that fit the exercise", () => {
    const ids = (slug: string) => watchFor(slug).map((w) => w.id);
    expect(ids("shoulder_flexion_right")).toContain("out_to_side");
    expect(ids("shoulder_flexion_right")).toContain("other_arm");
    expect(ids("shoulder_flexion_bilateral")).not.toContain("other_arm");
    expect(ids("shoulder_abduction_left")).toContain("in_front");
    expect(ids("shoulder_abduction_left")).not.toContain("out_to_side");
    expect(ids("sit_to_stand")).toContain("hands_push");
    expect(ids("knee_extension_right")).not.toContain("bent_elbow");
    // every exercise kind has something
    for (const s of ["shoulder_flexion_left", "shoulder_abduction_bilateral", "knee_extension_bilateral", "sit_to_stand", "standing_side_bend_left"]) expect(watchFor(s).length).toBeGreaterThan(1);
    expect(new Set(WATCH.map((w) => w.id)).size).toBe(WATCH.length);
  });
  it("cleans the stored choices: known, fitting, at most three", () => {
    expect(cleanWatch(["shoulder_hiking", "bent_elbow", "hands_push", "nope", "trunk_lean", "rushing"], "shoulder_flexion_right")).toEqual(["bent_elbow", "shoulder_hiking", "trunk_lean", "rushing"]);
    expect(cleanWatch(null, "sit_to_stand")).toEqual([]);
  });
  it("says it in plain words and tells the AI", () => {
    expect(watchLine([])).toBeNull();
    expect(watchLine(["bent_elbow"])).toBe("Your physio asked me to keep an eye on keeping your arm straight.");
    expect(watchLine(["bent_elbow", "shoulder_hiking", "rushing"])).toBe("Your physio asked me to keep an eye on keeping your arm straight and keeping your shoulder down and relaxed.");
    expect(watchFacts(["shoulder_hiking"])[0]).toMatch(/shrugging.*correct it before anything else/);
  });
  it("counts the measured faults from the reps", () => {
    const reps = [{ reason: null }, { reason: "failed_straight_arm" }, { reason: "failed_hold" }, { reason: "failed_straight_arm" }];
    const t = watchTally(["bent_elbow", "shoulder_hiking"], reps);
    expect(tallyLine(t[0])).toBe("Bent elbow: 2 of 4 repetitions");
    expect(tallyLine(t[1])).toBe("Shoulder hiking (shrugging): watched by Leena's AI (not measured)");
  });
  it("goes into the Brief", () => {
    const b = compileBrief({ exercises: [{ slug: "shoulder_flexion_right", name: "Right Arm Raise", watch: ["bent_elbow", "hands_push"] }] });
    expect(b.exercises[0].watch).toEqual(["bent_elbow"]);
    expect(exerciseFacts(b.exercises[0]).join(" ")).toMatch(/watch for, most important first: the elbow bending/);
    expect(knows(b).lines.join(" ")).toMatch(/Right Arm Raise: watches for bent elbow/);
  });
});

describe("defaults, priority and what is counted anyway (v0.53.0)", () => {
  it("each exercise starts with its usual faults, most important first", () => {
    expect(defaultWatch("shoulder_flexion_right")).toEqual(["out_to_side", "bent_elbow", "shoulder_hiking"]);
    expect(defaultWatch("shoulder_abduction_left")).toEqual(["in_front", "bent_elbow", "shoulder_hiking"]);
    expect(defaultWatch("shoulder_flexion_bilateral")).toEqual(["uneven_arms", "bent_elbow"]);
    expect(defaultWatch("knee_extension_bilateral")).toEqual(["knee_not_straight", "trunk_lean"]);
    expect(defaultWatch("sit_to_stand")).toEqual(["hands_push", "rushing"]);
    expect(defaultWatch("standing_side_bend_left")).toEqual(["arm_over", "twisting"]);
    for (const slug of ["shoulder_flexion_left", "shoulder_abduction_bilateral", "knee_extension_right"])
      expect(cleanWatch(defaultWatch(slug), slug)).toEqual(defaultWatch(slug));
  });
  it("no limit of three; the usual faults come first", () => {
    const all = watchFor("shoulder_flexion_right").map((w) => w.id);
    expect(cleanWatch(all, "shoulder_flexion_right").slice(0, 3)).toEqual(["out_to_side", "bent_elbow", "shoulder_hiking"]);
    expect(cleanWatch(all, "shoulder_flexion_right")).toHaveLength(all.length);
  });
  it("the AI gets them all, the first two marked most important", () => {
    const f = watchFacts(["out_to_side", "bent_elbow", "shoulder_hiking"])[0];
    expect(f).toMatch(/most important first: the arm drifting.*; the elbow bending.*Also watch for: the shoulder shrugging/);
  });
  it("measured faults are counted even when not ticked", () => {
    const reps = [{ reason: "failed_isolation" }, { reason: null }, { reason: "failed_straight_arm" }];
    expect(alsoSeen("shoulder_flexion_right", ["bent_elbow"], reps).map(tallyLine)).toEqual(["The other arm joining in: 1 of 3 repetitions"]);
  });
});
