// ============================================================
// lib/conductor/goals/opening.ts — the opening, one owner (docs/OPENING.md step 2)
// ============================================================
// The owner, after runs A-22AEC991 and A-84145236: "we cannot even execute a simple exercise properly … we need to
// move forward from here and actually fix the calibration." Every fault in those runs was two parts of the opening
// speaking or holding the reps on their own: "Perfect" over "move back", reps opening while she still asked them to
// move, a chair remark after the calibration, coaching straight after a resume.
//
// This goal owns the session from the camera starting until the reps open, and again on a re-entry (placed again
// after a pause, the arm lost, a long time away). It is the only thing that speaks in that time; safety goals (the
// fall check, the stop signal) stay above it. Steps, each ending before the next begins:
//
//   find / place  the set-up goal (SetupGoal: FitCoach's one instruction at a time, the tracker's lock)
//   confirm       one line once placed ("Perfect…", or on a re-entry "That's better…"), only once no instruction is
//                 still being said, and only while still placed
//   talk          anything reported about the set-up (her look's safety line…), once each, before the calibration;
//                 reported later, it is dropped (the calibration's own pictures are never said)
//   calibrate     each quick check in turn (CalibrateGoal over ReachCheck, its rules unchanged); out of place meanwhile:
//                 back to place, the check's clocks stopped (ReachCheck.pause), then on where it was
//   intro         the exercise intro, once (not on a re-entry), waited for at most INTRO_WAIT_MS
//   open          the reps open once the voice is quiet. Done.
//
// Placement lost at any step before open sends it back to place (and the confirm line becomes the re-entry one).
// Every line says which step it belongs to (`validWhile`), so one held up behind other speech is dropped, not said
// late. Pure: the screen gives SessionState.setup and SessionState.opening; tested by opening.test.ts and, over real
// recordings, lib/testing/openingSession.test.ts.
// ============================================================

import type { Goal } from "../goal";
import type { CoachLine, CoachMove, MoveEvent } from "../move";
import type { SessionState } from "../state";
import { SetupGoal } from "./setup";
import { CalibrateGoal } from "./calibrate";
import type { ReachCheck } from "@/lib/session/reachCheck";
import type { StandInvite } from "@/lib/session/standInvite";
import { RESUME_LINE } from "@/lib/session/resumeGate";

export const OPENING = "opening";
export type OpeningStep = "find" | "place" | "confirm" | "talk" | "calibrate" | "intro" | "open";

export const PLACED_LINE = "Perfect, I can see you clearly.";
export { RESUME_LINE };
/** The intro (written by the AI) not ready this long after the calibration: carry on without it. */
export const INTRO_WAIT_MS = 8000;
/** A placement lost for less than this (one bad frame from the tracker) doesn't send the opening back. */
export const LOST_STEADY_MS = 300;

/** What the screen gives the opening each frame, beside SessionState.setup (placement). */
export type OpeningInput = {
  /** The exercise intro once written (null: none to say). Undefined: still being written. */
  intro?: string | null;
};

export type OpeningOptions = {
  /** The stand offer (the profile allows standing); null: none. */
  invite?: StandInvite | null;
  /** The stand offer was already made (the set-up plan's spoken line). */
  offered?: boolean;
  /** A re-entry: start at place, say RESUME_LINE when placed, don't introduce the exercise again. */
  reentry?: boolean;
  /** The quick checks still to run, in order (each called once its turn comes; null: none left). */
  nextCheck?: (t: number) => ReachCheck | null;
  /** Whether the exercise is introduced (false on a re-entry, or with no intro). Default: not on a re-entry. */
  intro?: boolean;
};

export class OpeningGoal implements Goal {
  readonly id = OPENING;
  readonly priority = 72; // above the set-up (70) and the scan; under safety (stop 90, fall 95)
  step_: OpeningStep = "find";
  private setup: SetupGoal;
  private calib: CalibrateGoal | null = null;
  private talkQueue: { text: string; kind: string }[] = [];
  private finished = false;
  private reentered: boolean;
  private lostSince: number | null = null;
  private lostAt: number | null = null; // when the calibration was interrupted (for ReachCheck.pause)
  private stepAt = 0;
  private introSaid = false;
  /** When the last check ended (its closing line still to be said); 0: not closing. */
  private closing = 0;
  private confirmSaid = false;
  private log: MoveEvent[] = [];
  readonly timeline: { t: number; step: OpeningStep }[] = [];

  constructor(readonly o: OpeningOptions = {}) {
    this.reentered = !!o.reentry;
    this.setup = new SetupGoal(o.reentry ? null : o.invite ?? null, { offered: o.offered || o.reentry });
  }

  get stepNow(): OpeningStep { return this.step_; }
  /** The set-up goal's view (the panel's instruction, the outline). */
  get setupView() { return this.setup.view; }
  /** The calibration in progress, for the screen (its caption, Leena's arm). */
  get calibration(): CalibrateGoal | null { return this.calib; }

  /**
   * Something about the set-up to say (her look's safety line, a stand remark): said once in the talk slot, before
   * the calibration. Reported once the calibration has started, it is not said (logged). Returns whether it was kept.
   */
  report(text: string, kind = "report"): boolean {
    const late = this.step_ === "calibrate" || this.step_ === "intro" || this.step_ === "open";
    if (late || this.finished) { this.note(`not said (${this.step_}): ${kind} "${text}"`); return false; }
    if (!this.talkQueue.some((x) => x.text === text)) this.talkQueue.push({ text, kind });
    return true;
  }

  private note(text: string) { this.log.push({ kind: "setup_log", tag: "OPENING", text }); }

  private go(step: OpeningStep, t: number) {
    if (step === this.step_) return;
    this.note(`${this.step_} -> ${step}`);
    this.step_ = step;
    this.stepAt = t;
    this.timeline.push({ t, step });
  }

  /** The line belongs to this step: dropped if the opening has moved on before it starts. */
  private line(text: string, step: OpeningStep, o: Partial<CoachLine> = {}): CoachLine {
    return { text, source: "system", kind: step, ...o, validWhile: (s) => this.step_ === step && (o.validWhile?.(s) ?? true) };
  }

  step(s: SessionState): CoachMove {
    const t = s.t;
    if (!this.timeline.length) this.timeline.push({ t, step: this.step_ });
    this.log = [];
    const move: CoachMove = { holdReps: true };
    if (this.finished) { move.holdReps = false; return move; }
    const inp = s.setup;
    const quiet = !s.voice.busy;
    const locked = inp?.tracked.state === "locked";

    // Placement lost (steady) at any step after place: back to place.
    if (["confirm", "talk", "calibrate", "intro"].includes(this.step_)) {
      if (inp && !locked) this.lostSince ??= t; else this.lostSince = null;
      if (this.lostSince !== null && t - this.lostSince >= LOST_STEADY_MS) {
        this.note(`placement lost in ${this.step_} (${inp?.tracked.issue?.id ?? "?"}): placing again`);
        if (this.step_ === "calibrate") this.lostAt = this.lostSince;
        this.reentered = true;
        this.confirmSaid = false;
        this.setup = new SetupGoal(null, { offered: true });
        this.lostSince = null;
        this.go("place", t);
      }
    }

    switch (this.step_) {
      case "find": case "place": {
        const m = this.setup.step(s);
        if (m.events) this.log.push(...m.events);
        if (m.say) move.say = { ...m.say, validWhile: () => this.step_ === "find" || this.step_ === "place" };
        if (inp?.seen && this.step_ === "find") this.go("place", t);
        else if (inp && !inp.seen && this.step_ === "place" && !this.setup.done()) this.go("find", t);
        if (this.setup.done()) {
          // The set-up's own last line (the stand offer at placement) goes to the talk slot, after the confirmation.
          if (move.say && move.say.source === "system") { this.report(move.say.text, move.say.kind ?? "setup"); delete move.say; }
          this.go("confirm", t);
        }
        break;
      }
      case "confirm": {
        // Only once nothing is being said (no instruction still playing), and only while still placed.
        if (!this.confirmSaid && quiet) {
          this.confirmSaid = true;
          move.say = this.line(this.reentered ? RESUME_LINE : PLACED_LINE, "confirm",
            { key: this.reentered ? "opening_resume" : "opening_placed", validWhile: (st) => st.setup?.tracked.state === "locked" });
        } else if (this.confirmSaid && quiet && t > this.stepAt) {
          this.go("talk", t);
        }
        break;
      }
      case "talk": {
        if (!quiet) break;
        const next = this.talkQueue.shift();
        if (next) { move.say = this.line(next.text, "talk", { kind: next.kind }); break; }
        // Back from an interrupted calibration: carry on with that check where it was.
        if (this.calib && this.lostAt !== null) {
          this.calib.check.pause(t - this.lostAt);
          this.note(`calibration carries on (paused ${((t - this.lostAt) / 1000).toFixed(1)} s)`);
          this.lostAt = null;
          this.go("calibrate", t);
          break;
        }
        if (!this.calib) this.calib = this.nextCalib(t);
        this.go(this.calib ? "calibrate" : "intro", t);
        break;
      }
      case "calibrate": {
        // The last check ended: its closing line is said before the opening moves on (never dropped).
        if (this.closing) {
          if (quiet && t > this.closing) { this.closing = 0; this.go("intro", t); }
          break;
        }
        const c = this.calib!;
        const m = c.step(s);
        move.guideLift = m.guideLift;
        move.caption = m.caption;
        if (m.say) {
          const own = m.say.validWhile;
          move.say = { ...m.say, validWhile: (st) => this.step_ === "calibrate" && (own?.(st) ?? true) };
        }
        if (c.done()) {
          this.note(`calibration: ${c.outcome()}`);
          this.calib = this.nextCalib(t);
          if (!this.calib) this.closing = t;
        }
        break;
      }
      case "intro": {
        const due = this.o.intro ?? !this.o.reentry;
        if (due && !this.introSaid) {
          const text = s.opening?.intro;
          if (text && quiet) {
            this.introSaid = true;
            move.say = { text, source: "intro", kind: "intro", validWhile: () => this.step_ === "intro" };
            break;
          }
          if (text === null || t - this.stepAt >= INTRO_WAIT_MS) {
            this.introSaid = true;
            this.note(text === null ? "no intro to say" : "intro not ready in time: carrying on without it");
          }
          break;
        }
        // The reps open only once nothing is being said.
        if (quiet && t > this.stepAt) {
          this.go("open", t);
          this.finished = true;
          move.holdReps = false;
          this.note(`reps open`);
        }
        break;
      }
    }
    if (this.log.length) move.events = [...(move.events ?? []), ...this.log];
    return move;
  }

  private nextCalib(t: number): CalibrateGoal | null {
    const c = this.o.nextCheck?.(t) ?? null;
    if (c) this.note("calibration starts");
    return c ? new CalibrateGoal(c) : null;
  }

  done(): boolean { return this.finished; }

  outcome(): string {
    return this.timeline.map((x) => `${x.step}@${(x.t / 1000).toFixed(1)}s`).join(" ");
  }
}
