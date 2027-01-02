import { describe, expect, it } from "vitest";
import { announceLine, properName } from "./announce";
import { CPS, VOICE_LAG_MS, ANNOUNCE_MAX_MS } from "@/lib/testing/startReplay";
import { forSpeech, speechChunks } from "@/lib/voice/forSpeech";

// v0.140.0 (the owner: "a well defined rule"): every exercise starts the same way.
// v0.142.0 (docs/SESSION_SPEC.md R7): short enough to say in 12 s; the proper name the first time only.
describe("the exercise announcement", () => {
  it("the first: where we are, the simple and proper names, how, the reps and the hold", () => {
    expect(announceLine({ slug: "shoulder_abduction_left", name: "Left Arm Out", side: "left", index: 0, total: 12, repTarget: 6, holdMs: 3000 }))
      .toBe("Exercise 1 of 12: Left Arm Out, that's shoulder abduction. Left arm out to the side, to shoulder height. Six times, holding for 3 seconds.");
  });
  it("the next ones, and the last", () => {
    expect(announceLine({ slug: "knee_extension_bilateral", name: "Both Legs Straight", side: "both", index: 8, total: 12, repTarget: 8, holdMs: 0 }))
      .toBe("Next, exercise 9 of 12: Both Legs Straight, that's knee extension. Sitting, straighten both knees all the way. Eight times.");
    expect(announceLine({ slug: "standing_side_bend_left", name: "Side Bend Left", side: "left", index: 11, total: 12, repTarget: 5, holdMs: 2000 }))
      .toBe("Last one, exercise 12 of 12: Side Bend Left, that's lateral flexion. Stand tall, slide your left hand down your leg. Five times, holding for 2 seconds.");
  });
  it("an alternating exercise is said as alternating, whatever side the prescription carries", () => {
    expect(announceLine({ slug: "standing_side_bend_alternating", name: "Side Bend Left and Right", side: "left", index: 8, total: 9, repTarget: 6, holdMs: 5000 }))
      .toBe("Last one, exercise 9 of 9: Side Bend Left and Right, that's lateral flexion. Stand tall, bend to one side, then the other. Six times, holding for 5 seconds.");
  });
  it("the proper name only the first time the patient does the exercise", () => {
    expect(announceLine({ slug: "shoulder_abduction_left", name: "Left Arm Out", side: "left", index: 0, total: 12, repTarget: 6, holdMs: 3000, firstTime: false }))
      .toBe("Exercise 1 of 12: Left Arm Out. Left arm out to the side, to shoulder height. Six times, holding for 3 seconds.");
  });
  it("no proper name said twice; an unknown exercise still gets its place and name", () => {
    expect(announceLine({ slug: "sit_to_stand", name: "Sit to Stand", index: 3, total: 5, repTarget: 5 })).toMatch(/^Next, exercise 4 of 5: Sit to Stand\. Stand up/);
    expect(announceLine({ slug: "mystery_move", name: "Arm Circles", side: "center", index: 0, total: 1, repTarget: 10 }))
      .toBe("Here's our exercise: Arm Circles. Ten times.");
    expect(properName("shoulder_flexion_right", "right")).toBe("right shoulder flexion");
  });
  it("R7: every known exercise's announcement fits in 12 s at the browser voice's pace, even the first time and with a long name", () => {
    const slugs = ["shoulder_flexion_left", "shoulder_flexion_bilateral", "shoulder_abduction_right", "shoulder_abduction_bilateral",
      "knee_extension_left", "knee_extension_bilateral", "standing_side_bend_right", "standing_side_bend_alternating", "sit_to_stand"];
    const sides = ["left", "both", "right", "both", "left", "both", "right", "alternating", null];
    slugs.forEach((slug, i) => {
      const text = announceLine({ slug, name: "Both Arms Forward Up", side: sides[i], index: 10, total: 12, repTarget: 10, holdMs: 3000 });
      const chunks = speechChunks(forSpeech(text));
      const lag = (VOICE_LAG_MS[0] + VOICE_LAG_MS[1]) / 2; // the voice's average start delay, each sentence
      const ms = chunks.reduce((t, c) => t + lag + (c.length / CPS) * 1000, 0);
      expect(ms, text).toBeLessThanOrEqual(ANNOUNCE_MAX_MS);
    });
  });
});

describe("v0.173.0 (Test 006): a retry at the end", () => {
  it("says Once more, never a place past the session's end", async () => {
    const { announceLine } = await import("./announce");
    const a = announceLine({ slug: "shoulder_flexion_bilateral", name: "Both Arms Raise", side: "both", index: 10, total: 9, repTarget: 4, holdMs: 3000, firstTime: false });
    expect(a.startsWith("Once more: Both Arms Raise.")).toBe(true);
    expect(announceLine({ slug: "sit_to_stand", name: "Sit to Stand", index: 2, total: 9, repTarget: 4, retry: true, firstTime: false })).toMatch(/^Once more: Sit to Stand\./);
  });
});
