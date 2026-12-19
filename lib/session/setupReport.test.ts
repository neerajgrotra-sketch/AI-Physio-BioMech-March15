import { describe, expect, it } from "vitest";
import { existsSync, readFileSync, readdirSync } from "fs";
import { join } from "path";
import { buildSetupReport, entriesFromLog, gaveUpWhy, issueWords, type ReportEntry } from "./setupReport";
import { healthLine } from "./stallWatch";
import { stuckRecord, HOLD_LINES } from "@/lib/session/stuckExplain";

/** A session's log, as SessionRunner writes it: [seconds, category, message, detail?]. */
const log = (rows: Array<[number, string, string, string?]>): ReportEntry[] =>
  rows.map(([s, category, message, detail]) => ({ t: s * 1000, category, message, detail }));
const stuckTooClose = (from: number, to: number) => {
  const rows: Array<[number, string, string, string?]> = [];
  for (let s = from; s <= to; s += 2) rows.push([s, "PREREQ", "PREREQ FAIL: setup_finding", "set-up: finding (setup_close)"]);
  return rows;
};

describe("v0.116.0: the coach's set-up report (the owner's request)", () => {
  it("placing: how long, what was in the way, what she said and saw, and that she was stuck", () => {
    const r = buildSetupReport(log([
      [0, "SESSION", "Beginning — 6 exercise(s), patient: general_fitness"],
      [65, "SESSION", "Framing phase started — camera on"],
      [66, "VOICE", 'Said [position]: "You\'re a little close to the camera. Step back slowly."'],
      ...stuckTooClose(66, 118),
      [86, "STUCK", "Noticed: placing stuck on the same problem (setup_finding) for 20 s: Leena looks"],
      [95, "LEARNED", "Look (the set-up is stuck): Seated in a grey armchair at the right edge."],
      [95, "STUCK", "The look gave no cause or move: carrying on as before"],
      [120, "FRAMING", "SETUP", "placed: the exercise can be measured from here (seated) after 54.6 s"],
    ]));
    const p = r.sections[0];
    expect(p.kind).toBe("placing");
    expect(p.verdict).toBe("struggled");
    expect(p.blockers[0]).toEqual({ what: "too close to the camera", seconds: 52 });
    expect(p.summary).toMatch(/^Placed after 55 s; the main problem: too close to the camera/);
    expect(p.items.map((i) => i.tone)).toEqual(["said", "problem", "saw", "problem"]);
    expect(r.headline).toBe("Placing took 55 s (mostly too close to the camera).");
    expect(r.struggles.join("\n")).toMatch(/found nothing to act on once/);
  });

  it("a calibration that gave up: its lifts, the look held back, and why", () => {
    const r = buildSetupReport(log([
      [0, "SESSION", "Beginning"],
      [1, "SESSION", "Framing phase started — camera on"],
      [3, "FRAMING", "SETUP", "placed: the exercise can be measured from here (seated) after 2 s"],
      [5, "REACH", "Range check 1 of 2: left arm, forward"],
      [20, "CALIBRATION", "Lift 1 refused (wrong_arm): \"That's your right arm.\""],
      [30, "OPENING", 'not said (calibrate): look (stuck) "Could you turn to face the camera?"'],
      [40, "CALIBRATION", "Waiting: out of place (face_front)"],
      [45, "CALIBRATION", "Back in place after 5.0 s: the check carries on"],
      [60, "CALIBRATION", "Left arm forward: not learned (lifted the wrong arm twice), the usual settings are used"],
      [61, "REACH", "Range check 2 of 2: right arm, forward"],
      [80, "CALIBRATION", "Right arm forward: learned, comfortable range 150° (target 110°)"],
    ]));
    // A quick, quiet placing (under 3 s, nothing said) is left out.
    expect(r.sections.map((x) => x.kind)).toEqual(["calibration", "calibration"]);
    const [left, right] = r.sections;
    expect(left.title).toBe("Calibration: left arm, forward");
    expect(left.verdict).toBe("gave_up");
    expect(left.items.map((i) => i.text)).toEqual([
      "Lift 1 refused: wrong arm",
      "Held back: “Could you turn to face the camera?” (calibrate running)",
      "Waited: the patient was out of place (not facing the camera)",
      "Back in place after 5.0 s, carried on",
    ]);
    expect(right.verdict).toBe("smooth");
    expect(r.headline).toBe("1 of 2 calibrations gave up.");
    expect(r.struggles).toEqual([
      "Calibration: left arm, forward: gave up (lifted the wrong arm twice); she used the standard settings.",
      "Calibration: left arm, forward: she held back what her look suggested: “Could you turn to face the camera?” (calibrate running).",
    ]);
  });

  it("an exercise: set-up changes noticed, placing again, and the reps", () => {
    const r = buildSetupReport(log([
      [0, "SESSION", "Beginning"],
      [10, "COACHING", "Exercise started: Left Arm Raise"],
      [12, "COACHING", "Rep failed: failed_isolation"],
      [14, "COACHING", "Rep completed event fired"],
      [20, "SETUP", "recheck: changed while in view: turned"],
      [30, "REENTRY", "placement lost (lost): reps held, one instruction at a time"],
      [31, "VOICE", 'Said [position]: "Please move back a little."'],
      [33, "REENTRY", "placed again: saying so, then the reps open"],
      [40, "SESSION", "Exercise complete: Left Arm Raise"],
    ]));
    const ex = r.sections.find((s) => s.kind === "exercise")!;
    expect(ex.summary).toBe("1 rep counted, 1 missed (other arm moved).");
    expect(ex.items[0].text).toBe("Noticed the set-up change: changed while in view: turned (checked the arm again)");
    const again = r.sections.find((s) => s.title === "Placing again (placement lost)")!;
    expect(again.items[0].text).toBe("Said: “Please move back a little.”");
    expect(again.summary).toBe("Placed after 3 s.");
  });

  it("Shawn: his and he, but never in what was said aloud", () => {
    const r = buildSetupReport(log([
      [0, "SESSION", "Framing phase started — camera on"],
      [1, "VOICE", 'Said [position]: "Show me her hands."'],
      [2, "STUCK", "The look gave no cause or move: carrying on as before"],
      [3, "FRAMING", "SETUP", "placed: after 3 s"],
    ]), "Shawn", true);
    expect(r.sections[0].items.map((i) => i.text)).toEqual(["Said: “Show me her hands.”", "His look found nothing he could act on: carried on as before."]);
  });

  it("entriesFromLog: newest-first entries, times from the page's latest session start", () => {
    const e = entriesFromLog([
      { id: "5000-b", category: "SESSION", message: "Framing phase started — camera on" },
      { id: "3000-a", category: "SESSION", message: "Beginning" },
      { id: "1000-z", category: "SESSION", message: "Beginning" },
    ]);
    expect(e.map((x) => [x.t, x.message])).toEqual([[0, "Beginning"], [2000, "Framing phase started — camera on"]]);
  });

  it("words", () => {
    expect(issueWords("tilt_down")).toBe("hips or legs out of the bottom of the picture");
    expect(issueWords("new_thing")).toBe("new thing");
    expect(gaveUpWhy("Right arm forward: took longer than the start allows; the usual settings are used")).toBe("it ran out of time");
  });

  // The saved logs (lib/testing/logs, pulled by scripts/pull-logs.mjs; never committed): every one builds a report.
  const dir = join(__dirname, "../testing/logs");
  const logs = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".json")) : [];
  it.each(logs.length ? logs : ["(none)"])("a report from the saved log %s", (f) => {
    if (f === "(none)") return;
    const j = JSON.parse(readFileSync(join(dir, f), "utf8"));
    const r = buildSetupReport(entriesFromLog(j.entries ?? j));
    expect(r.headline.length).toBeGreaterThan(0);
    for (const s of r.sections) expect(s.endT === null || s.endT >= s.startT).toBe(true);
  });
});

describe("v0.126.0: each exercise's health (step 4 of the plan)", () => {
  it("what held the reps, the patient trying meanwhile, and a hold let go, are listed, and a long one at the top", () => {
    const line = healthLine({ people: 80000, calibration: 3200, restFirst: 900 }, { people: 41000 });
    expect(line).toBe("Reps held: not sure who the patient is 80 s (tried 41 s); calibration not finished 3 s");
    const r = buildSetupReport(log([
      [0, "SESSION", "Beginning"],
      [10, "COACHING", "Exercise started: Right Leg Straighten"],
      [50, "STALL", "15 s of trying held only by not sure who the patient is: let go for the rest of this exercise (a guess, not a safety)"],
      [90, "HEALTH", line!],
      [90, "SESSION", "Exercise complete: Right Leg Straighten"],
      [91, "COACHING", "Exercise started: Left Leg Straighten"],
      [120, "HEALTH", healthLine({ calibration: 3000 }, {})!],
      [120, "SESSION", "Exercise complete: Left Leg Straighten"],
    ]));
    const [right, left] = r.sections.filter((s) => s.kind === "exercise");
    expect(right.verdict).toBe("struggled");
    expect(right.items.map((i) => i.tone)).toEqual(["problem", "problem"]);
    expect(right.items[0].text).toMatch(/^Let go: 15 s of trying/);
    expect(left.verdict).toBe("smooth");
    expect(left.items[0]).toMatchObject({ tone: "info", text: "Reps held: calibration not finished 3 s" });
    expect(r.struggles).toContain("Right Leg Straighten: the patient was trying while the reps were held: not sure who the patient is 80 s (tried 41 s); calibration not finished 3 s.");
    expect(healthLine({ restFirst: 1500 }, {})).toBeNull();
  });
});

describe("v0.127.0: where Leena couldn't get an exercise going (the owner's request)", () => {
  it("what she recorded and said is listed under the exercise and among the struggles", () => {
    const rec = stuckRecord({ why: "calibration", say: HOLD_LINES.calibration, record: "the patient tried 10 s while the reps were held by calibration not finished" });
    const r = buildSetupReport(log([
      [0, "SESSION", "Beginning"],
      [10, "COACHING", "Exercise started: Right Leg Straighten"],
      [30, "NOT COUNTING", rec],
      [60, "SESSION", "Exercise complete: Right Leg Straighten"],
    ]));
    const [ex] = r.sections.filter((s) => s.kind === "exercise");
    expect(ex.verdict).toBe("struggled");
    expect(ex.items[0]).toMatchObject({ tone: "problem", text: rec });
    expect(r.struggles).toContain(`Right Leg Straighten: couldn't get going, the patient tried 10 s while the reps were held by calibration not finished — said: "${HOLD_LINES.calibration}".`);
  });
});
