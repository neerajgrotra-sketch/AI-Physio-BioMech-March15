import { describe, expect, it } from "vitest";
import { clock, dueLines, gestureAt, guideAt, lineAt, lineOffset, markers, prepareGuide, span, startOffset, EARLY_MS, GAP_MS } from "./player";
import type { GuideEntry, VoiceEntry } from "./sessionTrack";

const guide: GuideEntry[] = [
  { t: 0, a: 0, y: 90, movement: "forward", target: 100, seated: true, side: "right", caption: "Watch me", shown: true },
  { t: 100, a: 10, y: 80 },
  { t: 200, a: 20, y: 70, caption: "Higher…" },
  { t: 2000, a: 90, y: 40 },                         // a gap: she wasn't drawn in between
  { t: 2100, a: 90, y: 40, shown: false },
];

describe("guideAt", () => {
  const g = prepareGuide(guide);
  it("eases the arm and the turn between samples and keeps the strings", () => {
    const s = guideAt(g, 150)!;
    expect(s.arm).toBeCloseTo(15);
    expect(s.yaw).toBeCloseTo(75);
    expect(s.caption).toBe("Watch me");
    expect(guideAt(g, 200)!.caption).toBe("Higher…");
  });
  it("is hidden before the first sample, in a gap, and once hidden", () => {
    expect(guideAt(g, -10)).toBeNull();
    expect(guideAt(g, 200 + GAP_MS + 1)).toBeNull();
    expect(guideAt(g, 2050)!.arm).toBe(90);
    expect(guideAt(g, 2200)).toBeNull();
  });
});

const voice: VoiceEntry[] = [
  { t: -500, s: -200, e: 1000, src: "intro", text: "Lift your arm." },
  { t: 1200, e: 1250, src: "coach", text: "Cut early.", cut: true },  // never heard
  { t: 1500, s: 1800, e: 2600, src: "correction", text: "That's your left arm." },
  { t: 3000, s: 3100, src: "rep", text: "Good." },                    // still going at the end
];

describe("the voice", () => {
  it("lineAt gives the line being heard, skipping lines never heard", () => {
    expect(lineAt(voice, 0)!.text).toBe("Lift your arm.");
    expect(lineAt(voice, 1220)).toBeNull();
    expect(lineAt(voice, 2000)!.text).toBe("That's your left arm.");
    expect(lineAt(voice, 5000)!.text).toBe("Good.");
  });
  it("dueLines starts each heard line once, at its sound", () => {
    expect(dueLines(voice, 1000, 1900).map((l) => l.text)).toEqual(["That's your left arm."]);
    expect(dueLines(voice, 1100, 1300)).toEqual([]);
    expect(lineOffset(voice[0], 300)).toBe(500);
    expect(lineOffset(voice[0], 1200)).toBeNull();
  });
  it("startOffset starts a line asked for a moment early from 0 (v0.73.2: prefetched lines were skipped)", () => {
    const l = voice[2]; // sound at 1800
    expect(startOffset(l, 1783)).toBe(0);           // the clock a frame behind
    expect(startOffset(l, 1800 - EARLY_MS - 1)).toBeNull();
    expect(startOffset(l, 2000)).toBe(200);
    expect(startOffset(l, 2600)).toBeNull();        // ended
  });
});

describe("the rest", () => {
  it("gestures, the span, markers and the clock", () => {
    expect(gestureAt([{ t: 100, g: "no" }, { t: 900, g: "cheer" }], 500)).toEqual({ no: 400, cheer: null });
    expect(span({ frameEnd: 9000, startedAt: 1000, segments: [{ a: 500, b: 10500 }], voice })).toEqual({ from: -500, to: 9500 });
    const m = markers([{ t: 2500, kind: "rep" }, { t: 4000, kind: "fail", reason: "failed_hold" }], voice, (r) => r === "failed_hold" ? "not held" : r);
    expect(m.map((x) => x.label)).toEqual(['Leena: "That\'s your left arm."', "Rep 1 counted", "Missed: not held"]);
    expect(clock(65_400)).toBe("1:05");
    expect(clock(-3000)).toBe("-0:03");
  });
});
