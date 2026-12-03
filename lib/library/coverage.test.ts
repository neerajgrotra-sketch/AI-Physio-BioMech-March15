import { describe, expect, it } from "vitest";
import {
  agreement, allowedMoves, buildGrid, cellKey, coverage, gradeCounts, nextToRecord, profilesOf, readinessChecks, rowsFor, rowsOf,
  type Item,
} from "@/lib/library/coverage";

const clean = { reached: true, held: true, faults: [] };

describe("rows", () => {
  it("fit the exercise", () => {
    expect(rowsFor("shoulder_abduction_left")).toContain("in_front");
    expect(rowsFor("shoulder_abduction_left")).toContain("other_arm");
    expect(rowsFor("shoulder_abduction_bilateral")).toContain("one_side");
    expect(rowsFor("shoulder_flexion_right")).not.toContain("in_front");
    expect(rowsFor("knee_extension_left")).not.toContain("one_side");
    expect(rowsFor("standing_side_bend_left")).toEqual(["clean", "too_low", "hold"]);
  });
  it("an attempt is clean, or each of its faults", () => {
    expect(rowsOf(clean)).toEqual(["clean"]);
    expect(rowsOf({ reached: false, held: true, faults: ["bent_elbow"] })).toEqual(["bent_elbow", "too_low"]);
    expect(rowsOf({ reached: true, held: false, faults: [] })).toEqual(["hold"]);
  });
});

describe("profilesOf", () => {
  it("older, limited, hypermobile, else normal", () => {
    expect(profilesOf({ profile: {}, script: "abduction", target: 100, templateTarget: 100 })).toEqual(["normal"]);
    expect(profilesOf({ profile: { age_band: "80+" }, script: null, target: 65, templateTarget: 100 })).toEqual(["older", "limited"]);
    expect(profilesOf({ profile: {}, script: "abduction_limited", target: null, templateTarget: 100 })).toEqual(["limited"]);
    expect(profilesOf({ profile: { condition: "frozen shoulder" }, script: null, target: 100, templateTarget: 100 })).toEqual(["limited"]);
    expect(profilesOf({ profile: { condition: "hypermobility" }, script: null, target: 100, templateTarget: 100 })).toEqual(["hypermobile"]);
    expect(profilesOf({ profile: { age_band: "60-69" }, script: null, target: 90, templateTarget: 100 })).toEqual(["normal"]);
  });
});

describe("the grid", () => {
  const items: Item[] = [
    { recordingId: "r1", subjectId: "a", posture: "seated", profiles: ["normal"], attempts: [clean, clean, { reached: true, held: true, faults: ["in_front"] }] },
    { recordingId: "r2", subjectId: "b", posture: "standing", profiles: ["normal"], attempts: [clean] },
    { recordingId: "r3", subjectId: "b", posture: "seated", profiles: ["older", "limited"], attempts: [clean] },
    { recordingId: "r4", subjectId: "c", posture: "seated", profiles: ["normal"], attempts: [] },
  ];
  const rows = rowsFor("shoulder_abduction_left");
  const cols = ["normal", "older", "limited", "hypermobile"] as const;
  it("counts attempts, recordings and people per cell", () => {
    const g = buildGrid(items, rows, [...cols]);
    expect(g.cells[cellKey("clean", "normal")]).toEqual({ attempts: 3, recordings: 2, people: 2 });
    expect(g.cells[cellKey("in_front", "normal")]).toEqual({ attempts: 1, recordings: 1, people: 1 });
    expect(g.cells[cellKey("clean", "older")].people).toBe(1);
    expect(g.cells[cellKey("clean", "limited")].people).toBe(1);
    expect(g.labelled).toBe(3);
  });
  it("filters by posture", () => {
    const g = buildGrid(items, rows, [...cols], "standing");
    expect(g.cells[cellKey("clean", "normal")]).toEqual({ attempts: 1, recordings: 1, people: 1 });
  });
  it("says what to record next and how much is covered", () => {
    const g = buildGrid(items, rows, [...cols]);
    const next = nextToRecord(g, 2);
    expect(next[0].people).toBe(0);
    expect(next.find((n) => n.row === "clean" && n.col === "normal")).toBeUndefined();
    expect(coverage(g, 2)).toEqual({ met: 1, cells: rows.length * cols.length });
  });
});

describe("agreement", () => {
  it("counts agreement and Cohen's kappa", () => {
    expect(gradeCounts("partial")).toBe(true);
    expect(gradeCounts("attempted")).toBe(false);
    expect(gradeCounts(null)).toBeNull();
    const a = agreement([
      { physioCounts: true, engineCounted: true }, { physioCounts: true, engineCounted: true },
      { physioCounts: false, engineCounted: false }, { physioCounts: false, engineCounted: true },
      { physioCounts: null, engineCounted: true },
    ]);
    expect(a.n).toBe(4);
    expect(a.agree).toBe(3);
    expect(a.kappa).toBeCloseTo(0.5);
  });
});

describe("readiness", () => {
  const good = { scored: { attempts: 40, pass: true }, agreement: { n: 30, agree: 28 }, realUsers: 3 };
  it("checks each step's evidence", () => {
    expect(readinessChecks({ scored: null, agreement: null, realUsers: 0 }).measured.ok).toBe(false);
    expect(readinessChecks({ ...good, scored: { attempts: 10, pass: true } }).measured.why).toMatch(/10 of 20/);
    expect(readinessChecks({ ...good, agreement: { n: 30, agree: 25 } }).physio_agreed.ok).toBe(false);
    expect(readinessChecks(good).ready.ok).toBe(true);
  });
  it("moves up one step only with evidence, back any time", () => {
    expect(allowedMoves("draft", good)).toEqual(["measured"]);
    expect(allowedMoves("measured", good)).toEqual(["draft", "physio_agreed"]);
    expect(allowedMoves("physio_agreed", { ...good, realUsers: 1 })).toEqual(["draft", "measured"]);
    expect(allowedMoves("draft", { ...good, scored: { attempts: 40, pass: false } })).toEqual([]);
    // A later step can't be reached on its own evidence if an earlier one fails.
    expect(allowedMoves("measured", { ...good, scored: { attempts: 5, pass: true } })).toEqual(["draft"]);
  });
});
