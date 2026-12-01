import { describe, expect, it } from "vitest";
import { POINT_MS, pointAt, WAVE_MS, blinkAt, captionAt, mouthAt, openerFor, sentences, waveAt } from "@/lib/coach/leena";

describe("Leena", () => {
  it("waves: hand up, rocks, and back down", () => {
    expect(waveAt(0).lift).toBe(0);
    expect(waveAt(1000).lift).toBe(1);
    const swings = Array.from({ length: 40 }, (_, i) => waveAt(500 + i * 50).swing);
    expect(Math.max(...swings)).toBeGreaterThan(0.9);
    expect(Math.min(...swings)).toBeLessThan(-0.9);
    expect(waveAt(WAVE_MS).lift).toBe(0);
    expect(waveAt(-5).lift).toBe(0);
  });
  it("points: out, held, back down", () => {
    expect(pointAt(0)).toBe(0);
    expect(pointAt(1000)).toBe(1);
    expect(pointAt(POINT_MS)).toBe(0);
    expect(pointAt(-1)).toBe(0);
  });
  it("talks only while speaking; blinks briefly", () => {
    expect(mouthAt(1234, false)).toBe(0);
    for (let t = 0; t < 2000; t += 37) { const m = mouthAt(t, true); expect(m).toBeGreaterThanOrEqual(0.2); expect(m).toBeLessThanOrEqual(1); }
    const blinks = Array.from({ length: 3700 }, (_, i) => blinkAt(i)).filter(Boolean).length;
    expect(blinks).toBeLessThan(200);
  });
  it("captions one sentence at a time, roughly with the voice", () => {
    const t = "Good evening, Neeraj! It's Leena. Six days in a row now. Your camera will turn on now.";
    expect(sentences(t)).toHaveLength(4);
    expect(captionAt(t, 0)).toBe("Good evening, Neeraj!");
    expect(captionAt(t, 1700)).toBe("It's Leena.");
    expect(captionAt(t, 60000)).toBe("Your camera will turn on now.");
    expect(captionAt("", 100)).toBe("");
  });
  it("introduces herself the first time, says her name after", () => {
    expect(openerFor("Neeraj", 19, true)).toBe("Good evening, Neeraj! I'm Leena, your coach. Give me a moment to get your session ready.");
    expect(openerFor("Neeraj", 9, false)).toBe("Good morning, Neeraj! It's Leena. Give me a moment to get your session ready.");
    expect(openerFor("", 14, false)).toBe("Good afternoon! It's Leena. Give me a moment to get your session ready.");
  });
});
