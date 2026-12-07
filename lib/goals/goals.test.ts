import { describe, expect, it } from "vitest";
import {
  baselineAt, checkGoal, goalsForBrief, kneeTargetFromStraight, newlyReached, portalGoals, progressOf, weekOf,
  type GoalRow, type GoalRun,
} from "@/lib/goals/goals";

const run = (at: string, slug: string, avg: number | null, reps = 6): GoalRun => ({ at, exercises: [{ slug, avg, reps }] });
const goal = (g: Partial<GoalRow>): GoalRow => ({ id: "g1", kind: "movement", title: "Reach the top shelf", status: "active", created_at: "2026-12-01T00:00:00Z", ...g });

describe("movement goals", () => {
  const runs = [
    run("2026-11-28T10:00:00Z", "shoulder_flexion_right", 100),
    run("2026-12-02T10:00:00Z", "shoulder_flexion_right", 120),
    run("2026-12-04T10:00:00Z", "shoulder_flexion_right", 130),
  ];
  it("the baseline is the last session before the goal", () => {
    expect(baselineAt(runs, "shoulder_flexion_right", "2026-12-01T00:00:00Z")).toBe(100);
  });
  it("progress from the baseline to the target, best session", () => {
    const p = progressOf(goal({ exercise_slug: "shoulder_flexion_right", target_deg: 150, baseline_deg: 100 }), runs);
    expect(p.pct).toBe(60);
    expect(p.reached).toBe(false);
    expect(p.points.map((x) => x.pct)).toEqual([40, 60]);
    expect(p.words).toBe("60% of the way there");
  });
  it("reached at the target", () => {
    const g = goal({ exercise_slug: "shoulder_flexion_right", target_deg: 130, baseline_deg: 100 });
    expect(progressOf(g, runs)).toMatchObject({ pct: 100, reached: true, words: "Reached!" });
    expect(newlyReached([g], runs).map((x) => x.id)).toEqual(["g1"]);
  });
  it("without a baseline, the first session after counts as the start", () => {
    expect(progressOf(goal({ exercise_slug: "shoulder_flexion_right", target_deg: 140 }), runs).pct).toBe(50);
  });
  it("no session yet", () => {
    expect(progressOf(goal({ exercise_slug: "shoulder_flexion_right", target_deg: 140 }), []).words).toMatch(/next session/);
  });
  it("runs with no reps don't count", () => {
    expect(progressOf(goal({ exercise_slug: "x", target_deg: 140, baseline_deg: 100 }), [run("2026-12-02T10:00:00Z", "x", 150, 0)]).reached).toBe(false);
  });
  it("knees: within N of straight", () => {
    expect(kneeTargetFromStraight(10)).toBe(170);
  });
});

describe("consistency goals", () => {
  const g = goal({ kind: "consistency", days_per_week: 3, weeks: 2, created_at: "2026-11-30T09:00:00Z" }); // a Monday
  const day = (d: string) => run(`${d}T10:00:00Z`, "a", null);
  it("weeks start on Monday", () => {
    expect(weekOf("2026-12-06T23:00:00Z")).toBe("2026-11-30"); // Sunday
    expect(weekOf("2026-12-07T01:00:00Z")).toBe("2026-12-07");
  });
  it("part way through the first week", () => {
    const p = progressOf(g, [day("2026-12-01"), day("2026-12-02")], new Date("2026-12-03T12:00:00Z"));
    expect(p.words).toBe("2 of 3 days this week · 0 of 2 weeks in a row");
    expect(p.pct).toBe(33);
  });
  it("two sessions on one day are one day", () => {
    const p = progressOf(g, [day("2026-12-01"), run("2026-12-01T18:00:00Z", "a", null)], new Date("2026-12-03T12:00:00Z"));
    expect(p.words).toMatch(/^1 of 3/);
  });
  it("reached after two weeks in a row", () => {
    const runs = ["2026-12-01", "2026-12-02", "2026-12-04", "2026-12-07", "2026-12-08", "2026-12-10"].map(day);
    expect(progressOf(g, runs, new Date("2026-12-10T12:00:00Z")).reached).toBe(true);
  });
  it("a missed week starts again", () => {
    const runs = ["2026-12-01", "2026-12-02", "2026-12-04", "2026-12-15"].map(day);
    const p = progressOf(g, runs, new Date("2026-12-16T12:00:00Z"));
    expect(p.reached).toBe(false);
    expect(p.words).toBe("1 of 3 days this week · 0 of 2 weeks in a row");
  });
});

describe("personal goals, the portal and the brief", () => {
  it("stage words", () => {
    expect(progressOf(goal({ kind: "personal", stage: "nearly" }), [])).toMatchObject({ pct: 75, words: "Nearly there" });
    expect(newlyReached([goal({ kind: "personal", stage: "nearly" })], [])).toEqual([]);
  });
  it("active goals and trophies; archived hidden", () => {
    const v = portalGoals([
      goal({ id: "a", kind: "personal" }),
      goal({ id: "t1", status: "achieved", achieved_at: "2026-12-02T00:00:00Z", title: "First" }),
      goal({ id: "t2", status: "achieved", achieved_at: "2026-12-05T00:00:00Z", title: "Second" }),
      goal({ id: "x", status: "archived" }),
    ], []);
    expect(v.active.map((g) => g.id)).toEqual(["a"]);
    expect(v.trophies.map((t) => t.id)).toEqual(["t2", "t1"]);
  });
  it("the brief gets active titles", () => {
    expect(goalsForBrief([goal({ title: "Walk to the shop" }), goal({ title: "Old", status: "achieved" })])).toBe("Walk to the shop");
    expect(goalsForBrief([])).toBeNull();
  });
  it("checks the form", () => {
    expect(checkGoal({ kind: "movement", title: "", exercise_slug: "shoulder_flexion_right", target_deg: 150 })).toHaveProperty("error");
    expect(checkGoal({ kind: "movement", title: "Up high", exercise_slug: "sit_to_stand", target_deg: 150 })).toHaveProperty("error");
    expect(checkGoal({ kind: "movement", title: "Up high", exercise_slug: "shoulder_flexion_right", target_deg: 150.4 })).toEqual({
      row: { kind: "movement", title: "Up high", why: null, due_date: null, exercise_slug: "shoulder_flexion_right", target_deg: 150, days_per_week: null, weeks: null },
    });
    expect(checkGoal({ kind: "consistency", title: "Every other day", days_per_week: 8, weeks: 2 })).toHaveProperty("error");
  });
});
