import { existsSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { placedUnder, summarise, summaryWords, trialRow, verdictOf, rowWords } from "./specTrial";
import { cleanPositioning } from "./positioningSpec";
import { loadRecording } from "@/lib/testing/loadRecording";
import { scoreOpening } from "@/lib/testing/openingScorecard";

const DIR = "lib/testing/recordings";
const files = existsSync(DIR) ? readdirSync(DIR).filter((f) => f.endsWith(".json.gz") && /shoulder_flexion/.test(f)) : [];

describe("trying a positioning spec on the recordings (v0.101.0)", () => {
  it("says what changed for each recording", () => {
    expect(verdictOf({ before: 9000, after: 9500 })).toBe("same");
    expect(verdictOf({ before: 9000, after: 38000 })).toBe("later");
    expect(verdictOf({ before: 9000, after: 4000 })).toBe("earlier");
    expect(verdictOf({ before: 9000, after: null })).toBe("never");
    expect(verdictOf({ before: null, after: 9000 })).toBe("now_placed");
    expect(verdictOf({ before: null, after: null })).toBe("neither");
    expect(rowWords({ before: 9300, after: null })).toBe("9.3 s → never");
  });

  it("sums it up in a line", () => {
    const s = summarise([{ before: 1500, after: 1500 }, { before: 9000, after: 21000 }, { before: 9000, after: 17000 }, { before: 5000, after: null }]);
    expect(s).toMatchObject({ n: 4, same: 1, later: 2, never: 1, laterMs: 10000 });
    expect(summaryWords(s)).toBe("Of 4 recordings: 1 the same, 2 placed later (10 s on average), 1 never placed.");
    expect(summaryWords(summarise([]))).toContain("No saved recordings");
  });

  it.skipIf(!files.length)("on real recordings: the defaults agree with the scorecard, a stricter spec never places sooner by much", () => {
    for (const f of files) {
      const rec = loadRecording(`${DIR}/${f}`);
      expect(placedUnder(rec, null)).toBe(scoreOpening(rec).placedAt);
      const r = trialRow(rec, null, cleanPositioning({ mustSee: ["hips"] }));
      expect(r.before).toBe(scoreOpening(rec).placedAt);
      if (r.before !== null && r.after !== null) expect(r.after).toBeGreaterThanOrEqual(r.before - 30000);
    }
  }, 30000); // every recording, replayed three times: about 5 s on its own, more in the full run
});
