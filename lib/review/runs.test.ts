import { describe, expect, it } from "vitest";
import { endedWords, faultsOf, runSummary, toReview, type RunRow } from "@/lib/review/runs";

const ex = (slug: string, done: number, planned: number, avg: number | null, target: number | null, extra = {}) => ({
  slug, reps_prescribed: planned, reps_successful: done, avg_metric_degrees: avg, target_metric_degrees: target, ...extra,
});
const run = (id: string, at: string, exercises: RunRow["exercises"], extra: Partial<RunRow> = {}): RunRow => ({
  id, prescription_id: "s1", patient_id: "p1", started_at: at, duration_ms: 600_000, mobility_score: 75,
  patient_feedback: "great", physio_reviewed: false, exercises, ...extra,
});

describe("runSummary", () => {
  it("a full run: completed, reps, score, reach averaged", () => {
    const s = runSummary(run("1", "2026-12-07T10:00:00Z", [ex("shoulder_flexion_right", 6, 6, 95, 100), ex("knee_extension_right", 6, 6, 160, 170)]), 2);
    expect(s).toMatchObject({ ended: "complete", exercisesDone: 2, exercisesTotal: 2, reps: 12, repsPlanned: 12, score: 75, minutes: 10, reviewed: false });
    expect(s.reach).toBe(Math.round((95 + 88) / 2)); // 95% and (160-90)/(170-90) = 88%
    expect(endedWords(s)).toBe("Completed");
  });
  it("finished early: part of the session", () => {
    const s = runSummary(run("1", "2026-12-07T10:00:00Z", [ex("shoulder_flexion_right", 6, 6, 95, 100), ex("shoulder_flexion_left", 2, 6, 80, 100)]), 12);
    expect(s.ended).toBe("part");
    expect(endedWords(s)).toBe("1 of 12 exercises done");
  });
  it("no reps: no score", () => {
    const s = runSummary(run("1", "2026-12-07T10:00:00Z", [ex("shoulder_abduction_left", 0, 6, null, 100)], { mobility_score: 0 }), 12);
    expect(s.ended).toBe("none");
    expect(s.score).toBeNull();
    expect(endedWords(s)).toBe("No reps counted");
  });
});

describe("faultsOf", () => {
  it("from the rep timelines, commonest first, in the physio's words", () => {
    const f = faultsOf([ex("a", 3, 6, null, null, { movement_timeline: [
      { outcome: "failed", failureReason: "failed_hold" }, { outcome: "failed", failureReason: "failed_hold" },
      { outcome: "failed", failureReason: "failed_form" }, { outcome: "success", failureReason: null }] })]);
    expect(f).toEqual([{ reason: "failed_hold", words: "hold not kept", n: 2 }, { reason: "failed_form", words: "wrong direction", n: 1 }]);
  });
  it("from the counts when there is no timeline", () => {
    expect(faultsOf([ex("a", 3, 6, null, null, { failed_height_count: 3, failed_balance_count: 1 })]).map((x) => x.words))
      .toEqual(["short of target", "lost balance / leaned"]);
  });
});

describe("toReview", () => {
  it("unreviewed runs with reps, newest first", () => {
    const runs = [
      runSummary(run("old", "2026-12-05T10:00:00Z", [ex("a", 6, 6, null, null)]), 1),
      runSummary(run("new", "2026-12-07T10:00:00Z", [ex("a", 6, 6, null, null)]), 1),
      runSummary(run("done", "2026-12-06T10:00:00Z", [ex("a", 6, 6, null, null)], { physio_reviewed: true }), 1),
      runSummary(run("empty", "2026-12-07T11:00:00Z", [ex("a", 0, 6, null, null)]), 1),
    ];
    expect(toReview(runs).map((r) => r.id)).toEqual(["new", "old"]);
  });
});
