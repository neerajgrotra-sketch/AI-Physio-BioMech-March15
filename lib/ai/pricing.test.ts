import { describe, it, expect } from "vitest";
import { costOf, priceOf, sumUsage, ttsCost, money, tokenCount, FALLBACK_PRICE } from "./pricing";

describe("pricing", () => {
  it("prices Opus and Haiku per million tokens", () => {
    expect(costOf({ model: "claude-opus-5-5", input: 1_000_000 })).toBeCloseTo(4);
    expect(costOf({ model: "claude-opus-5-5", output: 1_000_000 })).toBeCloseTo(20);
    expect(costOf({ model: "claude-haiku-5-5", input: 2000, output: 100 })).toBeCloseTo(0.00025, 8);
  });
  it("prices cache reads and writes", () => {
    expect(costOf({ model: "claude-opus-5-5", cacheRead: 1_000_000 })).toBeCloseTo(0.2);
    expect(costOf({ model: "claude-opus-5-5", cacheWrite: 1_000_000 })).toBeCloseTo(5);
  });
  it("prices an unknown model as Opus", () => {
    expect(priceOf("something-new")).toBe(FALLBACK_PRICE);
    expect(priceOf(undefined)).toBe(FALLBACK_PRICE);
  });
  it("estimates speech from characters: a minute of speech about $0.015", () => {
    expect(ttsCost(900)).toBeCloseTo(0.015);
    expect(costOf({ model: "gpt-4o-mini-tts", chars: 900 })).toBeCloseTo(0.015);
    expect(ttsCost(900, 0.03)).toBeCloseTo(0.03);
  });
  it("sums a session by route", () => {
    const s = sumUsage([
      { route: "coach", input_tokens: 100, output_tokens: 20, cost_usd: 0.001 },
      { route: "coach", input_tokens: 50, output_tokens: 10, cost_usd: "0.0005" },
      { route: "tts", chars: 300, cost_usd: 0.005 },
    ]);
    expect(s.total.calls).toBe(3);
    expect(s.total.input).toBe(150);
    expect(s.byRoute.coach.output).toBe(30);
    expect(s.byRoute.tts.chars).toBe(300);
    expect(s.total.cost).toBeCloseTo(0.0065);
  });
  it("formats money and tokens", () => {
    expect(money(0)).toBe("$0");
    expect(money(0.0042)).toBe("$0.0042");
    expect(money(0.123)).toBe("$0.123");
    expect(money(2.5)).toBe("$2.50");
    expect(tokenCount(950)).toBe("950");
    expect(tokenCount(12345)).toBe("12.3k");
  });
});
