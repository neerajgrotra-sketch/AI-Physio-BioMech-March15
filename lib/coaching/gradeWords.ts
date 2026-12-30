// ============================================================
// lib/coaching/gradeWords.ts — Leena's words for graded reps (docs/GRADED_REPS.md, step 3)
// ============================================================
// Pure. What Leena says when lib/coaching/grade.ts grades a try or moves the live target. The owner, 30 Dec: "coach
// should encourage, but then they should say, oh, that's okay, you know what, great that you're trying … there you go,
// you can do it." No degrees, never "no" for an honest try, and never asking for what the patient is already doing.
// Every line is listed in GRADE_LINES so the natural voice can make them ahead.
// ============================================================

import { ruleFor } from "@/lib/exercises/rulebook";
import type { GradeEvent } from "@/lib/coaching/grade";

/** How the movement's "more" is said: higher (arms, curls, knee raises) or straighter (knees). */
export type GradeMove = "higher" | "straighter";
export const gradeMoveOf = (slug: string | null | undefined): GradeMove => (slug && ruleFor(slug)?.coach === "knee" ? "straighter" : "higher");

export type GradeWordSettings = {
  /** Say that a partial rep counts. */
  tellPartial: boolean;
  /** …at most every this many partial reps (1: every one). */
  tellEvery: number;
  /** Say "There you go!" when a lift goes past the live target, and why the target moved. */
  sayMoves: boolean;
  /** Not-yet tries in a row before Leena reassures (0: never). */
  notYetReassure: number;
};

export const PARTIAL_LINES = ["That one counts.", "That counts too. Well done.", "Good effort, that counts."];
export const NEAR_LINES = ["Nearly there. That counts.", "So close. That one counts."];
export const LOWER_LINES = [
  "That's okay, it's great that you're trying. Let's aim for about here for now.",
  "No problem, you're doing really well. We'll aim for about here.",
];
export const LOWER_HOLD_LINES = ["That's okay. Let's hold it a little shorter for now.", "That's fine. We'll make the hold a little shorter."];
export const beyondLine = (m: GradeMove) => `There you go! ${m === "straighter" ? "Straighter" : "Higher"} than before.`;
export const raiseBeatLine = (m: GradeMove) => `You can do it! Let's keep it ${m === "straighter" ? "that straight" : "up there"}.`;
export const raiseSteadyLine = (m: GradeMove) => `You've got that one. See if you can go a touch ${m === "straighter" ? "straighter" : "higher"}.`;
export const RAISE_HOLD_LINE = "Lovely. Let's hold it a little longer now.";
export const GOAL_LINE = "That's the full movement. Brilliant.";
export const NOT_YET_LINES = [
  "That's okay. Just go as far as is comfortable, and take your time.",
  "No rush. Only as far as feels comfortable.",
];

/** Every line, to make ahead. */
export const GRADE_LINES = [...new Set([
  ...PARTIAL_LINES, ...NEAR_LINES, ...LOWER_LINES, ...LOWER_HOLD_LINES, RAISE_HOLD_LINE, GOAL_LINE, ...NOT_YET_LINES,
  ...(["higher", "straighter"] as GradeMove[]).flatMap((m) => [beyondLine(m), raiseBeatLine(m), raiseSteadyLine(m)]),
])];

/** What to say, and when: "praise" rides on the rep's count (or interrupts mid-lift for "There you go"), "again" waits
 *  for rest and is kept until said. */
export type GradeSay = { text: string; kind: "praise" | "again"; tag: string; midLift?: boolean };

/** Picks Leena's words for one exercise's grade events, keeping count of what she's said. */
export class GradeWords {
  private partials = 0;
  private notYetRun = 0;
  private turn: Record<string, number> = {};

  constructor(private readonly move: GradeMove) {}

  private pick(key: string, list: readonly string[]) {
    const i = this.turn[key] ?? 0;
    this.turn[key] = i + 1;
    return list[i % list.length];
  }

  say(ev: GradeEvent, s: GradeWordSettings): GradeSay | null {
    switch (ev.kind) {
      case "graded": {
        if (ev.grade === "not_yet") {
          this.notYetRun += 1;
          if (s.notYetReassure > 0 && this.notYetRun >= s.notYetReassure) {
            this.notYetRun = 0;
            return { text: this.pick("notyet", NOT_YET_LINES), kind: "again", tag: "grade_notyet" };
          }
          return null;
        }
        if (ev.grade !== "form") this.notYetRun = 0;
        if (ev.grade !== "partial" || !ev.counted || !s.tellPartial) return null;
        this.partials += 1;
        if ((this.partials - 1) % Math.max(1, s.tellEvery) !== 0) return null;
        return { text: ev.near ? this.pick("near", NEAR_LINES) : this.pick("partial", PARTIAL_LINES), kind: "praise", tag: "grade_partial" };
      }
      case "lower":
        if (!s.sayMoves) return null;
        return { text: ev.what === "hold" ? this.pick("lowhold", LOWER_HOLD_LINES) : this.pick("low", LOWER_LINES), kind: "again", tag: "grade_lower" };
      case "raise":
        if (!s.sayMoves) return null;
        if (ev.what === "hold") return { text: RAISE_HOLD_LINE, kind: "again", tag: "grade_raise" };
        if (ev.to >= ev.goal - 0.5) return { text: GOAL_LINE, kind: "praise", tag: "grade_goal" };
        return { text: ev.why === "beat" ? raiseBeatLine(this.move) : raiseSteadyLine(this.move), kind: "again", tag: "grade_raise" };
      case "beyond":
        if (!s.sayMoves) return null;
        return { text: beyondLine(this.move), kind: "praise", tag: "grade_beyond", midLift: true };
    }
  }
}
