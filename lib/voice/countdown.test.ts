import { describe, it, expect, vi } from "vitest";
import { beatAt, countdownBeats, countdownLine, nextLag, END_LEAD_MS, LAG_MAX_MS } from "./countdown";
import { giveUpAfter, GIVE_UP_MS, MAX_WAIT_MS } from "./naturalEngine";

describe("v0.23.3 voice fixes", () => {
  it("the countdown is one line", () => {
    expect(countdownLine(3, true)).toBe("Hold… 3… 2… 1.");
    expect(countdownLine(2, false)).toBe("2… 1.");
  });
  it("long lines wait longer for the natural voice", () => {
    expect(giveUpAfter("Hold… 3… 2… 1.")).toBe(GIVE_UP_MS);
    expect(giveUpAfter("x".repeat(280))).toBeGreaterThan(12000);
    expect(giveUpAfter("x".repeat(2000))).toBe(MAX_WAIT_MS);
  });
});

describe("v0.134.0 the last number falls on the hold's end (run A-A80A615E: holds broke on \"1\" at 0.9 s)", () => {
  it("a 2 s hold: Hold at 0, 2 at 1 s, 1 at 2 s", () => {
    const beats = countdownBeats(countdownLine(2, false))!;
    expect(beats).toEqual(["Hold", "2", "1"]);
    expect(beatAt(beats.length - 1)).toBe(2000);
    for (const secs of [2, 3, 4, 5]) for (const withHold of [true, false]) {
      const b = countdownBeats(countdownLine(secs, withHold))!;
      expect(b[b.length - 1]).toBe("1");
      expect(beatAt(b.length - 1)).toBe(secs * 1000); // the hold's end, never before
    }
  });
});

describe("v0.123.1 the countdown keeps time (run A-C6F01AAD: only \"3\" or \"2\" was heard)", () => {
  it("each number starts on its second, though the browser says each ended late", async () => {
    vi.useFakeTimers();
    const spoken: Array<{ text: string; at: number }> = [];
    let busyUntil = 0;
    class U { text: string; onstart?: () => void; onend?: () => void; onerror?: () => void; rate = 1; pitch = 1; volume = 1; voice: unknown;
      constructor(t: string) { this.text = t; } }
    // Like Chrome: a number is heard 200 ms after it is asked for and plays 400 ms, but its end is reported 500 ms
    // after that; a number asked for while one is playing waits its turn.
    const synth = { getVoices: () => [{ lang: "en-GB", name: "Test" }], speak(u: U) {
      const start = Math.max(Date.now() + 200, busyUntil); busyUntil = start + 400;
      setTimeout(() => { spoken.push({ text: u.text, at: Date.now() }); u.onstart?.(); }, start - Date.now());
      setTimeout(() => u.onend?.(), busyUntil + 500 - Date.now());
    }, cancel() {} };
    vi.stubGlobal("window", { speechSynthesis: synth, setTimeout, clearTimeout, setInterval: () => 0, addEventListener() {} });
    vi.stubGlobal("SpeechSynthesisUtterance", U);
    const { _sayBeats } = await import("./voice");
    const t0 = Date.now();
    let ended = -1;
    _sayBeats(countdownBeats(countdownLine(3, true))!, countdownLine(3, true), () => { ended = Date.now() - t0; });
    vi.advanceTimersByTime(5000);
    expect(spoken.map((s) => s.text)).toEqual(["Hold", "3", "2", "1"]);
    // Each number on its own second. v0.134.0: "Hold" leads, so "1" is asked for at 3 s, the 3 s hold's end.
    expect(beatAt(3)).toBe(3000);
    expect(spoken[1].at - t0).toBeLessThanOrEqual(1200);
    expect(spoken[2].at - t0).toBeLessThanOrEqual(2200);
    // v0.141.0: "1" asked END_LEAD_MS before the hold's end (here the voice starts at once, so heard then too).
    expect(spoken[3].at - t0).toBeGreaterThanOrEqual(3000 - END_LEAD_MS);
    expect(spoken[3].at - t0).toBeLessThan(3000);
    expect(ended).toBeGreaterThan(0);
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
});

describe("v0.140.0: each number heard on its second (run A-C6F01AAD: the count ran past the rep's end)", () => {
  it("each beat after the first is asked early by the voice's own start delay", () => {
    expect(beatAt(0, 350)).toBe(0);
    expect(beatAt(3, 350)).toBe(2650); // asked at 2.65 s, heard at about 3 s: the hold's end
    expect(beatAt(1, 5000)).toBe(1000 - LAG_MAX_MS);
  });
  it("v0.141.0: with the count's length, the last number is heard END_LEAD_MS before the hold's end", () => {
    // A 3 s hold: "3", "2", "1" asked so that, after a 350 ms delay, "1" is heard at 2.7 s.
    expect(beatAt(3, 350, 3) + 350).toBe(3000 - END_LEAD_MS);
    expect(beatAt(1, 350, 3) + 350).toBe(900);
    expect(beatAt(2, 0, 2)).toBe(2000 - END_LEAD_MS);
  });
  it("the delay is a running average, kept sane", () => {
    expect(nextLag(null, 400)).toBe(400);
    expect(nextLag(400, 100)).toBe(310);
    expect(nextLag(400, 99999)).toBe(730);
  });
});
