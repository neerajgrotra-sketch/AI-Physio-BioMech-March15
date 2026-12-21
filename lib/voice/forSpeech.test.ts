import { describe, expect, it } from "vitest";
import { speechChunks } from "./forSpeech";

describe("speechChunks (v0.118.0, run A-22AEC991: the browser voice went quiet on a long greeting)", () => {
  it("a short line stays whole", () => {
    expect(speechChunks("Keep your arm straight.")).toEqual(["Keep your arm straight."]);
  });
  it("a long line is split at sentences, each short enough, nothing lost", () => {
    const t = "Three days in a row now, and your left arm's been lifting higher and higher, love that! Today it's raises up front and out to the side, each arm on its own and then both together. Your camera will turn on now. Sit where I can see you from your head to your hips.";
    const c = speechChunks(t);
    expect(c.length).toBeGreaterThan(1);
    expect(c.every((x) => x.length <= 160)).toBe(true);
    expect(c.join(" ").replace(/\s+/g, " ")).toBe(t);
  });
  it("one very long sentence is split at a comma", () => {
    const t = `${"a gentle lift, ".repeat(20)}done.`;
    const c = speechChunks(t);
    expect(c.every((x) => x.length <= 160)).toBe(true);
    expect(c.join(" ").replace(/\s+/g, " ")).toBe(t);
  });
});

describe("v0.140.0: never split at a decimal point", () => {
  it("2.5 metres stays in one piece", () => {
    const parts = speechChunks("Sit facing the screen, about 2.5 metres back. Keep your head in the picture.", 60);
    expect(parts.some((p) => p.includes("2.5 metres"))).toBe(true);
  });
});
