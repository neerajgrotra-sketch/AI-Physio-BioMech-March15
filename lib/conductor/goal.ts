// ============================================================
// lib/conductor/goal.ts
// ============================================================
// A goal: something the session is trying to achieve ("calibrate the arms", later "place the patient", "do the
// set"). Goals, not scripts: each frame the goal in charge looks at the session state and says what to do next, so
// the words follow what the patient is actually doing rather than a timeline.
// ============================================================

import type { CoachMove } from "./move";
import type { SessionState } from "./state";

export interface Goal {
  readonly id: string;
  /** Higher wins when several goals are open. */
  readonly priority: number;
  /** One frame: what to do now (null: nothing new, keep going). */
  step(s: SessionState): CoachMove | null;
  /** Reached (or given up): the conductor closes it. */
  done(): boolean;
  /** What it achieved, for the log. */
  outcome?(): string;
}
