import { describe, expect, it } from "vitest";
import { BETWEEN_REPS_MS, consentOf, filming, moving, therapyVideoPath, videosOfRun } from "@/lib/video/therapyVideo";

const base = { phase: "ready", reach: null, lastMoveAt: null, now: 10_000, present: true, placed: true, stopped: false };

describe("when therapy video films", () => {
  it("not before the first movement", () => {
    expect(filming(base)).toBe(false);
  });
  it("during a rep and the calibration lift", () => {
    expect(filming({ ...base, phase: "holding" })).toBe(true);
    expect(filming({ ...base, reach: "up" })).toBe(true);
    expect(moving("lowering", null)).toBe(true);
    expect(moving("ready", "intro")).toBe(false);
  });
  it("keeps short gaps between reps, then pauses", () => {
    expect(filming({ ...base, lastMoveAt: 10_000 - BETWEEN_REPS_MS + 500 })).toBe(true);
    expect(filming({ ...base, lastMoveAt: 10_000 - BETWEEN_REPS_MS - 1 })).toBe(false);
  });
  it("never while away, not placed or stopped", () => {
    expect(filming({ ...base, phase: "lifting", present: false })).toBe(false);
    expect(filming({ ...base, phase: "lifting", placed: false })).toBe(false);
    expect(filming({ ...base, phase: "lifting", stopped: true })).toBe(false);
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
