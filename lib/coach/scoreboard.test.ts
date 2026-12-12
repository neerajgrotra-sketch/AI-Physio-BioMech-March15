import { describe, it, expect } from "vitest";
import { scoreboard, pct, share, weekOf, feelingWords, type ScoreRun } from "@/lib/coach/scoreboard";
import { readAgreement, withMark } from "@/lib/coach/agreement";
import type { SavedPlan } from "@/lib/coach/exercisePlan";
import type { ExerciseTrack } from "@/lib/coach/planTrack";

const plan = (slug: string, index: number, specVersion = 1): SavedPlan => ({
  slug, name: slug, specVersion, index, aim: "Lift it straight", focus: [{ faultId: "bent_elbow", label: "Bent elbow", cue: "Long arm." }],
  ease: ["demonstrate"], success: "", why: "",
} as unknown as SavedPlan);

const track = (slug: string, index: number, tried: number, fixed2: number): ExerciseTrack => ({
  index, slug, name: slug, startedAt: 0, endedAt: 1, reps: 6, counted: 5, misses: 1,
  focus: [{ faultId: "bent_elbow", label: "Bent elbow", measured: true, seen: 2, cued: tried, planCue: tried, fixed: fixed2, tried, fixed2 }],
  eases: [], verdict: "on_track", why: "", events: [], ended: "done",
});

const NOW = new Date("2026-12-12T12:00:00Z");

function runs(): ScoreRun[] {
  return [
    { id: "a", at: "2026-12-11T10:00:00Z", feedback: "great", plans: [plan("shoulder_flexion_right", 0)], track: [track("shoulder_flexion_right", 0, 4, 3)],
      agreement: readAgreement({ exercises: { "0": { choice: "agree", note: "", by: null, at: "x" } } }),
      exercises: [{ slug: "shoulder_flexion_right", prescribed: 6, attempted: 6, successful: 5 }, { slug: "knee_extension_right", prescribed: 6, attempted: 8, successful: 6 }] },
    { id: "b", at: "2026-12-01T10:00:00Z", feedback: "hard", plans: [plan("shoulder_flexion_left", 1, 2)], track: [track("shoulder_flexion_left", 1, 2, 0)],
      agreement: readAgreement({ exercises: { "1": { choice: "partly", note: "too many cues", by: null, at: "x" } } }),
      exercises: [{ slug: "shoulder_flexion_left", prescribed: 6, attempted: 7, successful: 4 }] },
    { id: "c", at: "2026-11-20T10:00:00Z", feedback: null, plans: [], track: [], agreement: readAgreement(null),
      exercises: [{ slug: "shoulder_flexion_right", prescribed: 6, attempted: 6, successful: 6 }] },
  ];
}

describe("coaching scoreboard (C5)", () => {
  it("scores each exercise, with a plan and without", () => {
    const b = scoreboard(runs(), NOW);
    expect(b.map((x) => x.key)).toEqual(["shoulder_flexion", "knee_extension"]);
    const sf = b[0];
    expect(sf.withPlan.runs).toBe(2);
    expect(sf.withPlan.cueFix).toEqual({ n: 3, of: 6 });
    expect(sf.withPlan.clean).toEqual({ n: 9, of: 13 });
    expect(sf.withPlan.completion).toEqual({ n: 9, of: 12 });
    expect(sf.withPlan.feeling).toEqual({ great: 1, okay: 0, hard: 1 });
    expect(sf.withPlan.physio).toEqual({ n: 1.5, of: 2 });
    expect(sf.noPlan).toMatchObject({ runs: 1, clean: { n: 6, of: 6 }, cueFix: { n: 0, of: 0 } });
    expect(b[1].noPlan.completion).toEqual({ n: 6, of: 6 });
  });

  it("splits by coaching spec version and by week, and per fault", () => {
    const sf = scoreboard(runs(), NOW)[0];
    expect(sf.versions.map((v) => [v.version, v.score.cueFix])).toEqual([[1, { n: 3, of: 4 }], [2, { n: 0, of: 2 }]]);
    expect(sf.weeks).toHaveLength(8);
    expect(sf.weeks[7].week).toBe("2026-12-07");
    expect(sf.weeks[7].withPlan.runs).toBe(1);
    expect(sf.weeks[6].withPlan.runs).toBe(1);
    expect(sf.faults[0]).toMatchObject({ faultId: "bent_elbow", seen: 4, cueFix: { n: 3, of: 6 } });
  });

  it("words and weeks", () => {
    expect(pct({ n: 3, of: 6 })).toBe("50% (3 of 6)");
    expect(pct({ n: 1.5, of: 2 })).toBe("75% (1.5 of 2)");
    expect(pct({ n: 0, of: 0 })).toBe("–");
    expect(share({ n: 0, of: 0 })).toBeNull();
    expect(weekOf("2026-12-13T23:00:00Z")).toBe("2026-12-07");
    expect(weekOf("nope")).toBeNull();
    expect(feelingWords({ great: 2, okay: 0, hard: 1 })).toBe("2 good · 1 hard");
  });
});

describe("physio agreement (C5)", () => {
  it("keeps only clean marks, and sets or clears one", () => {
    const a = readAgreement({ exercises: { "0": { choice: "agree", note: "  fine  ", at: "t" }, "x": { choice: "agree" }, "2": { choice: "maybe" } } });
    expect(Object.keys(a.exercises)).toEqual(["0"]);
    expect(a.exercises["0"].note).toBe("fine");
    const b = withMark(a, 3, { choice: "disagree", note: "eased too soon", by: "u1", at: "t" });
    expect(Object.keys(b.exercises).sort()).toEqual(["0", "3"]);
    expect(withMark(b, 0, null).exercises["0"]).toBeUndefined();
  });
});
