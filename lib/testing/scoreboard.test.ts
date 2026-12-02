// ============================================================
// lib/testing/scoreboard.test.ts
// ============================================================
// The scoreboard (docs/ARCHITECTURE.md, the abduction proof, part 1): every recording in lib/testing/recordings/ that
// has labels (`<recording>.labels.json`) is replayed through the rep engine and scored against them. It prints one
// line per recording, a total per exercise, and the proof's pass criteria. Today it scores the current engine; the
// spec-driven engine (part 3) is added beside it, so the two are compared on the same labels.
//
// A labels file is either a list of attempts, as they were done (relative to the patient's own target):
//   { "recording": "A-…-3-shoulder_abduction_left.json.gz", "source": "review",
//     "attempts": [ { "reached": true, "held": true, "faults": [] }, { "reached": true, "held": true, "faults": ["in_front"] } ] }
// or one of the owner's scripted runs (SCRIPTS in labels.ts: "abduction" or "abduction_limited"):
//   { "recording": "A-…-3-shoulder_abduction_left.json.gz", "script": "abduction_limited" }
// Labels and recordings are never committed (.gitignore). With none, this prints nothing and passes.
// ============================================================

import { describe, expect, it } from "vitest";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { join } from "node:path";
import { replayRecording } from "@/lib/testing/replay";
import type { Recording } from "@/lib/testing/recording";
import { labelsFromScript, passCriteria, score, total, type Labels, type Score } from "@/lib/testing/labels";

const DIR = join(__dirname, "recordings");
const labelFiles = existsSync(DIR) ? readdirSync(DIR).filter((f) => f.endsWith(".labels.json")).sort() : [];

function loadLabels(file: string): Labels {
  const raw = JSON.parse(readFileSync(join(DIR, file), "utf8"));
  if (raw.script === "abduction" || raw.script === "abduction_limited") return labelsFromScript(raw.recording, raw.script, /bilateral/.test(raw.recording));
  return raw as Labels;
}

const line = (name: string, s: Score) =>
  `${name.padEnd(46)} attempts ${String(s.attempts).padStart(3)} | found ${s.found} | right ${String(s.correct).padStart(3)} | ` +
  `clean failed ${s.cleanFailed}/${s.cleanAttempts} | flawed passed ${s.flawedPassed}/${s.flawed}` +
  (s.extras ? ` | extra events ${s.extras}` : "");

describe.skipIf(labelFiles.length === 0)("scoreboard: the rep engine against labels", () => {
  it("scores every labelled recording (a report; the proof decides with it)", () => {
    const byExercise = new Map<string, Score[]>();
    const out: string[] = ["", "SCOREBOARD (current engine)"];
    for (const file of labelFiles) {
      const labels = loadLabels(file);
      const path = join(DIR, labels.recording);
      if (!existsSync(path)) { out.push(`${labels.recording}: recording not found, skipped`); continue; }
      const rec = JSON.parse(gunzipSync(readFileSync(path)).toString()) as Recording;
      const s = score(labels, replayRecording(rec).events);
      out.push(line(labels.recording, s));
      const ex = labels.recording.replace(/^A-[0-9A-F]+-\d+-/, "").replace(/\.json(\.gz)?$/, "");
      byExercise.set(ex, [...(byExercise.get(ex) ?? []), s]);
    }
    const all: Score[] = [];
    for (const [ex, list] of byExercise) { const t = total(list); all.push(t); out.push(line(`TOTAL ${ex}`, t)); }
    out.push("PASS CRITERIA (all labelled recordings):");
    for (const c of passCriteria(total(all))) out.push(`  ${c.ok === null ? "INFO" : c.ok ? "PASS" : "FAIL"}  ${c.name}: ${c.detail}`);
    console.log(out.join("\n"));
    expect(all.length).toBeGreaterThan(0);
  });
});
