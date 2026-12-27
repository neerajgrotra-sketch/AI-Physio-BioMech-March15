import { describe, expect, it } from "vitest";
import { alertsOf, levelOf, priorityOf, type AlertInput } from "@/lib/review/alerts";
import { byPriority, missesOf, runRef, runSummary, type RunRow } from "@/lib/review/runs";

const base: AlertInput = { ended: "complete", exercisesDone: 2, exercisesTotal: 2, reps: 12, misses: 0, reach: 105, score: 100, feeling: "great" };
const ids = (r: AlertInput) => alertsOf(r).map((a) => a.id);

describe("alertsOf", () => {
  it("a clean run has none", () => {
    expect(alertsOf(base)).toEqual([]);
    expect(levelOf([])).toBeNull();
  });

  it("a score of 100 with the plan partly met and many misses still needs a look (run A-25DE63B1)", () => {
    const a = alertsOf({ ...base, reps: 36, misses: 14, planCycle: { review: { outcome: "partly", summary: "Form improved late." } } });
    expect(a.map((x) => x.id)).toEqual(["plan", "misses"]);
    expect(a[1].label).toBe("Missed 14 of 50");
    expect(levelOf(a)).toBe("attention");
  });

  it("a set-up check that carried on with a problem (v0.138.0)", () => {
    const a = alertsOf({ ...base, adaptations: [{ action: "caveat", situations: ["setup_check"], detail: { station: "standing_front", note: "feet not in the picture" } }] })
      .find((x) => x.id === "setup_check")!;
    expect(a.level).toBe("setup");
    expect(a.detail).toContain("feet not in the picture");
    expect(alertsOf({ ...base, adaptations: [{ action: "fixed", situations: ["setup_check"], detail: { note: "fixed: too dark" } }] }).some((x) => x.id === "setup_check")).toBe(false);
  });
  it("v0.136.0: an exercise skipped because Leena couldn't see the patient; tips alone are a set-up note", () => {
    const skip = { action: "skip", exercise: "standing_side_bend_right", situations: ["cant_see"], detail: { name: "Side Bend Right", retry: true, note: "couldn't see them for 45 s" } };
    const a = alertsOf({ ...base, adaptations: [skip] }).find((x) => x.id === "cant_see")!;
    expect(a).toMatchObject({ level: "attention", label: "Skipped: couldn't see" });
    expect(a.detail).toMatch(/count Side Bend Right, so she skipped it \(and tried it once more at the end\)/);
    const tip = alertsOf({ ...base, adaptations: [{ action: "tip", situations: ["cant_see"], detail: { note: "asked them to step away from what's on their right" } }] });
    expect(tip.find((x) => x.id === "cant_see")).toMatchObject({ level: "setup", label: "Hard to see the patient" });
  });

  it("v0.155.0: an exercise Leena moved on from because the tries kept not counting", () => {
    const skip = { action: "skip", exercise: "knee_extension_left", situations: ["no_count"], detail: { name: "Left Leg Straighten", retry: true, note: "11 tries in a row didn't count, the best reading 146° against a target of 150°" } };
    const a = alertsOf({ ...base, adaptations: [skip] }).find((x) => x.id === "no_count")!;
    expect(a).toMatchObject({ level: "attention", label: "Moved on: tries didn't count" });
    expect(a.detail).toMatch(/kept trying Left Leg Straighten/);
    expect(a.more?.[0]).toMatch(/146° against a target of 150°/);
    expect(alertsOf({ ...base, adaptations: [{ action: "tip", situations: ["no_count"], detail: { note: "a tip" } }] }).find((x) => x.id === "no_count")).toBeUndefined();
  });

  it("struggles say what Leena did", () => {
    const adaptations = [
      { action: "ease", situations: ["struggling"], detail: { target: 88, note: "…" } },
      { action: "flag_for_physio", situations: ["struggling"], detail: { note: "a breather" } },
      { action: "move_on", situations: ["struggling"], detail: { note: "moved on" } },
    ];
    const s = alertsOf({ ...base, adaptations }).find((x) => x.id === "struggle")!;
    expect(s.label).toBe("Signs of struggle ×3");
    expect(s.detail).toBe("1 target lowered to count at their limit, 1 breather, moved on early.");
  });

  it("safety comes first and outweighs everything else", () => {
    const a = alertsOf({ ...base, feeling: "hard", adaptations: [{ action: "flag_for_physio", situations: ["possible_fall"], detail: { note: "answered okay" } }] });
    expect(a[0]).toMatchObject({ id: "fall", level: "safety" });
    expect(priorityOf(a)).toBeGreaterThan(priorityOf(alertsOf({ ...base, feeling: "hard", ended: "part", misses: 9 })));
  });

  it("a hazard seen in the room, not a poor view", () => {
    expect(ids({ ...base, looks: [{ space: { seating: "office_chair_wheels", lighting: "dim" } }] })).toEqual(["space"]);
    expect(ids({ ...base, looks: [{ space: { lighting: "dim" } }] })).toEqual([]);
  });

  it("set-up problems: calibration fell back, a poor scan", () => {
    const a = alertsOf({ ...base, calibrationChecks: [{ outcome: "no_lift" }, { outcome: "learned" }], scanQuality: [{ rating: "good" }, { rating: "poor" }] });
    expect(a.map((x) => x.id)).toEqual(["calibration", "camera"]);
    expect(levelOf(a)).toBe("setup");
  });

  it("a few misses, a little short, or bad input aren't alerts", () => {
    expect(ids({ ...base, misses: 2, reps: 4 })).toEqual([]);
    expect(ids({ ...base, reach: 92 })).toEqual([]);
    expect(ids({ ...base, adaptations: "x", looks: [null], planCycle: 5 })).toEqual([]);
  });
});

describe("runs with alerts", () => {
  const ex = (ok: number, failed: number) => ({
    slug: "shoulder_flexion_right", reps_prescribed: 6, reps_successful: ok, avg_metric_degrees: 100, target_metric_degrees: 100,
    movement_timeline: [...Array(ok).fill({ outcome: "success" }), ...Array(failed).fill({ outcome: "failed", failureReason: "failed_form" })],
  });
  const run = (id: string, at: string, extra: Partial<RunRow> = {}, e = ex(6, 0)): RunRow =>
    ({ id, prescription_id: "s", patient_id: "p", started_at: at, duration_ms: 60000, mobility_score: 100, patient_feedback: "great", physio_reviewed: false, exercises: [e], ...extra });

  it("counts misses from the timeline", () => {
    expect(missesOf([ex(6, 4)])).toBe(4);
    expect(missesOf([{ slug: null, reps_prescribed: 6, reps_successful: 6, avg_metric_degrees: null, target_metric_degrees: null, reps_failed: 2 }])).toBe(2);
  });

  it("orders the review list by what needs a look, then newest", () => {
    const fine = runSummary(run("fine", "2026-12-13T10:00:00Z"), 1);
    const misses = runSummary(run("misses", "2026-12-10T10:00:00Z", {}, ex(6, 5)), 1);
    const fall = runSummary(run("fall", "2026-12-01T10:00:00Z", { adaptations: [{ action: "flag_for_physio", situations: ["possible_fall"] }] }), 1);
    expect(byPriority([fine, misses, fall]).map((r) => r.id)).toEqual(["fall", "misses", "fine"]);
    expect(fine.level).toBeNull();
  });

  it("keeps the physio's review text", () => {
    expect(runSummary(run("n", "2026-12-13T10:00:00Z", { physio_notes: "  Good form. " }), 1).note).toBe("Good form.");
  });

  it("names a run by its assignment, numbered when run more than once", () => {
    expect(runRef("A-25DE63B1", 1, 1)).toBe("A-25DE63B1");
    expect(runRef("A-C6F01AAD", 3, 4)).toBe("A-C6F01AAD-3");
    expect(runRef(null, 1, 1)).toBeNull();
  });
});
