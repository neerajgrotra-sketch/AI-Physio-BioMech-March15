import { describe, expect, it } from "vitest";
import { needsReview, patientOverview, sinceWords, upNext, type OverviewSession } from "./overview";

const s = (id: string, status: string, created_at: string, extra: Partial<OverviewSession> = {}): OverviewSession =>
  ({ id, status, created_at, ...extra });

describe("patientOverview", () => {
  it("counts to do (finished early included), completed, rate and runs to review", () => {
    const sessions = [
      s("a", "pending", "2026-12-01"),
      s("b", "completed", "2026-11-20", { progress: { done: [0, 1], total: 2 } }),
      s("c", "completed", "2026-11-21", { pause_reason: "finished_early", progress: { done: [0], total: 3 } }),
      s("d", "paused", "2026-11-22"),
    ];
    const runs = [
      { at: "2026-12-05T10:00:00Z", reviewed: false, ended: "part" as const, score: 70 },
      { at: "2026-12-06T10:00:00Z", reviewed: true, ended: "complete" as const, score: 90 },
      { at: "2026-12-04T10:00:00Z", reviewed: false, ended: "none" as const, score: null },
    ];
    const o = patientOverview(sessions, runs);
    expect(o).toMatchObject({ total: 4, toDo: 3, completed: 1, rate: 25, toReview: 1, lastRunAt: "2026-12-06T10:00:00Z", recentScore: 80 });
  });

  it("has no rate or score with nothing assigned or done", () => {
    expect(patientOverview([], [])).toMatchObject({ rate: null, recentScore: null, lastRunAt: null, toReview: 0 });
  });

  it("doesn't ask to review a run with nothing done", () => {
    expect(needsReview({ at: "x", reviewed: false, ended: "none", score: null })).toBe(false);
    expect(needsReview({ at: "x", reviewed: false, ended: "part", score: 40 })).toBe(true);
  });
});

describe("upNext", () => {
  it("puts sessions under way first (latest activity first), then the oldest assigned", () => {
    const list = [
      s("new", "pending", "2026-12-05"),
      s("old", "pending", "2026-12-01"),
      s("paused1", "paused", "2026-11-01", { paused_at: "2026-12-02" }),
      s("paused2", "paused", "2026-11-01", { paused_at: "2026-12-04" }),
      s("done", "completed", "2026-11-01"),
    ];
    expect(upNext(list).map((x) => x.id)).toEqual(["paused2", "paused1", "old", "new"]);
  });
});

describe("sinceWords", () => {
  const now = new Date(2026, 11, 7, 15);
  it("says how long ago", () => {
    expect(sinceWords(null, now)).toBe("never");
    expect(sinceWords(new Date(2026, 11, 7, 8).toISOString(), now)).toBe("today");
    expect(sinceWords(new Date(2026, 11, 6, 8).toISOString(), now)).toBe("yesterday");
    expect(sinceWords(new Date(2026, 11, 2).toISOString(), now)).toBe("5 days ago");
    expect(sinceWords(new Date(2026, 10, 9).toISOString(), now)).toBe("4 weeks ago");
    expect(sinceWords(new Date(2026, 7, 1).toISOString(), now)).toBe("4 months ago");
  });
});
