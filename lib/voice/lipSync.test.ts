import { describe, expect, it } from "vitest";
import { MouthEnvelope, levelFromRms, rms, wordPulse } from "@/lib/voice/lipSync";

describe("lip sync", () => {
  it("silence reads 0, a loud wave reads high", () => {
    expect(rms(new Array(256).fill(128))).toBe(0);
    const loud = Array.from({ length: 256 }, (_, i) => 128 + Math.round(60 * Math.sin(i / 4)));
    expect(rms(loud)).toBeGreaterThan(0.3);
    expect(levelFromRms(0)).toBe(0);
    expect(levelFromRms(0.01)).toBe(0);
    expect(levelFromRms(0.5)).toBe(1);
  });
  it("a word opens the mouth, then it closes", () => {
    expect(wordPulse(-1, 5)).toBe(0);
    expect(wordPulse(50, 5)).toBeCloseTo(1, 1);
    expect(wordPulse(200, 5)).toBeLessThan(wordPulse(60, 5));
    expect(wordPulse(1000, 5)).toBe(0);
  });
  it("opens quickly and closes a little slower; shut when quiet", () => {
    const e = new MouthEnvelope();
    let v = 0;
    for (let i = 0; i < 5; i++) v = e.update(1, 16);    // ~80 ms of sound
    expect(v).toBeGreaterThan(0.85);
    const opened = v;
    for (let i = 0; i < 5; i++) v = e.update(0, 16);    // ~80 ms of silence
    expect(v).toBeLessThan(opened);
    expect(v).toBeGreaterThan(0.2);                     // not snapped shut
    for (let i = 0; i < 30; i++) v = e.update(0, 16);
    expect(v).toBe(0);
  });
});
