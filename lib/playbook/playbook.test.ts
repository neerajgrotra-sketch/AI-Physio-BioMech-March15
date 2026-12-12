import { describe, expect, it } from "vitest";
import { eventLine, mayCoach, Playbook, SITUATIONS, summaryLine, type PlaybookSnapshot } from "./playbook";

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
    expect(log).toContain("3000 question now stand_choice (was looking)");
    expect(log).toContain("5000 end question after 5.0 s");
    expect(log).toContain("5000 start not_placed (not placed where the camera can measure)");
    expect(log).toContain("7000 end not_placed after 2.0 s");
  });

  it("the hidden page outranks leaving the picture; the ceiling", () => {
    const { log } = play([[0, { seen: false }], [1000, { hidden: true }], [1500, { hidden: false }]], 2000);
    expect(log).toContain("1000 in charge: tab_hidden (was left_frame)");
    expect(log).toContain("1500 in charge: left_frame (was tab_hidden)");
    const c = play([[0, { overCeiling: true, repPhase: "top" }], [600, { overCeiling: false }]], 1000);
    expect(c.log).toContain("0 start past_ceiling (past the physio's precaution ceiling)");
    expect(c.log).toContain("600 end past_ceiling after 0.6 s");
  });

  describe("the placement ladder (v0.51.0, was the rep loop's gate voice)", () => {
    const steps = (script: [number, Partial<PlaybookSnapshot>][], until: number) =>
      play(script, until).log.filter((l) => / step | now /.test(l));
    const placing = { phase: "placing", stage: "positioning", placed: false, gateHolding: true };
    it("says the problem at once, then the short repeat every 8 s while it lasts", () => {
      expect(steps([[0, { ...placing, issue: "too_far" }], [20000, { placed: true, issue: null }]], 21000)).toEqual([
        "0 step not_placed: say", "8000 step not_placed: retry", "16000 step not_placed: retry",
      ]);
    });
    it("starts again when the problem changes", () => {
      expect(steps([[0, { ...placing, issue: "too_far" }], [5000, { issue: "turn_side" }], [14000, { placed: true, issue: null }]], 15000)).toEqual([
        "0 step not_placed: say", "5000 not_placed now turn_side (was too_far)", "5000 step not_placed: say", "13000 step not_placed: retry",
      ]);
    });
    it("speaks only while the gate holds, and repeats 8 s after the first line, wherever the problem began", () => {
      expect(steps([[0, { ...placing, issue: "too_far", gateHolding: false }], [10000, { gateHolding: true }], [20000, { placed: true, issue: null }]], 21000)).toEqual([
        "10000 step not_placed: say", "18000 step not_placed: retry",
      ]);
      expect(steps([[0, { ...placing, issue: "too_far", gateHolding: false }]], 20000)).toEqual([]);
    });
    it("carries the stand question too (the first look's silent wait first)", () => {
      expect(steps([[0, { ...placing, issue: "looking" }], [3000, { issue: "stand_choice" }], [12000, { issue: null, placed: true }]], 13000)).toEqual([
        "0 step question: say", "3000 question now stand_choice (was looking)", "3000 step question: say", "11000 step question: retry",
      ]);
    });
  });

  describe("the brain only when nothing is in charge (v0.52.0)", () => {
    it("coaching moments are the bottom rung, and only they leave the brain free", async () => {
      const { mayCoach } = await import("./playbook");
      expect(Math.min(...SITUATIONS.map((d) => d.priority))).toBe(SITUATIONS.find((d) => d.id === "coaching")!.priority);
      expect(mayCoach(null)).toBe(true);
      expect(mayCoach("coaching")).toBe(true);
      for (const id of ["not_placed", "wrong_limb", "past_ceiling", "left_frame", "walked_away", "question", "hands_cut"]) expect(mayCoach(id)).toBe(false);
    });
    it("a coaching moment is in charge until something above it starts, then waits", () => {
      const { pb, log } = play([[0, { coaching: ["tiring"] }], [1000, { wrongLimb: true }], [2000, { wrongLimb: false }], [3000, { coaching: ["tiring", "struggling"] }], [4000, { coaching: [] }]], 5000);
      expect(log).toContain("0 in charge: coaching");
      expect(log).toContain("1000 in charge: wrong_limb (was coaching)");
      expect(log).toContain("2300 in charge: coaching (was wrong_limb)");
      expect(log).toContain("3000 coaching now struggling+tiring (was tiring)");
      expect(log).toContain("4000 end coaching after 4.0 s");
      expect(pb.inCharge).toBeNull();
    });
    it("is only read in an exercise", () => {
      expect(play([[0, { coaching: ["hesitating"], stage: "positioning" }]], 1000).log).toEqual([]);
    });
  });

  describe("walking away (the first ladder, v0.50.0)", () => {
    /** Unseen from 1 s (the presence tracker's lastSeen stops), seen again at `back` ms. */
    const walk = (back: number | null, until: number, times?: PlaybookSnapshot["awayTimes"], watch = (t: number) => true) => {
      const pb = new Playbook();
      const log: string[] = [];
      for (let t = 0; t <= until; t += 100) {
        const gone = t >= 1000 && (back === null || t < back);
        const snap = base(t, { seen: !gone, watchAway: watch(t), unseenMs: gone ? t - 1000 : 0, awayTimes: times, stage: gone ? "away" : "exercise" });
        for (const e of pb.update(snap)) if (e.type !== "charge") log.push(`${t} ${eventLine(e)}`);
      }
      return { pb, log };
    };
    it("pauses at 10 s, counts down at 60 s and ends at 90 s, each once", () => {
      const { log } = walk(null, 100000);
      expect(log.filter((l) => l.includes("walked_away"))).toEqual([
        "11000 start walked_away (away long enough to pause the session)",
        "11000 step walked_away: pause",
        "61000 step walked_away: countdown",
        "91000 step walked_away: end",
      ]);
    });
    it("coming back ends it with the welcome back step; a short absence is not walking away", () => {
      const { log } = walk(30000, 40000);
      expect(log).toContain("30000 end walked_away after 19.0 s");
      expect(log).toContain("30000 step walked_away: back");
      expect(log.some((l) => l.includes("countdown"))).toBe(false);
      expect(walk(8000, 20000).log.some((l) => l.includes("walked_away"))).toBe(false);
    });
    it("follows the Coach Lab's times, and only while the watch is on", () => {
      const { log } = walk(null, 40000, { pause: 5, countdown: 20, end: 30 });
      expect(log.filter((l) => l.includes("step"))).toEqual(["6000 step walked_away: pause", "21000 step walked_away: countdown", "31000 step walked_away: end"]);
      expect(walk(null, 20000, undefined, () => false).log.some((l) => l.includes("walked_away"))).toBe(false);
      // A pause (the watch off) ends it, with the end step (the old watcher went back to "present" too).
      const off = walk(null, 20000, undefined, (t) => t < 15000).log;
      expect(off).toContain("15000 step walked_away: back");
    });
    it("is not welcomed back when the session closes while away", () => {
      const { pb } = walk(null, 20000);
      expect(pb.close(20000).map(eventLine)).toEqual(["end walked_away after 9.0 s", "end left_frame after 19.0 s", "in charge: nothing (was walked_away)"]);
    });
  });

  it("closes what is going on at the end", () => {
    const pb = new Playbook();
    pb.update(base(0, { handsCut: true }));
    const ev = pb.close(2500).map(eventLine);
    expect(ev).toEqual(["end hands_cut after 2.5 s", "in charge: nothing (was hands_cut)"]);
    expect(pb.inCharge).toBeNull();
  });
});

describe("the placement ladder's words", () => {
  it("says the message, then the retry or a fallback; nothing for an empty line", async () => {
    const { placementLine } = await import("./placementLines");
    const f = { id: "too_far", patientMessage: "Come a little closer.", retryMessage: "A little closer." };
    expect(placementLine("say", f)).toBe("Come a little closer.");
    expect(placementLine("retry", f)).toBe("A little closer.");
    expect(placementLine("retry", { id: "coverage_full_body", patientMessage: "x" })).toMatch(/feet/);
    expect(placementLine("say", { id: "looking", patientMessage: "", retryMessage: "" })).toBeNull();
    expect(placementLine("say", null)).toBeNull();
  });
});

describe("not_just_you (v0.61.0, the person lock)", () => {
  it("after a second unsure, she says she'll wait, then again every 15 s; ends when sure again", () => {
    const { pb, log } = play([[0, { peopleUnsure: true }], [40000, { peopleUnsure: false }]], 42000);
    const steps = log.filter((l) => l.includes("step not_just_you"));
    expect(steps[0]).toMatch(/^1000 .*say/);
    expect(steps.filter((l) => l.includes("retry")).length).toBe(2); // at 16 s and 31 s
    expect(log.some((l) => /^40500 end not_just_you/.test(l))).toBe(true);
    expect(pb.inCharge).toBeNull();
  });
  it("v0.79.0: asking for a raised hand starts the ladder again with the ask", () => {
    const { log } = play([[0, { peopleUnsure: true }], [10000, { peopleUnsure: true, peopleAsk: "unsure" }]], 12000);
    const steps = log.filter((l) => l.includes("not_just_you"));
    expect(steps.some((l) => /^10000 .*now unsure/.test(l))).toBe(true);
    expect(steps.filter((l) => /step not_just_you say/.test(l) || /say/.test(l) && l.includes("step")).length).toBeGreaterThanOrEqual(2);
  });
  it("a moment's doubt says nothing", () => {
    const { log } = play([[0, { peopleUnsure: true }], [600, { peopleUnsure: false }]], 3000);
    expect(log.filter((l) => l.includes("not_just_you"))).toEqual([]);
  });

  it("a possible fall is in charge over everything, even walking away, and stops the brain", () => {
    const { pb, log } = play([[0, { fall: true, seen: false, watchAway: true, unseenMs: 60000, issue: "too_far" }]], 500);
    expect(pb.inCharge).toBe("possible_fall");
    expect(log.some((l) => l.includes("start possible_fall"))).toBe(true);
    expect(mayCoach(pb.inCharge)).toBe(false);
  });

  it("the stop signal is in charge under a possible fall, and stops the brain", () => {
    const a = play([[0, { stop: true, issue: "too_far" }]], 500);
    expect(a.pb.inCharge).toBe("stop_signal");
    expect(mayCoach(a.pb.inCharge)).toBe(false);
    const b = play([[0, { stop: true, fall: true }]], 500);
    expect(b.pb.inCharge).toBe("possible_fall");
  });
});
