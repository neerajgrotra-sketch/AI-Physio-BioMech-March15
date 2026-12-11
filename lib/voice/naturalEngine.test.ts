import { describe, expect, it, vi } from "vitest";
import { NaturalEngine, GIVE_UP_MS, PRELOAD_AT_ONCE, type Player } from "./naturalEngine";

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
});
