import { describe, expect, it } from "vitest";
import { cleanCommunication, communicationFacts, communicationSummary, hearingTip, needsCare, rateFactor } from "./communication";

describe("communication", () => {
  it("keeps only known values", () => {
    expect(cleanCommunication({ hearing: "hearing_aid", vision: "x", pace: "slow" })).toEqual({ hearing: "hearing_aid", pace: "slow" });
    expect(cleanCommunication(null)).toEqual({});
  });
  it("slows the voice for a slow pace or hearing", () => {
    expect(rateFactor({})).toBe(1);
    expect(rateFactor({ hearing: "good", pace: "normal" })).toBe(1);
    expect(rateFactor({ hearing: "hard_of_hearing" })).toBeLessThan(1);
    expect(rateFactor({ pace: "slow", hearing: "hard_of_hearing" })).toBe(0.85);
  });
  it("tells the AI how to word things", () => {
    expect(communicationFacts({})).toEqual([]);
    const f = communicationFacts({ vision: "low", understanding: "memory" }).join(" ");
    expect(f).toMatch(/describe every movement in words/);
    expect(f).toMatch(/repeat the key instruction/);
    expect(needsCare({ hearing: "good" })).toBe(false);
    expect(needsCare({ vision: "low" })).toBe(true);
  });
  it("gives a volume tip only for the hard of hearing", () => {
    expect(hearingTip({ hearing: "hearing_aid" })).toMatch(/volume/);
    expect(hearingTip({ hearing: "good" })).toBeNull();
  });
  it("sums it up for the physio", () => {
    expect(communicationSummary({ hearing: "hard_of_hearing", pace: "slow" })).toBe("Hard of hearing; Needs a slower pace");
    expect(communicationSummary({})).toBeNull();
  });
});
