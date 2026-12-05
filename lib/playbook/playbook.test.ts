import { describe, expect, it } from "vitest";
import { eventLine, Playbook, SITUATIONS, summaryLine, type PlaybookSnapshot } from "./playbook";

const base = (now: number, o: Partial<PlaybookSnapshot> = {}): PlaybookSnapshot => ({
  now, stage: "exercise", phase: "running", hidden: false, seen: true, away: "present", placed: true, issue: null,
  handsCut: false, repPhase: "ready", wrongLimb: false, wrongMove: false, overCeiling: false, ...o,
});

/** Runs a script of [from ms, snapshot changes] at 50 ms frames; returns the log and who was in charge each 100 ms. */
function play(script: [number, Partial<PlaybookSnapshot>][], until: number) {
  const pb = new Playbook();
  const log: string[] = [];
  let cur: Partial<PlaybookSnapshot> = {};
  for (let t = 0; t <= until; t += 50) {
    for (const [at, ch] of script) if (at === t) cur = { ...cur, ...ch };
    for (const e of pb.update(base(t, cur))) log.push(`${t} ${eventLine(e)}`);
  }
  return { pb, log };
}

describe("the Situation Playbook", () => {
  it("has unique ids and priorities, safety and system above presence above movement", () => {
    expect(new Set(SITUATIONS.map((d) => d.id)).size).toBe(SITUATIONS.length);
    const p = (id: string) => SITUATIONS.find((d) => d.id === id)!.priority;
    expect(p("tab_hidden")).toBeGreaterThan(p("left_frame"));
    expect(p("left_frame")).toBeGreaterThan(p("not_placed"));
    expect(p("not_placed")).toBeGreaterThan(p("wrong_limb"));
  });

  it("a calm session has no situation", () => {
    const { pb, log } = play([], 3000);
    expect(log).toEqual([]);
    expect(pb.inCharge).toBeNull();
  });

  it("leaving the picture takes charge over a wrong arm, and the arm comes back in charge after", () => {
    const { pb, log } = play([[0, { wrongLimb: true }], [1000, { seen: false }], [3000, { seen: true }], [4000, { wrongLimb: false }]], 5000);
    expect(log).toContain("0 start wrong_limb (moving the wrong arm or leg)");
    expect(log).toContain("0 in charge: wrong_limb");
    expect(log).toContain("1000 in charge: left_frame (was wrong_limb)");
    expect(log).toContain("3000 end left_frame after 2.0 s");
    expect(log).toContain("3000 in charge: wrong_limb (was left_frame)");
    expect(log).toContain("4300 end wrong_limb after 4.0 s"); // ends after its 300 ms steadiness
    expect(pb.inCharge).toBeNull();
    expect(summaryLine(pb.summary())).toBe("left_frame ×1 (2 s), wrong_limb ×1 (4 s)");
  });

  it("a flicker shorter than the start time doesn't start a situation", () => {
    const { log } = play([[0, { wrongMove: true, repPhase: "lifting" }], [200, { wrongMove: false }]], 1000);
    expect(log).toEqual([]);
    const held = play([[0, { wrongMove: true, repPhase: "lifting" }]], 1000);
    expect(held.log[0]).toBe("300 start wrong_move (the wrong movement (forward instead of out to the side, or the reverse))");
  });

  it("starts only in its stages: a wrong lift path at rest or out of an exercise is not a situation", () => {
    expect(play([[0, { wrongMove: true, repPhase: "ready" }]], 1000).log).toEqual([]);
    expect(play([[0, { wrongMove: true, repPhase: "lifting", stage: "rest" }]], 1000).log).toEqual([]);
  });

  it("placing: nobody yet, then the stand question, then not placed, then placed", () => {
    const { log } = play([
      [0, { phase: "placing", stage: "positioning", seen: false, placed: false, issue: "looking" }],
      [2000, { seen: true }],
      [3000, { issue: "stand_choice" }],
      [5000, { issue: "too_far" }],
      [7000, { placed: true, issue: null }],
    ], 8000);
    expect(log).toContain("1000 start not_seen_yet (not in view yet)");
    expect(log).toContain("0 start question (looking at them, or asking to sit or stand)");
    expect(log).toContain("1000 in charge: not_seen_yet (was question)");
    expect(log).toContain("2000 end not_seen_yet after 2.0 s");
    expect(log).toContain("5300 end question after 5.0 s");
    expect(log).toContain("5500 start not_placed (not placed where the camera can measure)");
    expect(log).toContain("7300 end not_placed after 2.0 s");
  });

  it("away long, the hidden page and the ceiling", () => {
    const { log } = play([[0, { seen: false }], [500, { away: "paused", stage: "away" }], [1000, { hidden: true }], [1500, { hidden: false }]], 2000);
    expect(log).toContain("500 in charge: away_long (was left_frame)");
    expect(log).toContain("1000 in charge: tab_hidden (was away_long)");
    expect(log).toContain("1500 in charge: away_long (was tab_hidden)");
    const c = play([[0, { overCeiling: true, repPhase: "top" }], [600, { overCeiling: false }]], 1000);
    expect(c.log).toContain("0 start past_ceiling (past the physio's precaution ceiling)");
    expect(c.log).toContain("600 end past_ceiling after 0.6 s");
  });

  it("closes what is going on at the end", () => {
    const pb = new Playbook();
    pb.update(base(0, { handsCut: true }));
    const ev = pb.close(2500).map(eventLine);
    expect(ev).toEqual(["end hands_cut after 2.5 s", "in charge: nothing (was hands_cut)"]);
    expect(pb.inCharge).toBeNull();
  });
});
