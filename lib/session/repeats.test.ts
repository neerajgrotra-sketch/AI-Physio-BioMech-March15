import { describe, expect, it } from "vitest";
import { cleanRepeat, dayKey, repeatBadge, repeatFact, repeatState, repeatWords, roundsToday } from "@/lib/session/repeats";
import { buildPortal, type ResultRow, type SessionRow } from "@/lib/portal/portal";
import { cleanSession } from "@/lib/session/resultsPayload";

const done = { status: "completed", pause_reason: null, progress: { done: [0, 1], total: 2 } };

describe("the physio's setting", () => {
  it("tidies the limit", () => {
    expect(cleanRepeat(true, null)).toEqual({ allowed: true, limit: null });
    expect(cleanRepeat(true, 3)).toEqual({ allowed: true, limit: 3 });
    expect(cleanRepeat(true, 50)).toEqual({ allowed: true, limit: 10 });
    expect(cleanRepeat(true, 0)).toEqual({ allowed: true, limit: 1 });
    expect(cleanRepeat("yes", 2).allowed).toBe(false);
  });
  it("says it in words", () => {
    expect(repeatWords({ allowed: false, limit: 2 })).toBe("Repeats not allowed");
    expect(repeatWords({ allowed: true, limit: null })).toMatch(/as often/);
    expect(repeatWords({ allowed: true, limit: 1 })).toBe("May repeat up to 1 extra round a day");
  });
});

describe("rounds today, in the clinic's day", () => {
  it("counts only extra rounds on the same day", () => {
    const now = new Date("2026-12-13T20:00:00Z");
    const runs = [
      { started_at: "2026-12-13T15:00:00Z", repeat_round: null },
      { started_at: "2026-12-13T16:00:00Z", repeat_round: 1 },
      { started_at: "2026-12-12T16:00:00Z", repeat_round: 1 },
    ];
    expect(roundsToday(runs, now, "UTC")).toBe(1);
  });
  it("uses the time zone", () => {
    // 03:00 UTC on the 14th is still the 13th in Toronto.
    expect(dayKey("2026-12-14T03:00:00Z", "America/Toronto")).toBe("2026-12-13");
    expect(dayKey("2026-12-14T03:00:00Z", "Not/AZone")).toBe("2026-12-14");
  });
});

describe("repeatState", () => {
  it("an unfinished session is not a repeat", () => {
    const st = repeatState({ status: "paused", progress: { done: [0], total: 2 } }, { allowed: false, limit: null }, 0);
    expect(st).toMatchObject({ finished: false, may: false, why: null });
    // Finished early is still to do, not a repeat.
    expect(repeatState({ status: "completed", pause_reason: "finished_early", progress: { done: [0], total: 2 } }, { allowed: true, limit: 1 }, 0).finished).toBe(false);
  });
  it("not allowed: says why", () => {
    const st = repeatState(done, { allowed: false, limit: null }, 0);
    expect(st.may).toBe(false);
    expect(st.why).toMatch(/hasn't set it up/);
  });
  it("counts the rounds and the ones left", () => {
    expect(repeatState(done, { allowed: true, limit: 2 }, 0)).toMatchObject({ may: true, round: 1, leftAfter: 1 });
    expect(repeatState(done, { allowed: true, limit: 2 }, 1)).toMatchObject({ may: true, round: 2, leftAfter: 0 });
    const over = repeatState(done, { allowed: true, limit: 2 }, 2);
    expect(over.may).toBe(false);
    expect(over.why).toMatch(/tomorrow/);
    expect(repeatState(done, { allowed: true, limit: null }, 7)).toMatchObject({ may: true, round: 8, leftAfter: null });
  });
  it("a session the physio closed counts as finished", () => {
    expect(repeatState({ status: "completed", pause_reason: "closed_by_physio" }, { allowed: true, limit: null }, 0).finished).toBe(true);
  });
});

describe("words for the physio and Leena", () => {
  it("badge and fact only for a round", () => {
    expect(repeatBadge(null)).toBeNull();
    expect(repeatBadge(1)).toMatch(/^🔁 Extra round today/);
    expect(repeatBadge(2)).toMatch(/Extra round 2/);
    expect(repeatFact(0)).toBeNull();
    expect(repeatFact(1)).toMatch(/already finished/);
    expect(repeatFact(1)).not.toMatch(/\d+°/);
  });
});

describe("the saved run keeps its round", () => {
  const base = { started_at: "2026-12-13T10:00:00Z", completed_at: "2026-12-13T10:10:00Z" };
  it("keeps 1-100, drops anything else", () => {
    expect(cleanSession({ ...base, repeat_round: 2 })?.repeat_round).toBe(2);
    expect(cleanSession({ ...base, repeat_round: 0 })?.repeat_round).toBeUndefined();
    expect(cleanSession({ ...base, repeat_round: "2" })?.repeat_round).toBeUndefined();
    expect(cleanSession(base)?.repeat_round).toBeUndefined();
  });
});

describe("the portal offers finished sessions again", () => {
  const s = (id: string, status: string, extra: Partial<SessionRow> = {}): SessionRow => ({
    id, title: `T ${id}`, objective: null, status, created_at: "2026-12-01T10:00:00Z", scheduled_date: null,
    estimated_duration_mins: 10, progress: { done: [0, 1], total: 2 }, pause_reason: null, exercises: ["A", "B"], ...extra,
  });
  const r = (id: string, sid: string, at: string, round: number | null = null): ResultRow => ({
    id, prescription_id: sid, started_at: at, completed_at: at, duration_ms: 60000, mobility_score: 70,
    summary_patient: null, patient_feedback: null, repeat_round: round,
    exercises: [{ slug: "shoulder_flexion_right", name: "A", reps_prescribed: 5, reps_successful: 5, avg_metric_degrees: 90, target_metric_degrees: 90 }],
  });
  const now = new Date("2026-12-13T18:00:00Z");

  it("lists allowed ones with rounds left, newest first", () => {
    const v = buildPortal(
      [s("a", "completed"), s("b", "completed", { repeats_allowed: false }), s("c", "completed", { repeat_limit: 1 }), s("d", "pending", { progress: null }), s("e", "completed", { repeat_limit: 2 })],
      [r("1", "a", "2026-12-10T10:00:00Z"), r("2", "b", "2026-12-12T10:00:00Z"), r("3", "c", "2026-12-13T10:00:00Z"), r("4", "c", "2026-12-13T11:00:00Z", 1), r("5", "e", "2026-12-13T09:00:00Z")],
      now, "UTC",
    );
    expect(v.repeatable.map((x) => x.id)).toEqual(["e", "a"]);
    expect(v.repeatable[0].label).toMatch(/2 more times today/);
    expect(v.repeatable[1].label).not.toMatch(/today/); // no limit
  });
  it("never more than three, and never one never run", () => {
    const sessions = ["a", "b", "c", "d"].map((id) => s(id, "completed"));
    const v = buildPortal([...sessions, s("x", "completed")], ["a", "b", "c", "d"].map((id, i) => r(String(i), id, `2026-12-1${i}T10:00:00Z`)), now, "UTC");
    expect(v.repeatable.map((x) => x.id)).toEqual(["d", "c", "b"]);
  });
});

describe("v0.137.0: a protocol closed for not being finished in time", () => {
  it("counts as closed: a fresh start is a repeat when allowed, else a clear reason", async () => {
    const { repeatState } = await import("@/lib/session/repeats");
    const s = { status: "completed", pause_reason: "closed_unfinished", progress: { done: [0], total: 4 } };
    expect(repeatState(s, { allowed: true, limit: null }, 0)).toMatchObject({ finished: true, may: true });
    expect(repeatState(s, { allowed: false, limit: null }, 0).why).toMatch(/wasn't finished in time/);
  });
});
