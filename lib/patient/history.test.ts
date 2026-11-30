import { describe, it, expect } from "vitest";
import { buildHistory, isPersonalBest, welcomeLine, historyFacts, type PastSession } from "./history";

const now = new Date(2026, 10, 30, 18, 0);
const at = (daysAgo: number, h = 10) => new Date(2026, 10, 30 - daysAgo, h, 0).toISOString();
const ex = (slug: string, avgPeak: number, bestPeak: number) => ({ slug, repsSuccessful: 6, repsPrescribed: 6, avgPeak, bestPeak, range: null });

describe("patient history", () => {
  it("counts a streak of days up to today (or yesterday)", () => {
    const s: PastSession[] = [0, 1, 2, 4].map((d) => ({ at: at(d), score: 90, exercises: [] }));
    expect(buildHistory(s, now).streak).toBe(3);
    const fromYesterday: PastSession[] = [1, 2].map((d) => ({ at: at(d), score: 90, exercises: [] }));
    const h = buildHistory(fromYesterday, now);
    expect(h.streak).toBe(2);
    expect(h.daysSince).toBe(1);
    expect(welcomeLine(h)).toContain("2 days in a row");
  });

  it("per exercise: last average, best ever, trend", () => {
    const s: PastSession[] = [
      { at: at(0), score: 90, exercises: [ex("shoulder_flexion_right", 150, 158)] },
      { at: at(2), score: 90, exercises: [ex("shoulder_flexion_right", 140, 150)] },
      { at: at(4), score: 90, exercises: [ex("shoulder_flexion_right", 142, 160)] },
    ];
    const h = buildHistory(s, now);
    const e = h.exercises.shoulder_flexion_right;
    expect(e.times).toBe(3);
    expect(e.lastAvg).toBe(150);
    expect(e.best).toBe(160);
    expect(e.trend).toBe(9);
    expect(isPersonalBest(h, "shoulder_flexion_right", 161)).toBe(false);
    expect(isPersonalBest(h, "shoulder_flexion_right", 163)).toBe(true);
    expect(isPersonalBest(h, "knee_extension_right", 170)).toBe(false); // no past to beat
    expect(historyFacts(h, ["shoulder_flexion_right"]).join(" ")).toContain("best rep ever 160°");
  });

  it("first session", () => {
    const h = buildHistory([], now);
    expect(welcomeLine(h)).toBeNull();
    expect(historyFacts(h)[0]).toContain("first");
  });
});

describe("v0.24.2: the patient's own answer", () => {
  it("remembers how the last session felt", () => {
    const h = buildHistory([{ at: at(1), score: 90, exercises: [], feedback: "hard" }, { at: at(3), score: 90, exercises: [], feedback: "great" }], now);
    expect(h.lastFeedback).toBe("hard");
    expect(historyFacts(h).join(" ")).toContain("felt hard");
  });
});
