import { describe, expect, it } from "vitest";
import { holdWords, isGoodRep, numberWord, repCountLine, repWordsLine } from "./repCount";

// docs/SESSION_SPEC.md, decisions: the number every rep, praise every 2 or 3 reps or after a really good one, "two more"
// and "last one" near the end, never more than three words.
const set = (target: number, good: number[] = []) =>
  Array.from({ length: target }, (_, i) => repCountLine({ n: i + 1, target, good: good.includes(i + 1) }));

describe("the rep count (v0.144.0)", () => {
  it("six reps: the number each time, praise now and then, two more, last one, well done", () => {
    expect(set(6)).toEqual(["One.", "Good, two.", "Three.", "Four, two more.", "Five, last one.", "Six, well done."]);
  });

  it("ten reps: praise every 2 or 3 reps, never two in a row", () => {
    const lines = set(10);
    expect(lines).toEqual(["One.", "Good, two.", "Three.", "Lovely, four.", "Five.", "Six.", "Nice, seven.", "Eight, two more.",
      "Nine, last one.", "Ten, well done."]);
    const praised = lines.map((l, i) => (/^(Good|Lovely|Nice|Great),/.test(l) ? i + 1 : 0)).filter(Boolean);
    for (let k = 1; k < praised.length; k++) expect(praised[k] - praised[k - 1]).toBeGreaterThanOrEqual(2);
  });

  it("a really good rep is praised, whatever the rhythm; the end of the set keeps its words", () => {
    expect(repCountLine({ n: 3, target: 10, good: true })).toBe("Great, three.");
    expect(repCountLine({ n: 9, target: 10, good: true })).toBe("Nine, last one.");
  });

  it("short sets: no 'two more' under four reps, and one rep is just well done", () => {
    expect(set(1)).toEqual(["One, well done."]);
    expect(set(2)).toEqual(["One, last one.", "Two, well done."]);
    expect(set(3)).toEqual(["One.", "Two, last one.", "Three, well done."]);
  });

  it("never more than three words, for any set up to 30 reps", () => {
    for (let target = 1; target <= 30; target++) {
      for (const line of [...set(target), ...set(target, Array.from({ length: target }, (_, i) => i + 1))]) {
        expect(line.replace(/[.,]/g, "").split(/\s+/).length, line).toBeLessThanOrEqual(3);
      }
    }
    expect(numberWord(21)).toBe("21");
  });

  it("a good rep is clearly past every earlier one, in the exercise's direction", () => {
    expect(isGoodRep(100, [90, 94], true)).toBe(true);
    expect(isGoodRep(97, [90, 94], true)).toBe(false);
    expect(isGoodRep(100, [], true)).toBe(false);
    expect(isGoodRep(20, [30, 28], false)).toBe(true);
    expect(isGoodRep(null, [30], true)).toBe(false);
  });

  describe("v0.147.0: no numbers (the default)", () => {
    const words = (target: number, held: boolean) =>
      Array.from({ length: target }, (_, i) => repCountLine({ n: i + 1, target, numbers: false, held }));
    it("a rep with a hold: one word as it ends, the last one well done", () => {
      expect(words(6, true)).toEqual(["Down.", "Down.", "Down.", "Down.", "Down.", "Down. Well done."]);
    });
    it("the hold's own words carry the praise and the last one, in a 3 s hold", () => {
      expect([1, 2, 3, 4, 5, 6].map((n) => holdWords(n, 6, 3000))).toEqual(["Hold.", "Good, hold.", "Hold.", "Lovely, hold.", "Hold.", "Last one, hold."]);
      expect([1, 2, 6].map((n) => holdWords(n, 6, 2000))).toEqual(["Hold.", "Hold.", "Hold."]);
    });
    it("no hold: silent unless there is something to say", () => {
      expect(words(6, false)).toEqual(["", "Good.", "", "Lovely.", "Last one.", "Well done."]);
      expect(repWordsLine({ n: 3, target: 10, good: true })).toBe("Great.");
    });
    it("never a number", () => {
      for (const l of [...words(20, true), ...words(20, false), ...Array.from({ length: 20 }, (_, i) => holdWords(i + 1, 20, 3000))])
        expect(l.replace(/Last one/, "")).not.toMatch(/\d|\b(one|two|three|four|five|six|seven|eight|nine|ten)\b/i);
    });
  });
});
