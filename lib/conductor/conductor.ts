// ============================================================
// lib/conductor/conductor.ts
// ============================================================
// The conductor (docs/LEENA.md S3, docs/ARCHITECTURE.md L1): one place that decides what Leena does. Goals are opened
// on it; each frame the highest-priority open goal is in charge and gives one CoachMove. Lines carry the condition
// they were chosen for (`validWhile`), checked again with the latest state as they start playing (`stillValid`), so a
// line held up behind other speech is dropped instead of said at the wrong moment.
//
// First goal: calibration (goals/calibrate.ts). The others (placement, the stand question, the set, the brain's moves)
// move here one at a time, each with simulator tests (simulator.ts). Pure; tested by conductor.test.ts.
// ============================================================

import type { Goal } from "./goal";
import type { CoachLine, CoachMove } from "./move";
import type { SessionState } from "./state";

export type ConductorLog = (what: string) => void;

export class Conductor {
  private goals: Goal[] = [];
  private last: SessionState | null = null;
  private inCharge: string | null = null;

  constructor(private log: ConductorLog = () => {}) {}

  setLogger(log: ConductorLog) { this.log = log; }

  open(goal: Goal) {
    this.goals = this.goals.filter((g) => g.id !== goal.id);
    this.goals.push(goal);
    this.goals.sort((a, b) => b.priority - a.priority);
    this.log(`goal ${goal.id} opened`);
  }

  /** Close every goal (a reset, a new session). */
  clear(why = "cleared") {
    for (const g of this.goals) this.log(`goal ${g.id} closed (${why})`);
    this.goals = [];
    this.inCharge = null;
  }

  has(id: string): boolean { return this.goals.some((g) => g.id === id); }
  get current(): string | null { return this.goals[0]?.id ?? null; }

  /** The latest state seen (what `stillValid` checks against). */
  latest(): SessionState | null { return this.last; }

  /** One frame: the goal in charge gives its move; reached goals close. */
  tick(s: SessionState): CoachMove | null {
    this.last = s;
    const g = this.goals[0];
    if (!g) { this.inCharge = null; return null; }
    if (this.inCharge !== g.id) { this.inCharge = g.id; this.log(`${g.id} in charge`); }
    const move = g.step(s);
    if (g.done()) {
      this.goals = this.goals.filter((x) => x !== g);
      this.log(`goal ${g.id} reached${g.outcome ? `: ${g.outcome()}` : ""}`);
    }
    return move;
  }

  /** For the voice's `stillWanted`: the line still fits the latest state (logged when it doesn't). */
  stillValid(line: CoachLine): () => boolean {
    return () => {
      if (!line.validWhile || !this.last) return true;
      const ok = line.validWhile(this.last);
      if (!ok) this.log(`line no longer fits, dropped: ${line.kind ?? ""} "${line.text}"`);
      return ok;
    };
  }
}
