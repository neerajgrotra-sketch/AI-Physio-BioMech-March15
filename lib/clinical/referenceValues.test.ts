import { describe, expect, it } from "vitest";
import {
  ageOn, bandLabel, cs5Norm, cs5Percentile, movementOf, quarterOf, shoulderLine, shoulderNorm, sideOf, SHOULDER_BANDS, SOURCES,
} from "@/lib/clinical/referenceValues";

describe("shoulder norms (Gill 2020)", () => {
  it("finds the band and side", () => {
    const f = shoulderNorm("flexion", "left", "female", 72)!;
    expect(f.band).toBe("70-74");
    expect(f).toMatchObject({ mean: 145.9, sd: 17.9, median: 150, q1: 136, q3: 160 });
    expect(shoulderNorm("flexion", "right", "female", 72)!.median).toBe(150.8);
    expect(shoulderNorm("abduction", "right", "male", 20)!.median).toBe(164);
    expect(shoulderNorm("abduction", "left", "male", 91)!.band).toBe("85+");
  });
  it("averages the sides for both arms", () => {
    expect(shoulderNorm("flexion", null, "male", 62)).toMatchObject({ side: "both", median: 159.8, q1: 147, q3: 169.5 });
  });
  it("has nothing under 20", () => {
    expect(shoulderNorm("flexion", "left", "male", 19)).toBeNull();
    expect(shoulderNorm("flexion", "left", "male", NaN)).toBeNull();
  });
  it("every band is in order (q1 <= median <= q3) and range falls with age overall", () => {
    for (const mv of ["flexion", "abduction"] as const) for (const sex of ["female", "male"] as const) for (const side of ["left", "right"] as const) {
      for (const a of SHOULDER_BANDS) {
        const r = shoulderNorm(mv, side, sex, a)!;
        expect(r.q1).toBeLessThanOrEqual(r.median);
        expect(r.median).toBeLessThanOrEqual(r.q3);
        expect(r.q3).toBeLessThanOrEqual(180);
      }
      expect(shoulderNorm(mv, side, sex, 85)!.median).toBeLessThan(shoulderNorm(mv, side, sex, 20)!.median);
    }
  });
  it("carries its source", () => {
    expect(shoulderNorm("flexion", "left", "male", 40)!.source).toBe(SOURCES.gill2020);
    for (const s of Object.values(SOURCES)) for (const k of ["citation", "doi", "url", "licence", "method", "posture", "population", "limitations"] as const) expect(s[k]).toBeTruthy();
  });
});

describe("placing a value", () => {
  const norm = { q1: 136, median: 150, q3: 160 };
  it("names the quarter", () => {
    expect(quarterOf(120, norm)).toBe("lower quarter");
    expect(quarterOf(140, norm)).toBe("below the middle");
    expect(quarterOf(150, norm)).toBe("above the middle");
    expect(quarterOf(160, norm)).toBe("above the middle");
    expect(quarterOf(170, norm)).toBe("upper quarter");
  });
  it("says it in a line", () => {
    expect(shoulderLine(128, shoulderNorm("flexion", "left", "female", 72)!)).toBe("lower quarter for women 70-74 (typical 150°, middle half 136-160°)");
  });
});

describe("templates, ages and bands", () => {
  it("maps slugs", () => {
    expect(movementOf("shoulder_flexion_right")).toBe("flexion");
    expect(movementOf("shoulder_abduction_bilateral")).toBe("abduction");
    expect(movementOf("knee_extension_left")).toBeNull();
    expect(movementOf(null)).toBeNull();
    expect(sideOf("shoulder_flexion_left")).toBe("left");
    expect(sideOf("shoulder_flexion_bilateral")).toBeNull();
  });
  it("works out age on a date", () => {
    expect(ageOn("1950-06-15", new Date(2026, 5, 14))).toBe(75);
    expect(ageOn("1950-06-15", new Date(2026, 5, 15))).toBe(76);
    expect(ageOn("not a date")).toBeNull();
  });
  it("labels bands", () => {
    expect(bandLabel(70, 85)).toBe("70-74");
    expect(bandLabel(85, 85)).toBe("85+");
  });
});

describe("five-repetition chair stand (CS-5 China 2021)", () => {
  it("finds the row", () => {
    expect(cs5Norm("female", 72)).toMatchObject({ band: "70-74", p50: 12.23 });
    expect(cs5Norm("male", 88)!.band).toBe("80+");
    expect(cs5Norm("male", 39)).toBeNull();
  });
  it("reads a percentile (lower time is faster)", () => {
    const r = cs5Norm("female", 72)!;
    expect(cs5Percentile(r.p50, r)).toBe(50);
    expect(cs5Percentile(r.p25, r)).toBe(25);
    expect(cs5Percentile(14, r)).toBe(64);
    expect(cs5Percentile(30, r)).toBe(96);
    expect(cs5Percentile(r.p5 / 2, r)).toBeLessThan(5);
  });
  it("percentiles rise with time in every row", () => {
    for (const sex of ["female", "male"] as const) for (let a = 40; a <= 80; a += 5) {
      const r = cs5Norm(sex, a)!;
      expect([r.p5, r.p25, r.p50, r.p75, r.p95]).toEqual([r.p5, r.p25, r.p50, r.p75, r.p95].sort((x, y) => x - y));
    }
  });
});
