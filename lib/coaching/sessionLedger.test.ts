import { describe, expect, it } from "vitest";
import { SessionLedger, explainFailure } from "./sessionLedger";

const start = (l: SessionLedger, at = 0) =>
  l.startExercise({ index: 0, total: 2, name: "Right Arm Raise", slug: "shoulder_flexion_right", side: "right",
    target: 110, holdMs: 2000, repTarget: 6, at });

describe("SessionLedger", () => {
  it("says why a rep failed in plain words (a side raise is not 'arm straight')", () => {
    expect(explainFailure("failed_form", "shoulder_flexion_right")).toContain("out to the side");
    expect(explainFailure("failed_straight_arm", "shoulder_flexion_right")).toContain("elbow");
  });

  it("summarises the exercise: reps, misses with reasons, range, pace, what was said", () => {
    const l = new SessionLedger();
    l.setRange("right", 121);
    start(l);
    l.addRep({ ok: true, reason: null, peak: 118, heldMs: 2000, at: 5000 });
    l.addRep({ ok: false, reason: "failed_form", peak: 112, heldMs: null, at: 10000 });
    l.noteSaid("Hold it there.", "hold", 9000);
    const s = l.summary(12000);
    expect(s).toContain("Exercise 1 of 2: Right Arm Raise (right)");
    expect(s).toContain('Say the target height as "just above your shoulder"');
    expect(s).toContain("1 of 6 counted, 1 missed");
    expect(s).toContain("Comfortable range today (range check): 121°");
    expect(s).toContain("missed: lifted the arm out to the side");
    expect(s).toContain("Pace: about 5.0s a repetition");
    expect(s).toContain('"Hold it there."');
  });

  it("asks for a remark only when there is something to say, at most every two reps", () => {
    const l = new SessionLedger();
    start(l);
    l.addRep({ ok: true, reason: null, peak: 140, heldMs: 2000, at: 1 });
    expect(l.noteDue()).toBeNull();                 // one rep: too early
    l.addRep({ ok: true, reason: null, peak: 132, heldMs: 2000, at: 2 });
    l.addRep({ ok: true, reason: null, peak: 124, heldMs: 2000, at: 3 });
    expect(l.noteDue()).toBe("tiring");             // 140 -> 132 -> 124
    l.addRep({ ok: false, reason: "failed_height", peak: 100, heldMs: null, at: 4 });
    expect(l.noteDue()).toBeNull();                 // a remark was just made
    l.addRep({ ok: false, reason: "failed_height", peak: 98, heldMs: null, at: 5 });
    expect(l.noteDue()).toBe("repeat_misses");
  });

  it("never asks on the last rep, and sums up the whole session", () => {
    const l = new SessionLedger();
    start(l);
    for (let i = 0; i < 6; i++) l.addRep({ ok: true, reason: null, peak: 112, heldMs: 2000, at: i });
    expect(l.noteDue()).toBeNull();
    l.finishExercise(10);
    expect(l.sessionSummary()).toContain("Right Arm Raise: 6 of 6 counted, highest 112° against a target of 110°; none missed");
  });
});

describe("v0.23.0: earlier sessions in the record", () => {
  it("the summary and the finale compare with earlier sessions", async () => {
    const { buildHistory } = await import("@/lib/patient/history");
    const h = buildHistory([{ at: new Date(Date.now() - 86400000).toISOString(), score: 90,
      exercises: [{ slug: "shoulder_flexion_right", repsSuccessful: 6, repsPrescribed: 6, avgPeak: 120, bestPeak: 125, range: null }] }]);
    const l = new SessionLedger();
    l.setHistory(h);
    l.startExercise({ index: 0, total: 1, name: "Right Arm Raise", slug: "shoulder_flexion_right", side: "right", target: 110, holdMs: 2000, repTarget: 6, at: 0 });
    expect(l.summary(1000)).toContain("best repetition ever 125°");
    l.addRep({ ok: true, reason: null, peak: 131, heldMs: 2000, at: 5000 });
    expect(l.sessionSummary()).toContain("NEW PERSONAL BEST");
  });
});
