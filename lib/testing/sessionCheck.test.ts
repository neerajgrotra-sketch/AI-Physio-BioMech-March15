import { describe, it, expect } from "vitest";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { check, fromLog, timelineText } from "./sessionCheck";

// docs/OPENING.md: the rules, on made-up timelines first, then on every pulled log (lib/testing/logs/, never committed).
const L = (t: number, category: string, message: string) => ({ id: `${1000 + t}-x${t}`, category, message });

describe("the session check's rules", () => {
  it("a rep while she is still asking them to move", () => {
    const tl = fromLog([L(0, "SESSION", "Framing phase started — camera on"), L(10, "FLOW", "placed"),
      L(20, "VOICE", 'Said [position]: "Move back a little, or tilt the camera up."'), L(30, "REP_CYCLE", "✓ REP COMPLETE #6"),
      L(40, "VOICE", 'Ended [position] 30 ms: "Move back a little, or tilt the camera up."')]);
    expect(check(tl).map((x) => x.rule)).toEqual(["rep_while_instructing"]);
  });
  it("placed said over a placement instruction", () => {
    const tl = fromLog([L(0, "SESSION", "Framing phase started — camera on"),
      L(10, "VOICE", 'Said [position]: "Move back a little, so I can see your hips."'),
      L(20, "VOICE", 'Said [system]: "Perfect — I can see you clearly. Let\'s begin."')]);
    expect(check(tl).map((x) => x.rule)).toEqual(["placed_over_instruction"]);
  });
  it("a greeting after the camera is on", () => {
    const tl = fromLog([L(0, "SESSION", "Framing phase started — camera on"), L(10, "VOICE", 'Said [intro]: "Welcome back! Right arm forward."')]);
    expect(check(tl).map((x) => x.rule)).toEqual(["greeting_mid_session"]);
  });
  it("a rep after resuming, before placed again", () => {
    const tl = fromLog([L(0, "SESSION", "Framing phase started — camera on"), L(5, "FLOW", "placed"), L(10, "SESSION", "Paused"),
      L(20, "SESSION", "Resumed"), L(30, "REP_CYCLE", "✓ REP COMPLETE #2")]);
    expect(check(tl).map((x) => x.rule)).toEqual(["pause_unexplained", "rep_before_replaced_after_resume"]);
  });
  it("mid-set: instructions over each other, and 'fit the outline' (run A-84145236 round 5)", () => {
    const tl = fromLog([L(0, "SESSION", "Framing phase started — camera on"), L(5, "FLOW", "placed"), L(10, "REP_CYCLE", "✓ REP COMPLETE #1"),
      L(20, "FLOW", "placement lost"),
      L(30, "VOICE", 'Said [position]: "A little further back from the camera, please."'),
      L(40, "VOICE", 'Cut [position] (by system): "A little further back from the camera, please."'),
      L(41, "VOICE", 'Said [system]: "You\'re standing now. Great. Let me fit the outline to you."'),
      L(50, "VOICE", 'Dropped [position] (replaced): "That\'s it. Hold still for a moment."')]);
    expect(check(tl).map((x) => x.rule)).toEqual(["instructions_collide", "outline_line_mid_set", "instructions_collide"]);
  });
  it("a clean opening has no faults", () => {
    const tl = fromLog([L(0, "SESSION", "Framing phase started — camera on"),
      L(10, "VOICE", 'Said [position]: "Step back a little."'), L(20, "VOICE", 'Ended [position] 10 ms: "Step back a little."'),
      L(30, "FLOW", "placed"), L(31, "VOICE", 'Said [system]: "Perfect — I can see you clearly. Let\'s begin."'),
      L(40, "VOICE", 'Ended [system] 9 ms: "Perfect — I can see you clearly. Let\'s begin."'), L(50, "REP_CYCLE", "✓ REP COMPLETE #1")]);
    expect(check(tl)).toEqual([]);
  });
});

const DIR = join(__dirname, "logs");
const files = existsSync(DIR) ? readdirSync(DIR).filter((f) => f.endsWith(".json")) : [];
describe.skipIf(!files.length)("the pulled logs (scripts/pull-logs.mjs)", () => {
  it("each run's timeline and faults (reported, not failed: these are the runs as they were)", () => {
    for (const f of files) {
      const { entries } = JSON.parse(readFileSync(join(DIR, f), "utf8"));
      const tl = fromLog(entries);
      const faults = check(tl);
      if (process.env.SHOW_TIMELINE) console.log(`\n=== ${f} ${tl.app}\n${timelineText(tl, faults)}`);
      console.log(`${f} ${tl.app}: ${faults.length ? faults.map((x) => `${x.rule}@${(x.t / 1000).toFixed(0)}s`).join(", ") : "no faults"}`);
    }
  });
});
