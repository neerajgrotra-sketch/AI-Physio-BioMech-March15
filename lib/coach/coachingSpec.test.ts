import { describe, it, expect } from "vitest";
import { cleanSpec, forSlug, measuredFault, specFacts, specKeyOf, specLine, emptySpec } from "@/lib/coach/coachingSpec";
import { STARTER_SPECS, starterFor } from "@/lib/coach/starterSpecs";

describe("coaching spec", () => {
  it("maps today's slugs to one exercise per movement", () => {
    expect(specKeyOf("shoulder_flexion_right")).toBe("shoulder_flexion");
    expect(specKeyOf("shoulder_flexion_bilateral")).toBe("shoulder_flexion");
    expect(specKeyOf("standing_side_bend_alternating")).toBe("side_bend");
    expect(specKeyOf("sit_to_stand")).toBe("sit_to_stand");
    expect(specKeyOf("right-arm-raise")).toBeNull();
  });

  it("every starter spec passes its own checks", () => {
    for (const [key, spec] of Object.entries(STARTER_SPECS)) {
      const r = cleanSpec(spec);
      expect(r.problems, key).toEqual([]);
      expect(r.spec).toEqual(spec);
    }
    expect(starterFor("shoulder_flexion")?.faults[0].id).toBe("out_to_side");
    expect(starterFor("knee_extension")).toBeNull();
  });

  it("an empty spec lists what is missing", () => {
    const r = cleanSpec(emptySpec());
    expect(r.ok).toBe(false);
    expect(r.problems.join(" ")).toMatch(/clinical objective/);
    expect(r.problems.join(" ")).toMatch(/No faults/);
  });

  it("refuses degrees and long cues, and keeps unknown faults as custom", () => {
    const r = cleanSpec({
      ...STARTER_SPECS.shoulder_flexion,
      faults: [
        { id: "out_to_side", label: "Out", why: "x", cues: ["Lift to 90 degrees."] },
        { id: "made_up", label: "Wrist flicking up", why: "y", cues: ["Keep your wrist level and soft and relaxed and calm and easy and gentle all the way up."] },
        { id: "out_to_side", label: "Duplicate", why: "z", cues: ["a"] },
      ],
    });
    expect(r.ok).toBe(false);
    expect(r.problems.some((p) => /degrees/.test(p))).toBe(true);
    expect(r.problems.some((p) => /over 16 words/.test(p))).toBe(true);
    expect(r.spec.faults.map((f) => f.id)).toEqual(["out_to_side", "custom_wrist_flicking_up"]);
  });

  it("tidies phases into order and drops unknown ones", () => {
    const r = cleanSpec({ ...STARTER_SPECS.shoulder_flexion, phases: [{ phase: "lower", focus: "slow" }, { phase: "bogus", focus: "x" }, { phase: "start", focus: "tall" }] });
    expect(r.spec.phases.map((p) => p.phase)).toEqual(["start", "lower"]);
  });

  it("keeps only the faults that fit the side", () => {
    const spec = STARTER_SPECS.shoulder_flexion;
    const one = forSlug(spec, "shoulder_flexion_right").faults.map((f) => f.id);
    const both = forSlug(spec, "shoulder_flexion_bilateral").faults.map((f) => f.id);
    expect(one).toContain("other_arm");
    expect(one).not.toContain("uneven_arms");
    expect(both).toContain("uneven_arms");
    expect(both).not.toContain("other_arm");
  });

  it("says which faults the camera checks, in the AI's facts", () => {
    expect(measuredFault("bent_elbow")).toBe(true);
    expect(measuredFault("shoulder_hiking")).toBe(false);
    const facts = specFacts(forSlug(STARTER_SPECS.shoulder_flexion, "shoulder_flexion_right")).join("\n");
    expect(facts).toMatch(/Fault 1 \(most important\), Drifting out to the side \(the camera checks it\)/);
    expect(facts).toMatch(/Shoulder hiking \(shrugging\) \(not measured/);
    expect(facts).toMatch(/Stop pushing/);
    expect(specFacts(null)).toEqual([]);
    expect(specLine(STARTER_SPECS.shoulder_flexion, 2)).toMatch(/^coaching spec v2: 8 faults/);
  });
});

describe("specFacts with today's focus (v0.87.2, run A-25DE63B1)", () => {
  it("gives the plan's focus faults in full and the rest in one line, so the brain's view stays small", () => {
    const spec = STARTER_SPECS.shoulder_flexion;
    const all = specFacts(spec).join("\n");
    const focused = specFacts(spec, ["out_to_side"]);
    const text = focused.join("\n");
    expect(text).toMatch(/Fault \d+ .*Cues, in turn/);
    expect(focused.filter((l) => l.startsWith("Fault ")).length).toBe(1);
    expect(text).toMatch(/Also in the spec, after today's focus:/);
    expect(text.length).toBeLessThan(all.length);
    // No focus given: every fault in full, as before.
    expect(specFacts(spec).filter((l) => l.startsWith("Fault ")).length).toBe(spec.faults.length);
  });
});
