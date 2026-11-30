import { describe, expect, it, vi } from "vitest";
import { NaturalEngine, FETCH_TIMEOUT_MS, type Player } from "./naturalEngine";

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

  it("falls back when the audio is slow, and doesn't play it late", async () => {
    vi.useFakeTimers();
    let resolve!: (v: string) => void;
    const { e, said, played } = setup(() => new Promise((r) => { resolve = r; }));
    e.speak("Turn sideways.", () => {});
    vi.advanceTimersByTime(FETCH_TIMEOUT_MS + 10);
    expect(said).toEqual(["Turn sideways."]);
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
});
