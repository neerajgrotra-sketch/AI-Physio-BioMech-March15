import { describe, expect, it } from "vitest";
import { closingLine, listWords } from "./closing";

describe("the session's last words (v0.165.1)", () => {
  it("celebrates a session with nothing left undone", () => {
    expect(closingLine({ first: "Sam" })).toBe("And that's your whole session done, Sam! Brilliant work today. Your physio will see how you got on.");
  });
  it("says plainly what couldn't be done, that the physio will look into it, and ends the session", () => {
    const s = closingLine({ first: "Sam", skipped: ["Side Bend Left and Right"] });
    expect(s).toContain("Side Bend Left and Right");
    expect(s).toContain("let's end the session here");
    expect(s).toContain("physio");
    expect(s).not.toContain("Brilliant");
  });
  it("lists several, once each", () => {
    expect(listWords(["A", "B", "A", "C"])).toBe("A, B and C");
    expect(closingLine({ skipped: ["A", "B"] })).toContain("A and B");
  });
});
