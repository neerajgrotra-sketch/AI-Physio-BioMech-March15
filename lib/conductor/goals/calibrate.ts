// ============================================================
// lib/conductor/goals/calibrate.ts
// ============================================================
// The first goal on the conductor: calibrate the arms with the quick check (lib/session/reachCheck.ts does the
// measuring and the steps: explain, show, ask, hold, down). This goal turns each step into a CoachMove and says when
// each line still fits, so the voice drops a line whose moment has passed:
//   - "watch me", "now you", the reminder: only while the patient hasn't lifted yet;
//   - "hold it there": only while the arm is still up;
//   - "and slowly down": only while the arm is still well up (start + 10°);
//   - the explanation, the thanks and "that's all right": always.
// Pure; tested by conductor.test.ts and simulator.test.ts.
// ============================================================

import type { Goal } from "../goal";
import type { CoachLine, CoachMove } from "../move";
import type { SessionState } from "../state";
import type { ReachCheck, ReachLine } from "@/lib/session/reachCheck";

export const CALIBRATE = "calibrate";
/** "And slowly down" fits while the arm is this far above the start line. */
export const DOWN_FITS_ABOVE = 10;

export class CalibrateGoal implements Goal {
  readonly id = CALIBRATE;
  readonly priority = 60;

  constructor(readonly check: ReachCheck) {}

  step(s: SessionState): CoachMove {
    const rc = this.check;
    // A reflex has the floor (the wrong arm): the check waits where it is.
    const text = s.held ? null : rc.update(s.t, s.arm.metric, s.arm.sample, !s.voice.busy);
    const move: CoachMove = { guideLift: rc.guideLift(s.t), caption: this.caption(), holdReps: true };
    if (text && rc.lastLine) move.say = this.line(text, rc.lastLine, rc.urgent);
    return move;
  }

  done(): boolean { return this.check.stage === "done"; }

  outcome(): string {
    const r = this.check.result();
    return r.skipped ? `skipped (${r.skipped})` : `peak ${r.peak?.toFixed(0) ?? "?"}°${r.reached ? ", target reached" : ""}`;
  }

  caption(): string {
    const rc = this.check;
    if (rc.stage === "intro") {
      return rc.introStep === "demo" ? "Calibration · watch me first"
        : rc.introStep === "invite" ? "Your turn · lift and hold"
        : "Calibration · not counted";
    }
    return rc.stage === "up" ? "As high as is comfortable…"
      : rc.stage === "hold" ? "Hold it there · scanning…"
      : rc.stage === "down" ? "And slowly down"
      : "All set";
  }

  private line(text: string, kind: ReachLine, urgent: boolean): CoachLine {
    const rc = this.check;
    const before = () => rc.stage === "intro";
    const up = (s: SessionState) => s.arm.metric !== null && s.arm.metric >= rc.start;
    const wellUp = (s: SessionState) => s.arm.metric !== null && s.arm.metric >= rc.start + DOWN_FITS_ABOVE;
    const validWhile: Record<ReachLine, ((s: SessionState) => boolean) | undefined> = {
      explain: undefined,
      watch: before,
      invite: before,
      remind: before,
      giveup: undefined,
      hold: up,
      down: wellUp,
      done: undefined,
      retry: undefined,
    };
    return {
      text, source: "reach", kind, urgent: urgent || undefined, validWhile: validWhile[kind],
      maxWaitMs: kind === "done" || kind === "giveup" ? 6000 : undefined,
    };
  }
}
