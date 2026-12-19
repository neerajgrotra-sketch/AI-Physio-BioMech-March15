// v0.126.0: the session check (lib/testing/wholeSession.ts). Any change to how a recorded session plays out fails here
// until accepted: UPDATE_WHOLE_SESSION=1 npx vitest run lib/testing/wholeSession.test.ts
import { describe, it, expect } from "vitest";
import { existsSync, readFileSync, writeFileSync, readdirSync } from "node:fs";
import { baselineOf, changes, checkAll, reportLines, type Baseline } from "./wholeSession";

const dir = "lib/testing/recordings";
const basePath = "lib/testing/wholeSessionBaseline.json";
const have = existsSync(dir) && readdirSync(dir).some((f) => f.endsWith(".json.gz"));

describe("the whole-session check: every recorded session, replayed as a whole", () => {
  it.runIf(have)("plays out as last accepted", () => {
    const all = checkAll(dir);
    const report = reportLines(all);
    console.log(report.join("\n"));
    const now = baselineOf(all);
    if (process.env.UPDATE_WHOLE_SESSION === "1" || !existsSync(basePath)) {
      const was: Baseline = existsSync(basePath) ? JSON.parse(readFileSync(basePath, "utf8")) : {};
      writeFileSync(basePath, JSON.stringify({ ...was, ...now }, null, 1) + "\n");
      return;
    }
    const was: Baseline = JSON.parse(readFileSync(basePath, "utf8"));
    const diff = changes(was, now);
    expect(diff, `changed from wholeSessionBaseline.json (look, then accept with UPDATE_WHOLE_SESSION=1):\n${diff.join("\n")}`).toEqual([]);
  }, 600000);
});

describe("changes", () => {
  it("says what changed in words", () => {
    const was: Baseline = { a: { reps: 6, fails: [], finished: true, stuckS: 0 } };
    expect(changes(was, { a: { reps: 4, fails: ["failed_hold"], finished: false, stuckS: 30 }, b: { reps: 0, fails: [], finished: false, stuckS: 0 } }))
      .toEqual(["a: reps 6 -> 4; misses [] -> [failed_hold]; NO LONGER FINISHES; stuck 0 s -> 30 s"]);
    expect(changes(was, was)).toEqual([]);
  });
});
