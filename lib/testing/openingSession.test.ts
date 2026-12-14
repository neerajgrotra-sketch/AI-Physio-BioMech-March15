import { describe, it, expect } from "vitest";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { loadRecording } from "./loadRecording";
import { replayOpeningSession } from "./openingSession";
import { check, timelineText } from "./sessionCheck";

// docs/OPENING.md step 2: every saved recording through the opening goal, judged by the session check's rules.
// Recordings are never committed (lib/testing/recordings/README.md); with none, this is skipped.
const DIR = join(__dirname, "recordings");
const files = existsSync(DIR) ? readdirSync(DIR).filter((f) => f.endsWith(".json.gz")) : [];
const sec = (ms: number | null) => (ms === null ? "never" : `${(ms / 1000).toFixed(1)}s`);
const SHOW = (process.env.SHOW_TIMELINE ?? "").split(",").filter(Boolean);

describe.skipIf(!files.length)("the opening goal over the saved recordings", () => {
  it("no fault from the session check in any recording", () => {
    const bad: string[] = [];
    for (const f of files) {
      const r = replayOpeningSession(loadRecording(join(DIR, f)));
      const faults = check(r.timeline);
      if (SHOW.some((s) => f.includes(s))) console.log(`\n=== ${f}\n${timelineText(r.timeline, faults)}\n${r.log.join("\n")}`);
      const row = `${f.padEnd(48)} reps ${String(r.reps).padStart(2)}  open ${sec(r.openedAt)} (live ${sec(r.live.openedAt)}, ${r.live.reps} reps)`
        + `  ${faults.length ? faults.map((x) => `${x.rule}@${(x.t / 1000).toFixed(0)}s`).join(", ") : "ok"}`;
      console.log(row);
      if (faults.length) bad.push(row);
    }
    expect(bad).toEqual([]);
  }, 300000);
});
