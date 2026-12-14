import { describe, expect, it } from "vitest";
import { POINT_MS, pointAt, WAVE_MS, blinkAt, captionAt, sentenceAt, mouthAt, openerFor, sentences, waveAt } from "@/lib/coach/leena";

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

import { CHEER_MS, NO_MS, VARIANTS, cheerAt, noAt, variant } from "@/lib/coach/leena";

describe("Leena's gestures (v0.30.0)", () => {
  it("'no, no': hand up and wagging, head shaking, then still", () => {
    expect(noAt(-1).lift).toBe(0);
    const mid = Array.from({ length: 30 }, (_, i) => noAt(400 + i * 30));
    expect(Math.max(...mid.map((m) => m.swing))).toBeGreaterThan(0.8);
    expect(Math.min(...mid.map((m) => m.shake))).toBeLessThan(-0.8);
    expect(noAt(NO_MS)).toEqual({ lift: 0, swing: 0, shake: 0 });
  });
  it("celebration: claps, then jumps with arms up, then done", () => {
    expect(cheerAt(200)?.arms).toBe("clap");
    const claps = Array.from({ length: 50 }, (_, i) => cheerAt(i * 30)!.clap);
    expect(Math.max(...claps)).toBeGreaterThan(0.95);
    expect(Math.min(...claps)).toBeLessThan(0.05);
    expect(cheerAt(1900)?.arms).toBe("up");
    expect(cheerAt(1900)!.hop).toBeGreaterThan(0.5);
    expect(cheerAt(CHEER_MS)).toBeNull();
  });
  it("rotates wordings", () => {
    expect(variant("again", 0)).toBe("And again.");
    expect(variant("again", 1)).not.toBe(variant("again", 0));
    expect(variant("again", VARIANTS.again.length)).toBe("And again.");
  });
});

import { gestureAt, talkEnvelope } from "./leena";
describe("talking hands (v0.32.0)", () => {
  it("rest when she isn't talking, and move between 0 and 1 when she is", () => {
    expect(gestureAt(1234, 0)).toMatchObject({ r: 0, l: 0 });
    for (let t = 0; t < 20000; t += 250) {
      const g = gestureAt(t, 1);
      expect(g.r).toBeGreaterThanOrEqual(0); expect(g.r).toBeLessThanOrEqual(1);
      expect(g.l).toBeGreaterThanOrEqual(0); expect(g.l).toBeLessThanOrEqual(1);
    }
    const rs = Array.from({ length: 40 }, (_, i) => gestureAt(i * 500, 1).r);
    expect(Math.max(...rs) - Math.min(...rs)).toBeGreaterThan(0.3); // it really moves
  });
  it("ease in while sound plays and out after", () => {
    let e = 0;
    for (let i = 0; i < 3; i++) e = talkEnvelope(e, true, 100);
    expect(e).toBeCloseTo(0.75);
    e = talkEnvelope(e, true, 200);
    expect(e).toBe(1);
    e = talkEnvelope(e, false, 400);
    expect(e).toBeCloseTo(0.5);
  });
});

describe("sentenceAt (v0.108.2: the caption follows the audio)", () => {
  const t = "Good evening, Neeraj! It's Leena. Your camera will turn on now.";
  it("gives the sentence at a character of the line", () => {
    expect(sentenceAt(t, 0)).toBe("Good evening, Neeraj!");
    expect(sentenceAt(t, 21)).toBe("Good evening, Neeraj!");
    expect(sentenceAt(t, 23)).toBe("It's Leena.");
    expect(sentenceAt(t, t.length)).toBe("Your camera will turn on now.");
    expect(sentenceAt(t, 9999)).toBe("Your camera will turn on now.");
    expect(sentenceAt("", 5)).toBe("");
  });
});

describe("the coach choice (v0.109.0)", () => {
  it("Shawn is a man with his own name, figure and voice; anything else is Leena", async () => {
    const m = await import("./leena");
    expect(m.setCoach("shawn")).toMatchObject({ name: "Shawn", character: "man", gender: "male" });
    expect(m.COACH_NAME).toBe("Shawn");
    expect(m.openerFor("Sam", 9, true)).toContain("I'm Shawn");
    expect(m.setCoach("nobody").name).toBe("Leena");
    expect(m.COACH_NAME).toBe("Leena");
  });
  it("the guide follows the coach unless the clinic chose a figure", async () => {
    const { guideFigure } = await import("./coachSettings");
    expect(guideFigure({ guideCharacter: "coach", coach: "shawn" })).toBe("man");
    expect(guideFigure({ guideCharacter: "coach", coach: "leena" })).toBe("woman");
    expect(guideFigure({ guideCharacter: "stick", coach: "shawn" })).toBe("stick");
  });
  it("the brain's prompt names the coach", async () => {
    const { brainSystem } = await import("@/lib/brain/tools");
    expect(brainSystem("Shawn")).toMatch(/^You are Shawn,/);
    expect(brainSystem("anyone")).toMatch(/^You are Leena,/);
  });
});
