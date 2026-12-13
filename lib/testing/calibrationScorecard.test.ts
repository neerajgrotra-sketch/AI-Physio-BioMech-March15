import { existsSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { loadRecording } from "./loadRecording";
import { calibRow, calibSummary, replayCalibration, type CalibReplay } from "./calibrationReplay";

// v0.104.0 (docs/LEENA.md Part 8 M3): the arm quick check replayed on every saved arm recording, as the opening
// scorecard does for placement. Recordings are never committed (lib/testing/recordings/README.md); with none pulled
// this is skipped. Run it before every calibration PR and put the table in the PR.
const DIR = "lib/testing/recordings";
const files = existsSync(DIR) ? readdirSync(DIR).filter((f) => f.endsWith(".json.gz")) : [];

/** Given this long after it starts, a check always ends (the rest step gives up at 20 s, the lift at 25 s). */
export const ENDS_WITHIN_MS = 90_000;

describe("the calibration scorecard over real recordings", () => {
  it.skipIf(!files.length)("replays the check on every arm recording, the same each time, and it always ends", () => {
    const rows: string[] = [];
    const all: CalibReplay[] = [];
    const fulls: CalibReplay[] = [];
    const bad: string[] = [];
    for (const f of files) {
      const rec = loadRecording(`${DIR}/${f}`);
      const c = replayCalibration(rec, { brief: true });
      if (!c) continue;
      const full = replayCalibration(rec);
      all.push(c); fulls.push(full!);
      rows.push(calibRow(f.replace(".json.gz", "").slice(0, 44), c, full));
      if (all.length <= 3 && JSON.stringify(replayCalibration(rec, { brief: true })) !== JSON.stringify(c)) bad.push(`${f}: not the same twice`);
      const last = rec.frames[rec.frames.length - 1]?.[0] - rec.frames[0]?.[0];
      for (const x of [c, full!]) if (x.outcome === "unfinished" && x.from !== null && last - x.from > ENDS_WITHIN_MS) bad.push(`${f}: still running ${((last - x.from) / 1000).toFixed(0)} s on`);
    }
    console.log(`Calibration scorecard (${all.length} arm recordings)\nrules alone: ${JSON.stringify(calibSummary(all))}\nfull talking: ${JSON.stringify(calibSummary(fulls))}\n${rows.join("\n")}`);
    expect(bad).toEqual([]);
  }, 600_000);
});
