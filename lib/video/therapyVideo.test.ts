import { describe, expect, it } from "vitest";
import { AWAY_GRACE_MS, consentOf, filming, therapyVideoPath, videosOfRun } from "@/lib/video/therapyVideo";

const base = { now: 10_000, present: true, lastSeenAt: 10_000, stopped: false };

describe("when therapy video films (v0.72.0: the whole exercise)", () => {
  it("from the exercise's start while someone is in view, before any movement", () => {
    expect(filming(base)).toBe(true);
  });
  it("a short time out of view is kept, then it pauses", () => {
    expect(filming({ ...base, present: false, lastSeenAt: 10_000 - AWAY_GRACE_MS + 500 })).toBe(true);
    expect(filming({ ...base, present: false, lastSeenAt: 10_000 - AWAY_GRACE_MS - 1 })).toBe(false);
    expect(filming({ ...base, present: false, lastSeenAt: null })).toBe(false);
  });
  it("never once stopped (complete, resting, paused, ending)", () => {
    expect(filming({ ...base, stopped: true })).toBe(false);
  });
});

describe("files and runs", () => {
  it("paths", () => {
    expect(therapyVideoPath("c", "s", 2.7, 1700000000000.4, "webm")).toBe("c/s/2-1700000000000.webm");
  });
  it("a run's videos, in order", () => {
    const v = (i: number, at: string, session_id = "s") => ({ exercise_index: i, started_at: at, session_id });
    const vids = [v(1, "2026-12-07T10:10:00Z"), v(0, "2026-12-07T10:02:00Z"), v(0, "2026-12-08T09:00:00Z"), v(0, "2026-12-07T10:05:00Z", "other")];
    const run = { session_id: "s", started_at: "2026-12-07T10:00:00Z", completed_at: "2026-12-07T10:20:00Z", created_at: "2026-12-07T10:20:05Z" };
    expect(videosOfRun(vids, run).map((x) => x.exercise_index)).toEqual([0, 1]);
  });
});

describe("consent", () => {
  it("the newest counts", () => {
    expect(consentOf([])).toEqual({ state: "none", since: null, via: null });
    expect(consentOf([
      { kind: "session_video", given_at: "2026-12-01T00:00:00Z", given_via: "paper", withdrawn_at: "2026-12-02T00:00:00Z" },
      { kind: "session_video", given_at: "2026-12-03T00:00:00Z", given_via: "in_app", withdrawn_at: null },
      { kind: "video", given_at: "2026-12-04T00:00:00Z", withdrawn_at: null },
    ])).toEqual({ state: "active", since: "2026-12-03T00:00:00Z", via: "in_app" });
  });
});
