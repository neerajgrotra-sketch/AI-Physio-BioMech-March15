import { describe, expect, it } from "vitest";
import { announceLine, properName } from "./announce";

// v0.140.0 (the owner: "a well defined rule"): every exercise starts the same way.
describe("the exercise announcement", () => {
  it("the first: where we are, the simple and proper names, how, the hold and the reps", () => {
    expect(announceLine({ slug: "shoulder_abduction_left", name: "Left Arm Out", side: "left", index: 0, total: 12, repTarget: 6, holdMs: 3000 }))
      .toBe("Let's start with exercise 1 of 12: Left Arm Out, that's left shoulder abduction. Lift your left arm straight out to the side, up to shoulder height. Hold it 3 seconds, then come back slowly. Six times.");
  });
  it("the next ones, and the last", () => {
    expect(announceLine({ slug: "knee_extension_bilateral", name: "Both Legs Straight", side: "both", index: 8, total: 12, repTarget: 8, holdMs: 0 }))
      .toBe("Now exercise 9 of 12: Both Legs Straight, that's knee extension, both legs. Sitting, straighten both knees until your legs are straight out in front of you. Eight times.");
    expect(announceLine({ slug: "standing_side_bend_left", name: "Side Bend Left", side: "left", index: 11, total: 12, repTarget: 5, holdMs: 2000 }))
      .toMatch(/^Last one, exercise 12 of 12: Side Bend Left, that's standing lateral flexion to the left\. Standing tall, slide your left hand/);
  });
  it("no proper name said twice; an unknown exercise still gets its place and name", () => {
    expect(announceLine({ slug: "sit_to_stand", name: "Sit to Stand", index: 3, total: 5, repTarget: 5 })).toMatch(/^Now exercise 4 of 5: Sit to Stand\. Lean forward/);
    expect(announceLine({ slug: "mystery_move", name: "Arm Circles", side: "center", index: 0, total: 1, repTarget: 10 }))
      .toBe("Here's our exercise: Arm Circles. Ten times.");
    expect(properName("shoulder_flexion_right", "right")).toBe("right shoulder flexion");
  });
});
