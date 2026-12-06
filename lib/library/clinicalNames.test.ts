import { describe, expect, it } from "vitest";
import { clinicalName, regionOf, templateLine, templateNames } from "@/lib/library/clinicalNames";

describe("clinical names", () => {
  it("names every current template from its slug", () => {
    expect(clinicalName("shoulder_flexion_right")).toBe("Shoulder Flexion (Right)");
    expect(clinicalName("shoulder_flexion_bilateral")).toBe("Bilateral Shoulder Flexion");
    expect(clinicalName("shoulder_abduction_left")).toBe("Shoulder Abduction (Left)");
    expect(clinicalName("knee_extension_bilateral")).toBe("Bilateral Seated Knee Extension");
    expect(clinicalName("standing_side_bend_right")).toBe("Lateral Trunk Flexion (Right)");
    expect(clinicalName("standing_side_bend_alternating")).toBe("Lateral Trunk Flexion (Alternating Left and Right)");
    expect(clinicalName("sit_to_stand")).toBe("Sit-to-Stand");
    expect(clinicalName("neck_rotation_left")).toBeNull();
  });
  it("puts the simple name under it, and keeps unknown templates as they are", () => {
    expect(templateNames({ slug: "shoulder_abduction_left", display_name: "Left Arm Out" })).toEqual({ title: "Shoulder Abduction (Left)", simple: "Left Arm Out" });
    expect(templateNames({ slug: "sit_to_stand", display_name: "Sit-to-Stand" }).simple).toBeNull();
    expect(templateNames({ slug: "custom", display_name: "Wall Push" })).toEqual({ title: "Wall Push", simple: null });
    expect(templateLine({ slug: "knee_extension_left", display_name: "Left Leg Straighten" })).toBe("Seated Knee Extension (Left) · Left Leg Straighten");
    expect(regionOf("standing_side_bend_left")).toBe("Trunk");
  });
});
