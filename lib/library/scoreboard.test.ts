import { describe, expect, it } from "vitest";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { join } from "node:path";
import { attemptOf, labelsFor, scoreRecording, type StoredLabel } from "@/lib/library/scoreboard";
import type { Recording } from "@/lib/testing/recording";

const lab = (o: Partial<StoredLabel>): StoredLabel => ({ attempt: 0, source: "script", reached: true, held: true, faults: [], ...o });

describe("labelsFor", () => {
  it("prefers the first physio's review, else the script", () => {
    const rows = [
      lab({ attempt: 1 }), lab({ attempt: 0 }),
      lab({ attempt: 0, source: "physio", labelled_by: "b", created_at: "2026-12-03T10:00:00Z", grade: "full" }),
      lab({ attempt: 0, source: "physio", labelled_by: "a", created_at: "2026-12-02T10:00:00Z", grade: "partial" }),
    ];
    const got = labelsFor(rows);
    expect(got.from).toBe("physio");
    expect(got.labels.map((l) => l.labelled_by)).toEqual(["a"]);
    expect(labelsFor(rows.filter((r) => r.source === "script")).labels.map((l) => l.attempt)).toEqual([0, 1]);
    expect(labelsFor([]).from).toBeNull();
  });
  it("reads missing observations as done", () => {
    expect(attemptOf(lab({ reached: null, held: null, faults: ["bent_elbow"] }))).toEqual({ reached: true, held: true, faults: ["bent_elbow"] });
  });
});

// On a real recording, if one is on this machine (they are never committed).
const DIR = join(__dirname, "../testing/recordings");
const file = existsSync(DIR) ? readdirSync(DIR).find((f) => f.includes("shoulder_abduction_left") && f.endsWith(".json.gz")) : undefined;
describe.skipIf(!file)("scoreRecording on a real recording", () => {
  it("scores the engine against labels and pairs physio grades with its verdicts", () => {
    const rec = JSON.parse(gunzipSync(readFileSync(join(DIR, file!))).toString()) as Recording;
    const rows = Array.from({ length: 6 }, (_, k) => lab({ attempt: k }))
      .concat([lab({ attempt: 0, source: "physio", labelled_by: "p", grade: "full" })]);
    const r = scoreRecording(rec, rows);
    expect(r.score.attempts).toBeGreaterThan(0);
    expect(r.pairs).toHaveLength(1);
  });
});
