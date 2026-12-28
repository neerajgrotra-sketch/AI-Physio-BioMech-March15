import { describe, it, expect } from "vitest";
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadRecording } from "./loadRecording";
import { replayStart, startCheck, transcript, type StartReplay } from "./startReplay";
import { scanGroupOf, scanKeyOf } from "@/lib/session/scanPlan";
import { CHANGED_LINE, CLEAR_LINE, DONE_LINE, FIX_LINES, MOVE_ARMS_LINE, SWEEP_LINE } from "@/lib/conductor/goals/setupCheck";
import { setFullBody } from "@/lib/positioning/positionCoach";
import { CHECK_RULE, SPEC_RULES, ruleOf, specRule } from "./specRules";

// v0.141.0: the whole start of each exercise replayed from the saved recordings (lib/testing/startReplay.ts) and judged
// by the session check's rules and the start's own. Recordings are never committed (lib/testing/recordings/README.md);
// with none, the recordings part is skipped. START_TRANSCRIPTS=<folder> writes each replay's transcript there (keep
// them out of the repository: they come from real sessions).
const DIR = join(__dirname, "recordings");
const files = existsSync(DIR) ? readdirSync(DIR).filter((f) => f.endsWith(".json.gz")).sort() : [];
const OUT = process.env.START_TRANSCRIPTS;

/** The set-up check runs once per position in a session (scanKeyOf): on a session's first recording ("-0-", "-0b-"…,
 *  each a fresh start) and on the first of each new position after it. */
function checkRuns(): Map<string, boolean> {
  const seen = new Map<string, Set<string>>();
  const out = new Map<string, boolean>();
  for (const f of files) {
    const m = f.match(/^(A-[0-9A-F]+)-(\d+)([a-z]?)-(.+)\.json\.gz$/);
    if (!m) { out.set(f, true); continue; }
    const [, sid, idx, again, slug] = m;
    const key = scanKeyOf(slug) ?? slug;
    if (idx === "0") { out.set(f, true); seen.set(`${sid}${again}`, new Set([key])); continue; }
    const s = seen.get(`${sid}${again}`) ?? seen.get(sid) ?? new Set<string>();
    out.set(f, !s.has(key));
    s.add(key);
    seen.set(sid, s);
  }
  return out;
}
const runs = checkRuns();

// docs/SESSION_SPEC.md: each recording's faults, by the spec rule they break (specRules.ts). A rule marked met (and any
// general fault) fails the recording; a rule not met yet is counted, and the ratchet below keeps the statuses honest.
const byRule = new Map<string, Set<string>>();
let judged = 0;

describe.skipIf(!files.length)("the whole start over the saved recordings", () => {
  if (OUT) mkdirSync(OUT, { recursive: true });
  it.each(files)("%s", (f) => {
    const r = replayStart(loadRecording(join(DIR, f)), { setupCheck: runs.get(f) ?? true });
    if (OUT) writeFileSync(join(OUT, f.replace(".json.gz", ".txt")), transcript(r));
    judged++;
    for (const x of r.faults) {
      const id = ruleOf(x.rule);
      if (!byRule.has(id)) byRule.set(id, new Set());
      byRule.get(id)!.add(f);
    }
    const breaking = r.faults.filter((x) => specRule(ruleOf(x.rule))?.status !== "not_met");
    expect(breaking.map((x) => `${ruleOf(x.rule)} ${x.rule}@${(x.t / 1000).toFixed(1)}s ${x.what}`)).toEqual([]);
  }, 60000);

  // v0.143.0 (step 2): each first start again as a returning patient. "same": last session's body is this one, so the
  // check is quiet (R13: 5 s) and the reps open soon after placing (R1's part); "changed": they sit closer today, so
  // "Things look a little different today" and the full check (R13: 30 s).
  const firsts = files.filter((f) => runs.get(f));
  let quiet = 0;
  it.each(firsts)("returning: %s", (f) => {
    const rec = loadRecording(join(DIR, f));
    for (const how of ["same", "changed"] as const) {
      const r = replayStart(rec, { returning: how });
      if (OUT) writeFileSync(join(OUT, f.replace(".json.gz", `.returning-${how}.txt`)), transcript(r));
      judged++;
      for (const x of r.faults) {
        const id = ruleOf(x.rule);
        if (!byRule.has(id)) byRule.set(id, new Set());
        byRule.get(id)!.add(`${f} (${how})`);
      }
      const breaking = r.faults.filter((x) => x.rule === "slow_return" || specRule(ruleOf(x.rule))?.status !== "not_met");
      expect(breaking.map((x) => `${how}: ${ruleOf(x.rule)} ${x.rule}@${(x.t / 1000).toFixed(1)}s ${x.what}`)).toEqual([]);
      const lines = r.timeline.events.filter((e) => e.kind === "say" && e.source === "system").map((e) => (e as { text: string }).text);
      expect(r.start.some((e) => e.kind === "demo"), "no first demonstration for an exercise they know").toBe(false);
      if (how === "same" && r.quiet) { quiet++; expect(lines, "nothing said in a quiet check").toEqual([]); }
      if (how === "changed" && r.start.some((e) => e.kind === "check_open")) {
        expect(r.quiet).toBe(false);
        expect(lines[0]).toBe(CHANGED_LINE);
      }
    }
  }, 120000);

  // v0.146.0 (the run on 2026-12-22: the sweep cut off by the time limit, then "All set" with the arms still up; the
  // recordings never do the sweep, so this went unseen): each first start again with a patient who sweeps when asked.
  let allSet = 0, sweepRuns = 0;
  const armFirsts = firsts.filter((f) => scanGroupOf(f.match(/^A-[0-9A-F]+-\d+[a-z]?-(.+)\.json\.gz$/)?.[1] ?? "") === "upper");
  it.each(armFirsts)("sweeping: %s", (f) => {
    const r = replayStart(loadRecording(join(DIR, f)), { setupCheck: true, sweep: true });
    if (OUT) writeFileSync(join(OUT, f.replace(".json.gz", ".sweep.txt")), transcript(r));
    judged++;
    for (const x of r.faults) {
      const id = ruleOf(x.rule);
      if (!byRule.has(id)) byRule.set(id, new Set());
      byRule.get(id)!.add(`${f} (sweep)`);
    }
    const breaking = r.faults.filter((x) => specRule(ruleOf(x.rule))?.status !== "not_met");
    expect(breaking.map((x) => `sweep: ${ruleOf(x.rule)} ${x.rule}@${(x.t / 1000).toFixed(1)}s ${x.what}`)).toEqual([]);
    const done = r.start.find((e) => e.kind === "check_done");
    if (!done || done.kind !== "check_done") return; // the recording ended first
    sweepRuns++;
    const lines = r.timeline.events.filter((e) => e.kind === "say" && e.source === "system").map((e) => (e as { text: string }).text);
    const sweepAt = lines.findIndex((l) => l === SWEEP_LINE);
    // Without a fix first, the sweep is asked for and gets its time (never "out of time"); "All set" only when it was seen.
    if (!/fix/.test(done.outcome)) {
      expect(sweepAt, "the sweep is asked for").toBeGreaterThanOrEqual(0);
      expect(done.outcome).not.toMatch(/out of time/);
    }
    if (lines.includes(DONE_LINE)) { allSet++; expect(done.caveats).toEqual([]); }
  }, 120000);

  it("a patient who sweeps is all set on most recordings", () => {
    console.log(`\nsweeping: ${allSet} of ${sweepRuns} checks all set`);
    // v0.159.0: 75%, was 80%. The owner's runs on 2026-12-28 added two checks that rightly ended not all set:
    // A-DEB0A357-0 (never settled: "placing stuck", "patient out of view", the session ended early) and A-DEB0A357-0c
    // (hands out of the picture's top; live, "Move further from the camera" was said five times). 26 of 34.
    expect(allSet).toBeGreaterThanOrEqual(Math.ceil(sweepRuns * 0.75));
  });

  // v0.150.0 (the owner: "simplify it"): the calibration in two steps: placed only with the whole body in the picture
  // (head to feet, every measurement point seen), then one movement, kept in the picture, fixed and tried up to three
  // times. Each first arm start again, with a patient who raises their arms when asked.
  const calib = { runs: 0, placed: 0, clear: 0, secs: [] as number[] };
  it.each(armFirsts)("calibration: %s", (f) => {
    setFullBody(true);
    try {
      const r = replayStart(loadRecording(join(DIR, f)), { setupCheck: true, sweep: true, tune: { simple: true, retries: 3 } });
      calib.runs++;
      if (r.placedAt === null) return; // the whole body never in the picture: never placed (as it should be)
      calib.placed++;
      const lines = r.timeline.events.filter((e) => e.kind === "say" && e.source === "system").map((e) => (e as { text: string; t: number }));
      const done = r.start.find((e) => e.kind === "check_done");
      expect(lines.map((l) => l.text).join(" ")).not.toMatch(/All set|do my best|curtains|turn on a light/);
      if (!done || done.kind !== "check_done") return;
      if (lines.some((l) => l.text === CLEAR_LINE)) {
        calib.clear++;
        expect(done.caveats).toEqual([]);
        const first = lines.find((l) => l.text === MOVE_ARMS_LINE);
        if (first && !lines.some((l) => /^Try again|^One more|^Last try/.test(l.text))) calib.secs.push((done.t - first.t) / 1000);
      }
    } finally { setFullBody(false); }
  }, 120000);

  it("calibration: the screen turns green only with the whole body; a clean movement is through in 15 s or less", () => {
    const max = calib.secs.length ? Math.max(...calib.secs) : 0;
    console.log(`\ncalibration: ${calib.placed} of ${calib.runs} placed with the whole body in view; ${calib.clear} of them clear; clean movement ${max.toFixed(1)} s at most`);
    expect(max).toBeLessThanOrEqual(15);
  });

  it("a returning patient in the same scene is checked quietly on most recordings", () => {
    console.log(`\nreturning, same scene: ${quiet} of ${firsts.length} first starts checked quietly`);
    expect(quiet).toBeGreaterThanOrEqual(Math.ceil(firsts.length * 0.8));
  });

  it("the spec's ratchet: a rule not met yet that passes everywhere is marked met", () => {
    const rows = SPEC_RULES.map((r) => {
      const n = byRule.get(r.id)?.size ?? 0;
      return `${r.id.padEnd(4)} ${r.status.padEnd(8)} ${r.check.padEnd(8)} ${r.check === "replay" ? `${judged - n}/${judged} pass` : "-"}  ${r.says}`;
    });
    console.log(`\nSession spec (docs/SESSION_SPEC.md) over ${judged} replayed starts (new and returning):\n${rows.join("\n")}`);
    const nowMet = SPEC_RULES.filter((r) => r.check === "replay" && r.status === "not_met" && !byRule.has(r.id)).map((r) => r.id);
    expect(nowMet, "these rules now pass on every recording: mark them met in specRules.ts").toEqual([]);
  });
});

describe("the spec's rules in code", () => {
  it("every check maps to a rule in the list, and the ids are R1 to R17", () => {
    expect(SPEC_RULES.map((r) => r.id)).toEqual(Array.from({ length: 17 }, (_, i) => `R${i + 1}`));
    for (const id of Object.values(CHECK_RULE)) expect(specRule(id), id).toBeTruthy();
  });
});

// The start's rules on made-up timelines: each one fires on what it is for, and only then.
const base = (): StartReplay => ({
  timeline: { app: "test", events: [{ t: 0, kind: "camera" }, { t: 1000, kind: "placed" }] },
  start: [], faults: [], reps: 0, placedAt: 1000, openedAt: null, firstRepAt: null, log: [],
});
const rules = (r: StartReplay, frames: Parameters<typeof startCheck>[1] = []) => startCheck(r, frames).map((x) => x.rule);
const POINTS = ["left_shoulder", "right_shoulder", "left_elbow", "right_elbow", "left_wrist", "right_wrist", "left_hip", "right_hip"];

describe("the start's rules", () => {
  it("the reps open (or a rep counts) before the exercise is announced", () => {
    const r = base();
    r.openedAt = 5000; r.firstRepAt = 8000;
    r.timeline.events.push({ t: 5000, kind: "reps", open: true, why: "x" }, { t: 8000, kind: "rep", n: 1 });
    expect(rules(r)).toEqual(expect.arrayContaining(["no_announcement", "rep_before_announcement"]));
    r.timeline.events.splice(2, 0, { t: 4900, kind: "say", source: "intro", text: "Let's start with exercise 1 of 3: Arm Up." });
    expect(rules(r)).toEqual([]);
  });
  it("the count heard after the hold has ended", () => {
    const r = base();
    r.start.push({ t: 10000, kind: "hold", ms: 3000 }, { t: 10300, kind: "beat", word: "Hold" }, { t: 11000, kind: "beat", word: "3" },
      { t: 12000, kind: "beat", word: "2" }, { t: 13000, kind: "hold_end", done: true }, { t: 13400, kind: "beat", word: "1" });
    expect(rules(r)).toEqual(["count_after_hold"]);
    (r.start[5] as { t: number }).t = 12800;
    r.start.sort((a, b) => a.t - b.t);
    expect(rules(r)).toEqual([]);
  });
  it("v0.147.0 (R17): the rep's line still being said well into the next lift", () => {
    const r = base();
    r.start.push({ t: 10000, kind: "repline", end: 12100, text: "Down.", n: 1, cut: false, at: 9500 }, { t: 11200, kind: "lift" });
    expect(rules(r)).toEqual(["rep_line_late"]);
    (r.start[0] as { end: number }).end = 11400; // cut as the lift started
    expect(rules(r)).toEqual([]);
  });
  it("the demonstration during the set-up check", () => {
    const r = base();
    r.start.push({ t: 1000, kind: "check_open" }, { t: 5000, kind: "demo" }, { t: 20000, kind: "check_done", outcome: "all set", caveats: [] });
    expect(rules(r)).toEqual(["demo_during_check"]);
  });
  it("all set and a fix said together, and the opening's Perfect during the check", () => {
    const r = base();
    r.start.push({ t: 1000, kind: "check_open" });
    r.timeline.events.push({ t: 3000, kind: "say", source: "system", text: "All set, I can see you well." },
      { t: 5000, kind: "say", source: "system", text: FIX_LINES.cut_top }, { t: 9000, kind: "say", source: "position", text: "Perfect, I can see you clearly." });
    expect(rules(r)).toEqual(expect.arrayContaining(["contradiction", "placed_line_during_check"]));
  });
  it("a light warning while every point is seen clearly, and not when they are not", () => {
    const r = base();
    r.timeline.events.push({ t: 5000, kind: "say", source: "system", text: FIX_LINES.backlight });
    const at = (score: number) => [{ t: 4000, frame: { landmarks: Object.fromEntries(POINTS.map((k) => [k, { x: 0.5, y: 0.5, score }])) } }];
    expect(rules(r, at(0.95))).toEqual(["light_false_alarm"]);
    expect(rules(r, at(0.4))).toEqual([]);
  });
  it("a long announcement (R7) and a long set-up check (R13)", () => {
    const r = base();
    r.start.push({ t: 1000, kind: "check_open" }, { t: 40000, kind: "check_done", outcome: "all set", caveats: [] });
    r.timeline.events.push({ t: 41000, kind: "say", source: "intro", text: "Let's start with exercise 1 of 3: Arm Up." },
      { t: 55000, kind: "end", source: "intro", text: "Let's start with exercise 1 of 3: Arm Up." });
    expect(rules(r)).toEqual(expect.arrayContaining(["announcement_long", "setup_check_long"]));
  });
  it("back after a short absence, a number split in two, a slow start, a line talked over", () => {
    const r = base();
    r.start.push({ t: 30000, kind: "back", awayMs: 3500 });
    r.timeline.events.push({ t: 2000, kind: "say", source: "position", text: "Please sit about 2.5 metres from the camera." },
      { t: 3000, kind: "cut", source: "intro", text: "Let's start", by: "correction" });
    r.openedAt = 70000;
    r.timeline.events.push({ t: 1500, kind: "say", source: "intro", text: "Let's start." });
    const got = rules(r);
    expect(got).toEqual(expect.arrayContaining(["back_after_short_absence", "slow_start", "talked_over"]));
    expect(got).not.toContain("number_split"); // "2.5" stays one sentence (v0.140.0's forSpeech)
  });
});
