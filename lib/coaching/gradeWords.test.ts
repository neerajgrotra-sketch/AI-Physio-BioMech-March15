// docs/GRADED_REPS.md step 3: Leena's words for graded reps (lib/coaching/gradeWords.ts).
import { describe, it, expect } from "vitest";
import { GradeWords, gradeMoveOf, GRADE_LINES, LOWER_LINES, PARTIAL_LINES, NEAR_LINES, NOT_YET_LINES, GOAL_LINE, beyondLine, type GradeWordSettings } from "./gradeWords";
import type { GradeEvent } from "./grade";
import { COACH_DEFAULTS, COACH_SETTING_DEFS } from "@/lib/coach/coachSettings";
import { VOICE_ONLY } from "@/lib/testing/previewKeys";

const S: GradeWordSettings = { tellPartial: true, tellEvery: 2, sayMoves: true, notYetReassure: 2 };
const graded = (grade: "full" | "partial" | "not_yet" | "form", o: Partial<Extract<GradeEvent, { kind: "graded" }>> = {}): GradeEvent => ({
  kind: "graded", n: 1, grade, counted: grade === "full" || grade === "partial", converted: grade === "partial", near: false, peak: 80, pct: 70,
  heldMs: 2000, reason: null, target: 100, goal: 100, holdMs: 2000, goalHoldMs: 2000, ...o,
});

describe("Leena's words for graded reps (v0.167.0)", () => {
  it("a partial rep: 'That one counts', on the first and every second after", () => {
    const w = new GradeWords("higher");
    const said = [1, 2, 3, 4, 5].map(() => w.say(graded("partial"), S)?.text ?? null);
    expect(said).toEqual([PARTIAL_LINES[0], null, PARTIAL_LINES[1], null, PARTIAL_LINES[2]]);
    expect(new GradeWords("higher").say(graded("partial", { near: true }), S)).toMatchObject({ text: NEAR_LINES[0], kind: "praise" });
    expect(new GradeWords("higher").say(graded("partial"), { ...S, tellPartial: false })).toBeNull();
    expect(new GradeWords("higher").say(graded("partial", { counted: false }), S)).toBeNull(); // not counting: no "counts"
    expect(new GradeWords("higher").say(graded("full"), S)).toBeNull();                       // the usual praise only
  });

  it("the target drops: reassured and told, at rest, kept until said", () => {
    const s = new GradeWords("higher").say({ kind: "lower", what: "height", from: 100, to: 77, goal: 100, floor: 60 }, S)!;
    expect(s).toMatchObject({ text: LOWER_LINES[0], kind: "again" });
    expect(s.text).toMatch(/great that you're trying/);
    expect(new GradeWords("higher").say({ kind: "lower", what: "hold", from: 2000, to: 1200, goal: 2000, floor: 1200 }, S)!.text).toMatch(/shorter/);
  });

  it("past the target mid-lift: 'There you go!', in the movement's words", () => {
    expect(new GradeWords("higher").say({ kind: "beyond", target: 77, value: 85 }, S)).toMatchObject({ text: "There you go! Higher than before.", midLift: true });
    expect(new GradeWords(gradeMoveOf("knee_extension_left")).say({ kind: "beyond", target: 120, value: 130 }, S)!.text).toBe(beyondLine("straighter"));
    expect(gradeMoveOf("shoulder_flexion_right")).toBe("higher");
  });

  it("the target rises: 'You can do it!'; back at the goal: the full movement", () => {
    const w = new GradeWords("higher");
    expect(w.say({ kind: "raise", what: "height", from: 77, to: 89, goal: 100, why: "beat" }, S)!.text).toMatch(/^You can do it!/);
    expect(w.say({ kind: "raise", what: "height", from: 77, to: 79, goal: 100, why: "steady" }, S)!.text).toMatch(/a touch higher/);
    expect(w.say({ kind: "raise", what: "height", from: 89, to: 100, goal: 100, why: "beat" }, S)).toMatchObject({ text: GOAL_LINE, kind: "praise" });
  });

  it("moves unsaid when switched off", () => {
    const w = new GradeWords("higher"), off = { ...S, sayMoves: false };
    expect(w.say({ kind: "beyond", target: 77, value: 85 }, off)).toBeNull();
    expect(w.say({ kind: "lower", what: "height", from: 100, to: 77, goal: 100, floor: 60 }, off)).toBeNull();
  });

  it("tries under the floor: reassured after two in a row, never 'no'", () => {
    const w = new GradeWords("higher");
    expect(w.say(graded("not_yet"), S)).toBeNull();
    expect(w.say(graded("not_yet"), S)).toMatchObject({ text: NOT_YET_LINES[0], kind: "again" });
    expect(w.say(graded("not_yet"), S)).toBeNull();
    w.say(graded("partial"), S); // a counted try in between starts the count again
    expect(w.say(graded("not_yet"), S)).toBeNull();
    expect(new GradeWords("higher").say(graded("not_yet"), { ...S, notYetReassure: 0 })).toBeNull();
    for (const t of GRADE_LINES) expect(t).not.toMatch(/\bno\b(?!\s+(rush|problem))/i);
  });

  it("settings: in the Coach Lab, voice only (Try on recordings can't show them)", () => {
    for (const k of ["gradeTellPartial", "gradeTellEvery", "gradeSayMoves", "gradeNotYetReassure"] as const) {
      expect(COACH_SETTING_DEFS.some((d) => d.key === k)).toBe(true);
      expect(VOICE_ONLY).toContain(k);
    }
    expect(COACH_DEFAULTS).toMatchObject({ gradeTellPartial: true, gradeTellEvery: 2, gradeSayMoves: true, gradeNotYetReassure: 2 });
  });
});
