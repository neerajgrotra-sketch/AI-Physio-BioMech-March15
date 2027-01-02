// Engine step 1: the checks, from the movement files, are exactly what SessionRunner worked out inline before
// (`before`, kept here as it was at v0.167.3), for every exercise on every side.
import { describe, expect, it } from "vitest";
import { coachChecks, shakeFaults } from "./limbChecks";
import { REGISTRY } from "@/lib/exercises/movements/index";
import { movementOf, ruleFor } from "@/lib/exercises/rulebook";

function before(slug: string, side: string) {
  const must = ruleFor(slug)?.direction?.must ?? null;
  const flexion = must === "forward", abduction = must === "out_to_side";
  const oneArmCurl = movementOf(slug) === "elbow_flexion" && (side === "right" || side === "left");
  const knee = movementOf(slug) === "knee_extension";
  const kneeRaise = movementOf(slug) === "hip_flexion" && (side === "right" || side === "left");   // v0.170.0
  const cross = movementOf(slug) === "elbow_to_knee" && (side === "right" || side === "left");   // v0.175.0
  return {
    opposite: (flexion || abduction) && side !== "both" ? (abduction ? "arm_side" : "arm_forward")
      : knee && side !== "both" ? "knee" : oneArmCurl ? "far_curl" : kneeRaise ? "knee_raise" : cross ? "cross_knee" : null,
    oppositeHidden: (knee || oneArmCurl || kneeRaise) && side !== "both",
    oneSideOnly: (flexion || abduction) && side === "both" ? "arms" : knee && side === "both" ? "knees" : null,
  };
}

const CASES = REGISTRY.flatMap((m) => Object.entries(m.slugs).map(([k, slug]) => ({ slug: slug!, side: k })));
describe("coachChecks", () => {
  it("matches the session screen's old inline checks on every exercise and side", () => {
    for (const { slug, side } of CASES) {
      const c = coachChecks(slug, side);
      expect({ opposite: c.opposite, oppositeHidden: c.oppositeHidden, oneSideOnly: c.oneSideOnly }, `${slug} ${side}`).toEqual(before(slug, side));
    }
    expect(CASES.length).toBeGreaterThan(15);
  });
  it("an alternating exercise judges the side in turn", () => {
    expect(coachChecks("shoulder_flexion_alternating", "right").opposite).toBe("arm_forward");
    expect(coachChecks("standing_side_bend_alternating", "left").wrongWay).toBe(true);
  });
  it("lists the faults she shakes her head at", () => {
    expect(shakeFaults(coachChecks("shoulder_flexion_right", "right"))).toEqual(["wrongArm", "otherUp", "plane", "straight", "upright", "held"]);
    expect(shakeFaults(coachChecks("elbow_flexion_right", "right"))).toEqual(["wrongArm"]);
    expect(shakeFaults(coachChecks("sit_to_stand", "both"))).toEqual(["sitDown"]);   // v0.168.0
    expect(shakeFaults(coachChecks("hip_flexion_left", "left"))).toEqual(["wrongArm"]);   // v0.170.0
    expect(shakeFaults(coachChecks("mini_squat", "both"))).toEqual(["upright"]);   // v0.174.0
    expect(shakeFaults(coachChecks("elbow_to_knee_right", "right"))).toEqual(["wrongArm", "otherUp", "upright"]);   // v0.175.0
  });
});
