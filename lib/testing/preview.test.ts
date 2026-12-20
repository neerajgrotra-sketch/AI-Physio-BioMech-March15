import { describe, expect, it } from "vitest";
import { existsSync } from "fs";
import { loadRecording } from "@/lib/testing/loadRecording";
import { previewOne, changedKeys, diffWords } from "./preview";
import { COACH_DEFAULTS } from "@/lib/coach/coachSettings";
import { TUNING, TUNING_DEFAULTS } from "@/lib/coach/tuning";

const dir = "lib/testing/recordings";
const bend = "A-E8A38423-6-standing_side_bend_right.json.gz";

describe("v0.132.0 (step 3): the Coach Lab's preview on recordings", () => {
  it("sorts changed settings by what the replay can show", () => {
    const c = changedKeys(COACH_DEFAULTS, { ...COACH_DEFAULTS, armOverFloor: 0.55, quietCorrectionSeconds: 5, voiceRate: 1.1, stallReleaseSeconds: 30 });
    expect(c.replayed.sort()).toEqual(["armOverFloor", "stallReleaseSeconds"]);
    expect(c.voiceOnly).toEqual(["quietCorrectionSeconds"]);
    expect(c.other).toEqual(["voiceRate"]);
  });

  it.runIf(existsSync(`${dir}/${bend}`))("the run's side bend: no arm easing (floor = line) misses more for the arm; nothing changed, nothing differs", () => {
    const rec = loadRecording(`${dir}/${bend}`);
    const same = previewOne(rec, COACH_DEFAULTS, COACH_DEFAULTS);
    expect(same.changed).toBe(false);
    expect(diffWords(same)).toBe("no change");
    const r = previewOne(rec, COACH_DEFAULTS, { ...COACH_DEFAULTS, armOverFloor: COACH_DEFAULTS.armOverLine });
    expect(r.after.eases).toBeLessThan(r.before.eases);
    expect(diffWords(r)).toMatch(/eased \d → \d/);
    expect(TUNING).toEqual(TUNING_DEFAULTS);   // put back
  }, 120000);
});
