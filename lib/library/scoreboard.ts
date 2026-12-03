// ============================================================
// lib/library/scoreboard.ts
// ============================================================
// The scoreboard in the Library (docs/ARCHITECTURE.md D4, step 0b PR 5): one recording replayed through today's rules
// and scored against its labels (lib/testing/labels.ts `score`, the same scoring as scoreboard.test.ts), and the
// physio's grades set against the engine's verdict on each attempt the review screen found (lib/library/review.ts), for
// physio agreement. Labels as stored (recording_labels rows) are turned into attempts here.
// Pure. Tested by scoreboard.test.ts in this folder.
// ============================================================

import { replayRecording } from "@/lib/testing/replay";
import { decodeFrames, type Recording } from "@/lib/testing/recording";
import { score, type Attempt, type Fault, type Score } from "@/lib/testing/labels";
import { findAttempts, verdicts } from "@/lib/library/review";
import { gradeCounts } from "@/lib/library/coverage";

/** A recording_labels row, as much as the scoreboard needs. */
export type StoredLabel = {
  attempt: number; source: "script" | "physio"; reached: boolean | null; held: boolean | null; faults: string[];
  grade?: string | null; labelled_by?: string | null; created_at?: string;
};

export const attemptOf = (l: StoredLabel): Attempt => ({ reached: l.reached ?? true, held: l.held ?? true, faults: (l.faults ?? []) as Fault[] });

/**
 * The attempts a recording is judged by: the first physio's review where there is one (physio rows by the earliest
 * reviewer), else the script's labels; in attempt order. Empty when it has neither.
 */
export function labelsFor(rows: StoredLabel[]): { from: "physio" | "script" | null; labels: StoredLabel[] } {
  const physio = rows.filter((l) => l.source === "physio" && l.labelled_by);
  if (physio.length) {
    const first = [...physio].sort((a, b) => (a.created_at ?? "").localeCompare(b.created_at ?? ""))[0].labelled_by;
    return { from: "physio", labels: physio.filter((l) => l.labelled_by === first).sort((a, b) => a.attempt - b.attempt) };
  }
  const script = rows.filter((l) => l.source === "script").sort((a, b) => a.attempt - b.attempt);
  return { from: script.length ? "script" : null, labels: script };
}

export type RecordingScore = {
  score: Score;
  /** Each physio-graded attempt: would the physio count it, did the engine. */
  pairs: Array<{ physioCounts: boolean | null; engineCounted: boolean | null }>;
};

export function scoreRecording(rec: Recording, rows: StoredLabel[]): RecordingScore {
  const out = replayRecording(rec);
  const { labels } = labelsFor(rows);
  const s = score({ recording: rec.slug, source: "review", attempts: labels.map(attemptOf) }, out.events);
  const t = decodeFrames(rec).map((f) => f.frame.timestamp);
  const found = findAttempts(t, out.metric, out.prescription.startThreshold, out.prescription.finishThreshold ?? out.prescription.startThreshold);
  const { per } = verdicts(found, out.events);
  const pairs = rows.filter((l) => l.source === "physio" && l.grade).map((l) => {
    const v = per[l.attempt];
    return { physioCounts: gradeCounts(l.grade), engineCounted: !v || v.kind === "none" ? null : v.kind === "counted" };
  });
  return { score: s, pairs };
}
