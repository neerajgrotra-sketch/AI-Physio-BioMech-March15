import { describe, expect, it, vi } from "vitest";
import { NaturalEngine, DOWN_AFTER, GIVE_UP_MS, PART_CHARS, PRELOAD_AT_ONCE, splitLine, type Player } from "./naturalEngine";

function setup(fetchAudio: (t: string) => Promise<string | null>) {
  const said: string[] = [];
  const played: string[] = [];
  let stopped = 0;
  const fallback = { speak: (t: string, end: () => void) => { said.push(t); end(); }, cancel: () => {} };
  const player = (url: string): Player => ({
    play: (start, end) => { played.push(url); start(); end(); },
    stop: () => { stopped++; },
  });
  const e = new NaturalEngine({ fetchAudio: (t) => fetchAudio(t), player, fallback, rate: () => 1, enabled: () => true });
  return { e, said, played, stopped: () => stopped };
}
const flush = () => new Promise((r) => setTimeout(r, 0));

describe("NaturalEngine (the natural voice)", () => {
  it("plays the line's audio, and a second time from the cache", async () => {
    const f = vi.fn(async (t: string) => `blob:${t}`);
    const { e, played } = setup(f);
    const ended = vi.fn();
    e.speak("Hold it there.", ended); await flush();
    e.speak("Hold it there.", ended); await flush();
    expect(played).toEqual(["blob:Hold it there.", "blob:Hold it there."]);
    expect(f).toHaveBeenCalledTimes(1);
    expect(ended).toHaveBeenCalledTimes(2);
  });

  it("falls back to the browser voice when the audio fails", async () => {
    const { e, said, played } = setup(async () => null);
    e.speak("And again.", () => {}); await flush();
    expect(said).toEqual(["And again."]);
    expect(played).toEqual([]);
  });

  it("waits for slow audio instead of switching to the browser voice (v0.42.4)", async () => {
    vi.useFakeTimers();
    let resolve!: (v: string) => void;
    const { e, said, played } = setup(() => new Promise((r) => { resolve = r; }));
    const ended = vi.fn();
    e.speak("Turn sideways.", ended);
    vi.advanceTimersByTime(5000); // well past the old 3.5 s cutoff
    expect(said).toEqual([]);
    resolve("blob:slow"); await vi.runAllTimersAsync();
    expect(played).toEqual(["blob:slow"]);
    expect(said).toEqual([]);
    expect(ended).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });

  it("skips a line whose audio never comes, silently, and doesn't play it late", async () => {
    vi.useFakeTimers();
    let resolve!: (v: string) => void;
    const { e, said, played } = setup(() => new Promise((r) => { resolve = r; }));
    const ended = vi.fn();
    e.speak("Turn sideways.", ended);
    vi.advanceTimersByTime(GIVE_UP_MS + 10);
    expect(ended).toHaveBeenCalledTimes(1);
    expect(said).toEqual([]);
    resolve("blob:late"); await vi.runAllTimersAsync();
    expect(played).toEqual([]);
    vi.useRealTimers();
  });

  it("a cancelled line is not played when its audio arrives", async () => {
    let resolve!: (v: string) => void;
    const { e, played } = setup(() => new Promise((r) => { resolve = r; }));
    e.speak("Good first rep.", () => {});
    e.cancel();
    resolve("blob:x"); await flush();
    expect(played).toEqual([]);
  });

  it("makes lines ahead a few at a time; a line said now isn't queued behind them", async () => {
    const pending: Array<() => void> = [];
    const asked: string[] = [];
    const { e, played } = setup((t) => new Promise((r) => { asked.push(t); pending.push(() => r(`blob:${t}`)); }));
    e.preload(Array.from({ length: 20 }, (_, i) => `line ${i}`));
    expect(asked).toHaveLength(PRELOAD_AT_ONCE);
    e.speak("Hold it there.", () => {});
    expect(asked).toContain("Hold it there.");
    pending.forEach((f) => f()); await flush(); await flush();
    expect(played).toContain("blob:Hold it there.");
    expect(asked.length).toBeGreaterThan(PRELOAD_AT_ONCE + 1);
  });

  it("v0.76.1: a line with a start limit is skipped when its audio isn't ready in time, and never played late", async () => {
    vi.useFakeTimers();
    let resolve!: (v: string) => void;
    const { e, said, played } = setup(() => new Promise((r) => { resolve = r; }));
    const ended = vi.fn(), late = vi.fn();
    e.speak("That's out to the side.", ended, undefined, { withinMs: 2000, onLate: late });
    vi.advanceTimersByTime(1900);
    expect(late).not.toHaveBeenCalled();
    vi.advanceTimersByTime(200);
    expect(late).toHaveBeenCalledTimes(1);
    expect(ended).not.toHaveBeenCalled();
    resolve("blob:late"); await vi.runAllTimersAsync();
    expect(played).toEqual([]);
    expect(said).toEqual([]);
    vi.useRealTimers();
  });

  it("v0.76.1: a cached line plays at once whatever its limit", async () => {
    const { e, played } = setup(async (t) => `blob:${t}`);
    e.preload(["Hold it there."]); await flush();
    const late = vi.fn();
    e.speak("Hold it there.", () => {}, undefined, { withinMs: 0, onLate: late }); await flush();
    expect(played).toEqual(["blob:Hold it there."]);
    expect(late).not.toHaveBeenCalled();
  });

  // v0.106.1 (run A-84145236 round 4): the greeting with the set-up words came to over 600 characters, was refused by
  // the speech service, and the robotic voice read it.
  const LONG = "Back for round four, you're on a roll today! We'll do a few more easy lifts with your right arm for your mobility, but if you're feeling tired at all, we'll just stop, no fuss. "
    + "The exercise you're about to do can be done sitting or standing, and your profile says either is fine for you, so choose whichever feels steadier today. If you sit, use a steady chair without wheels. Face the screen, about 2 metres back. "
    + "Last time your chair could roll or swivel. A steady chair without wheels is safer. Last time there was bright light behind you. "
    + "Now I'll turn on your camera. First, I need to make sure I can see you properly, so I can guide you through each exercise. I'll also take a quick look at your set-up.";

  it("splits a long line into whole sentences under the limit", () => {
    const parts = splitLine(LONG);
    expect(LONG.length).toBeGreaterThan(600);
    expect(parts.length).toBeGreaterThan(1);
    for (const p of parts) { expect(p.length).toBeLessThanOrEqual(PART_CHARS); expect(p).toMatch(/[.!?]$/); }
    expect(parts.join(" ")).toBe(LONG.replace(/\s+/g, " ").trim());
    expect(splitLine("Hold it there.")).toEqual(["Hold it there."]);
    const run = ("word ".repeat(200)).trim();
    for (const p of splitLine(run)) expect(p.length).toBeLessThanOrEqual(PART_CHARS);
    expect(splitLine(run).join(" ")).toBe(run);
  });

  it("says a long line in parts, all in the natural voice, then ends once", async () => {
    const f = vi.fn(async (t: string) => (t.length > 600 ? null : `blob:${t}`));
    const { e, played, said } = setup(f);
    const ended = vi.fn();
    e.speak(LONG, ended);
    for (let i = 0; i < 10; i++) await flush();
    expect(said).toEqual([]);
    expect(played).toEqual(splitLine(LONG).map((p) => `blob:${p}`));
    expect(ended).toHaveBeenCalledTimes(1);
  });

  it("stops the rest of a long line on cancel", async () => {
    const f = vi.fn(async (t: string) => `blob:${t}`);
    const said: string[] = [];
    const played: string[] = [];
    let endFirst: (() => void) | null = null;
    const player = (url: string): Player => ({ play: (start, end) => { played.push(url); start(); endFirst = end; }, stop: () => {} });
    const e = new NaturalEngine({ fetchAudio: f, player, fallback: { speak: (t, end) => { said.push(t); end(); }, cancel: () => {} }, rate: () => 1, enabled: () => true });
    const ended = vi.fn();
    e.speak(LONG, ended); await flush(); await flush();
    expect(played.length).toBe(1);
    e.cancel();
    endFirst!();
    for (let i = 0; i < 5; i++) await flush();
    expect(played.length).toBe(1);
    expect(ended).not.toHaveBeenCalled();
  });
});

describe("one voice when the speech service keeps refusing (v0.108.3, run A-66952209)", () => {
  it("after DOWN_AFTER refusals in a row, every line is the browser voice, even one made earlier", async () => {
    let ok = true;
    const { e, said, played } = setup(async (t) => (ok ? `blob:${t}` : null));
    e.speak("Hold it there.", () => {}); await flush();          // made while the service worked
    expect(played).toEqual(["blob:Hold it there."]);
    ok = false;
    for (let i = 0; i < DOWN_AFTER; i++) { e.speak(`New line ${i}.`, () => {}); await flush(); await flush(); }
    expect(e.isDown()).toBe(true);
    e.speak("Hold it there.", () => {}); await flush();          // cached, but no longer Marin
    expect(played).toEqual(["blob:Hold it there."]);
    expect(said[said.length - 1]).toBe("Hold it there.");
  });

  it("a refusal between good lines doesn't turn it off", async () => {
    let n = 0;
    const { e } = setup(async (t) => (++n % 2 === 0 ? null : `blob:${t}`));
    for (let i = 0; i < 6; i++) { e.speak(`Line ${i}.`, () => {}); await flush(); await flush(); }
    expect(e.isDown()).toBe(false);
  });

  it("stops making lines ahead once off", async () => {
    const f = vi.fn(async () => null);
    const { e } = setup(f);
    e.preload(Array.from({ length: 40 }, (_, i) => `Ahead ${i}.`));
    for (let i = 0; i < 10; i++) await flush();
    expect(e.isDown()).toBe(true);
    expect(f.mock.calls.length).toBeLessThan(40);
  });
});
