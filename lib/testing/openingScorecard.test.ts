import { existsSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { loadRecording } from "./loadRecording";
import { scoreOpening } from "./openingScorecard";

// v0.98.0 (docs/LEENA.md Part 7): every saved recording's opening, held to "intelligence advises, never blocks".
// Recordings are never committed (lib/testing/recordings/README.md); with none pulled this is skipped.
const DIR = "lib/testing/recordings";
const files = existsSync(DIR) ? readdirSync(DIR).filter((f) => f.endsWith(".json.gz")) : [];

/** Placement may follow the moment the camera can measure by at most this (the tracker's hold still, a move). */
export const MAX_LAG_MS = 4000;
/** Placement may come at most this much later than the live session placed them (older rules, real time). */
export const LATER_THAN_LIVE_MS = 2000;
/** v0.114.0: recordings of a patient sitting turned to the camera (placement is held for it: `turned_away`), so the
 *  "measurable" moment (which doesn't look at the turn) comes long before placement, and the live session placed them
 *  at once. Checked the other way round: held past the live placement. */
export const TURNED = ["A-880C2AA6-0-", "A-880C2AA6-0b-"];

/** v0.118.0 (run A-22AEC991, the fourth): placing needs room where the hand rests. Here the live session placed a
 *  patient whose resting hands were below the picture (the camera looking down from above) on a hand raised to the
 *  face, and lost them five times; they are now placed once the camera shows the hips (118 s). */
export const REST_ROOM = ["A-22AEC991-0d-"];
/** Step 3 (19 Dec): run A-C6F01AAD's Both Arms Raise and Side Bend Right start already placed (carried over from the
 *  exercise before) while the patient is still moving from it; placing from nothing takes 15.5 s and 4 s here, where
 *  the live session carried the placement over. No opening to judge. */
export const CARRIED_MOVING = ["A-C6F01AAD-5-shoulder_flexion_bilateral", "A-C6F01AAD-6-standing_side_bend_right"];

describe("the opening scorecard over real recordings", () => {
  it.skipIf(!files.length)("places as soon as the camera can measure, and never later than the live session did", () => {
    const rows: string[] = [];
    const bad: string[] = [];
    for (const f of files) {
      const s = scoreOpening(loadRecording(`${DIR}/${f}`));
      const sec = (v: number | null) => (v === null ? "  -  " : (v / 1000).toFixed(1).padStart(5));
      rows.push(`${f.slice(0, 44).padEnd(44)} measurable ${sec(s.measurableAt)}  placed ${sec(s.placedAt)}  live ${sec(s.liveAt)}  lines ${s.linesBefore}`);
      if (TURNED.some((p) => f.startsWith(p))) {
        if (s.placedAt !== null && s.liveAt !== null && s.placedAt <= s.liveAt + LATER_THAN_LIVE_MS) bad.push(`${f}: turned, but placed at once (${sec(s.placedAt)})`);
        continue;
      }
      if (CARRIED_MOVING.some((p) => f.startsWith(p))) continue;
      if (s.measurableAt !== null && (s.placedAt === null || s.lagMs! > MAX_LAG_MS)) bad.push(`${f}: measurable at ${sec(s.measurableAt)}, placed ${sec(s.placedAt)}`);
      // v0.104.1: a recording that starts already placed (the part after a pause, A-22AEC991-0b) has no opening to
      // compare; placementRecordings.test.ts covers what happens after placement.
      if (s.liveAt !== null && s.liveAt < 100) continue;
      if (REST_ROOM.some((p) => f.startsWith(p))) continue;
      if (s.liveAt !== null && (s.placedAt === null || s.placedAt > s.liveAt + LATER_THAN_LIVE_MS)) bad.push(`${f}: live placed at ${sec(s.liveAt)}, now ${sec(s.placedAt)}`);
    }
    console.log(`Opening scorecard (seconds from the recording's start)\n${rows.join("\n")}`);
    expect(bad).toEqual([]);
  });
});
