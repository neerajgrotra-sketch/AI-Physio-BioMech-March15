import { describe, it, expect, vi } from "vitest";
import { beatAt, countdownBeats, countdownLine } from "./countdown";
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
    expect(spoken.map((s) => s.text)).toEqual(["3", "2", "1"]);
    // The old way ("2" after "3" ended, "1" after "2") put "1" at 2.4 s and later: past a 3 s hold's end with a slow
    // voice. Now "1" is asked for at 2 s.
    expect(beatAt(2)).toBe(2000);
    expect(spoken[1].at - t0).toBeLessThanOrEqual(1200);
    expect(spoken[2].at - t0).toBeLessThanOrEqual(2200);
    expect(ended).toBeGreaterThan(0);
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
});
