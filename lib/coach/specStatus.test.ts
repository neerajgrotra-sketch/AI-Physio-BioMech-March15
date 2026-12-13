import { describe, expect, it } from "vitest";
import { specStatusOf, specsByKey } from "@/lib/coach/specStatus";

describe("specStatusOf", () => {
  it("shares one spec across every side of a movement", () => {
    const specs = specsByKey([{ exercise_key: "shoulder_flexion", status: "approved", version: 3, approved_at: "2026-12-10" }]);
    for (const slug of ["shoulder_flexion_right", "shoulder_flexion_left", "shoulder_flexion_both"]) {
      const s = specStatusOf(slug, specs);
      expect(s.kind).toBe("approved");
      expect(s.label).toBe("Coaching: approved v3");
    }
    expect(specStatusOf("shoulder_abduction_left", specs).kind).toBe("missing");
  });

  it("says a draft isn't used yet, and points to Leena's starter draft when there is one", () => {
    const specs = specsByKey([{ exercise_key: "knee_extension", status: "draft", version: 2, approved_at: null }]);
    expect(specStatusOf("knee_extension_right", specs)).toMatchObject({ kind: "draft", label: "Coaching: draft v2" });
    expect(specStatusOf("shoulder_flexion_right", specsByKey([])).hint).toMatch(/draft ready/);
    expect(specStatusOf("sit_to_stand", specsByKey([])).hint).toMatch(/Claude/);
  });

  it("has no spec for an exercise Leena doesn't measure", () => {
    expect(specStatusOf("ankle_pumps", specsByKey(null))).toMatchObject({ kind: "none", key: null });
  });
});
