import { describe, expect, it } from "vitest";
import { activationUrl, buildPortal, greetingLine, isPortalToken, joinUrl, linkState, looksLikeEmail, newPortalToken, reachPct, waitingLabel, type ResultRow, type SessionRow } from "@/lib/portal/portal";

const s = (id: string, status: string, extra: Partial<SessionRow> = {}): SessionRow => ({
  id, title: `T ${id}`, objective: null, status, created_at: "2026-12-01T10:00:00Z", scheduled_date: null,
  estimated_duration_mins: 10, progress: null, pause_reason: null, exercises: ["Right Arm Raise", "Left Arm Raise"], ...extra,
});
const r = (id: string, sid: string, at: string, avg: number | null, extra: Partial<ResultRow> = {}): ResultRow => ({
  id, prescription_id: sid, started_at: at, completed_at: at, duration_ms: 6 * 60000, mobility_score: 70,
  summary_patient: "Well done", patient_feedback: "great",
  exercises: [{ slug: "shoulder_flexion_right", name: "Right Arm Raise", reps_prescribed: 5, reps_successful: 4, avg_metric_degrees: avg, target_metric_degrees: 90 }],
  ...extra,
});

describe("reachPct", () => {
  it("arms: a share of the target, capped", () => {
    expect(reachPct("shoulder_flexion_right", 45, 90)).toBe(50);
    expect(reachPct("shoulder_flexion_right", 200, 90)).toBe(120);
    expect(reachPct("shoulder_flexion_right", null, 90)).toBeNull();
  });
  it("knees count from a bent knee, sit to stand has none", () => {
    expect(reachPct("knee_extension_left", 135, 180)).toBe(50);
    expect(reachPct("sit_to_stand", 170, 160)).toBeNull();
  });
});

describe("buildPortal", () => {
  const now = new Date("2026-12-06T12:00:00");
  const v = buildPortal(
    [s("a", "pending"), s("b", "paused", { progress: { done: 1, total: 2 } }), s("c", "completed")],
    [r("1", "c", "2026-12-05T10:00:00", 60), r("2", "c", "2026-12-06T09:00:00", 81)],
    now,
  );
  it("waiting and done", () => {
    expect(v.waiting.map((w) => w.id)).toEqual(["a", "b"]);
    expect(v.waiting[1].label).toMatch(/1 of 2 done/);
    expect(v.done.map((d) => d.id)).toEqual(["2", "1"]);
    expect(v.done[0].title).toBe("T c");
    expect(v.done[0].reps).toBe(4);
  });
  it("check-ins, streak and totals", () => {
    expect(v.checkIns).toBe(2);
    expect(v.streak).toBe(2);
    expect(v.repsTotal).toBe(8);
    expect(v.minutesTotal).toBe(12);
  });
  it("progress per exercise, oldest first, no degrees", () => {
    const p = v.progress[0];
    expect(p.points.map((x) => x.reach)).toEqual([67, 90]);
    expect(p.change).toBe(23);
    expect(p.bestReach).toBe(90);
  });
  it("greeting", () => {
    expect(greetingLine(v, "Sam")).toMatch(/2 days in a row/);
    expect(greetingLine(buildPortal([], [], now), "Sam")).toMatch(/first session/);
  });
});

describe("helpers", () => {
  it("labels", () => {
    expect(waitingLabel(s("x", "pending"))).toBe("Ready when you are");
  });
  it("activation link", () => {
    const u = new URL(activationUrl("https://x.app", "abc", "invite"));
    expect(u.pathname).toBe("/portal/activate");
    expect(u.searchParams.get("token_hash")).toBe("abc");
  });
  it("email check", () => {
    expect(looksLikeEmail("a@b.co")).toBe(true);
    expect(looksLikeEmail("nope")).toBe(false);
  });
});

describe("the patient's own link (v0.62.0)", () => {
  const now = new Date("2026-12-06T12:00:00Z");
  const base = { email: "leena@example.com", portal_token: "a".repeat(64), portal_token_expires_at: "2027-01-05T12:00:00Z", portal_activated_at: null as string | null };
  it("states", () => {
    expect(linkState(base, now)).toBe("ready");
    expect(linkState({ ...base, portal_token_expires_at: "2026-12-01T00:00:00Z" }, now)).toBe("expired");
    expect(linkState({ ...base, email: null, portal_token: null }, now)).toBe("no_email");
    expect(linkState({ ...base, portal_token: null, portal_activated_at: "2026-12-05T00:00:00Z" }, now)).toBe("active");
    expect(linkState({ ...base, portal_activated_at: "2026-12-05T00:00:00Z" }, now)).toBe("reset");
  });
  it("tokens and links", () => {
    const t = newPortalToken();
    expect(isPortalToken(t)).toBe(true);
    expect(isPortalToken("abc")).toBe(false);
    expect(isPortalToken("../x")).toBe(false);
    expect(new URL(joinUrl("https://x.app", t)).pathname).toBe(`/portal/join/${t}`);
  });
});

describe("finished early (v0.62.2, run A-C6F01AAD)", () => {
  const now = new Date("2026-12-07T12:00:00");
  const twelve = Array.from({ length: 12 }, (_, i) => `Exercise ${i + 1}`);
  const early = s("e", "completed", { progress: { done: [], total: 12 }, exercises: twelve });
  const run = r("9", "e", "2026-12-06T19:13:00", null, {
    mobility_score: 0, summary_patient: "Session terminated early",
    exercises: [{ slug: "shoulder_abduction_left", name: "Exercise 1", reps_prescribed: 6, reps_successful: 0, avg_metric_degrees: null, target_metric_degrees: 100 }],
  });
  const v = buildPortal([early], [run], now);

  it("is not a tick: it says it finished early, with no score, and lists what wasn't done", () => {
    const d = v.done[0];
    expect(d.ended).toBe("early");
    expect(d.status).toBe("Finished early · 0 of 12 exercises done · no reps counted");
    expect(d.score).toBeNull();
    expect(d.summary).toBeNull();
    expect(d.notDone).toHaveLength(11);
  });
  it("can be started again, and isn't a check-in", () => {
    expect(v.waiting.map((w) => w.id)).toEqual(["e"]);
    expect(v.waiting[0]).toMatchObject({ again: true, started: false });
    expect(v.waiting[0].label).toBe("Finished early · 0 of 12 done · start again");
    expect(v.checkIns).toBe(0);
    expect(v.scores).toEqual([]);
  });
  it("closed by the physio: not offered again", () => {
    const c = buildPortal([{ ...early, pause_reason: "closed_by_physio" }], [run], now);
    expect(c.waiting).toEqual([]);
    expect(c.done[0].ended).toBe("closed");
  });
  it("a full run is completed, missed reps and all", () => {
    const full = s("f", "completed", { progress: { done: [0], total: 1 }, exercises: ["Right Arm Raise"] });
    const d = buildPortal([full], [r("8", "f", "2026-12-06T10:00:00", 80)], now).done[0];
    expect(d).toMatchObject({ ended: "complete", status: "Completed", score: 70 });
  });
  it("progress counts a list of done exercises", () => {
    expect(waitingLabel(s("p", "paused", { progress: { done: [0, 3], total: 12 } }))).toMatch(/^2 of 12 done/);
  });
});

describe("continue or start again (v0.63.0, within 7 days)", () => {
  const now = new Date("2026-12-07T12:00:00");
  const four = ["A", "B", "C", "D"];
  it("finished early with 2 of 4 done yesterday: Continue", () => {
    const e = s("e", "completed", { pause_reason: "finished_early", progress: { done: [0, 1], total: 4, updated_at: "2026-12-06T18:00:00" }, exercises: four });
    const w = buildPortal([e], [], now).waiting[0];
    expect(w).toMatchObject({ started: true, again: false });
    expect(w.label).toBe("Finished early yesterday · 2 of 4 done · continue where you left off");
  });
  it("paused earlier today: Continue", () => {
    const p = s("p", "paused", { progress: { done: [0], total: 4, updated_at: "2026-12-07T09:00:00" }, exercises: four });
    expect(buildPortal([p], [], now).waiting[0].label).toBe("Stopped earlier today · 1 of 4 done · continue where you left off");
  });
  it("paused over a week ago: start again", () => {
    const p = s("p", "paused", { progress: { done: [0], total: 4, updated_at: "2026-11-29T09:00:00" }, exercises: four });
    const w = buildPortal([p], [], now).waiting[0];
    expect(w).toMatchObject({ started: false, again: true });
    expect(w.label).toBe("1 of 4 done earlier · start again");
  });
});

describe("Leena's summary for the patient (v0.64.0)", () => {
  it("reads the two lines; old or clinical text is never shown", () => {
    const sp = JSON.stringify({ v: 1, well: "Your right arm went up well.", next: "Hold each one for the full count.", ai: true });
    const v = buildPortal([s("a", "completed")], [r("1", "a", "2026-12-07T10:00:00", null, { summary_patient: sp }), r("2", "a", "2026-12-06T10:00:00", null, { summary_patient: "Clinical: abduction 95°" })], new Date("2026-12-07T12:00:00"));
    expect(v.done[0].summary).toEqual({ well: "Your right arm went up well.", next: "Hold each one for the full count." });
    expect(v.done[0].sessionId).toBe("a");
    expect(v.done[1].summary).toBeNull();
  });
});

describe("v0.137.0: a protocol closed for not being finished in time", () => {
  it("leaves the to-do list and shows as not finished in time in the history", () => {
    const closed = s("x", "completed", { pause_reason: "closed_unfinished", progress: { done: [0], total: 2, updated_at: "2026-12-02T10:00:00Z" }, repeats_allowed: false });
    const v = buildPortal([closed], [r("r1", "x", "2026-12-02T10:00:00Z", 80)], new Date("2026-12-10T10:00:00Z"));
    expect(v.waiting).toEqual([]);
    expect(v.done[0]).toMatchObject({ ended: "closed" });
    expect(v.done[0].status).toMatch(/^Not finished in time · 0 of 2 exercises done/);
  });
});
