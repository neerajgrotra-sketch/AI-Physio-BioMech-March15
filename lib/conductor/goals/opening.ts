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
/** v0.117.0: "That's better…" this long after being placed again is too late to say. */
export const RESUME_LATE_MS = 3000;

/** What the screen gives the opening each frame, beside SessionState.setup (placement). */
export type OpeningInput = {
  /** The exercise intro once written (null: none to say). Undefined: still being written. */
  intro?: string | null;
  /** `external` mode (the live session, step 3): placed (the flow's placement locked). */
  placed?: boolean;
  /** `external` mode: a quick check or the station's scan is due or running (the screen runs them). */
  calibrating?: boolean;
  /** v0.140.0: the set-up check runs (or is due) for this position: it says how well she can see them, so the
   *  opening's "Perfect, I can see you clearly." is left out (run A-C6F01AAD: said, then "Let me check I can see you"). */
  setupCheck?: boolean;
  /** `external` mode: the exercise intro is being said now (v0.109.1, with `openWithIntro`). */
  introSaying?: boolean;
  /** `external` mode: the patient has started the exercise's movement (the measured joint past the start line, steady). */
  started?: boolean;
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
  /**
   * Step 3 (the live session): placement, the calibration and the intro's words are the screen's (its placement voice,
   * ReachCheck / the scan goal, useCoachingBrain); this goal decides the order. Find / place say nothing and end when
   * `opening.placed`; calibrate waits while `opening.calibrating`; intro asks for the intro (event `opening_intro`) and
   * waits for the voice to settle (`INTRO_SETTLE_MS` quiet, at most `INTRO_MAX_MS`).
   */
  external?: boolean;
  /** Say the confirmation when placed (default true; false for a later exercise kept in the same place). */
  confirm?: boolean;
  /**
   * v0.109.1 (run A-AF4BADA2, the owner: "as the new exercise starts, they have to wait for Leena to deliver the full
   * voice script before they can start"): external mode, the reps open the moment the intro starts being said, not
   * once it has ended (each exercise held them 17-30 s; a lift during the intro counted for nothing). The screen cuts
   * the intro when the patient starts the movement.
   */
  openWithIntro?: boolean;
  /**
   * v0.141.0 (the owner's rule, v0.140.0: every exercise is announced before it starts; the whole-start replay found
   * 41 of 96 starts where the patient was already moving, and the intro was skipped): a patient who starts early
   * still hears the announcement. The intro is asked for (if it has not been) as the reps open.
   */
  announce?: boolean;
};

/** External intro: quiet this long (after at least INTRO_MIN_MS) = the intro has been said. */
export const INTRO_SETTLE_MS = 600;
/** v0.141.0: a patient who starts early waits at most this long for the announcement to start before the reps open. */
export const ANNOUNCE_WAIT_MS = 4000;
export const INTRO_MIN_MS = 1200;
export const INTRO_MAX_MS = 25000;
/** External calibration: after it, the voice quiet this long before the intro (its closing line said). */
export const CLOSE_SETTLE_MS = 600;
export const CLOSE_MAX_MS = 20000;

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
  /** External mode: since when the voice has been quiet (null: speaking). */
  private quietSince: number | null = null;
  private introAsked = false;
  /** v0.141.0: the intro has been heard (started being said), and when an early start was first seen. */
  private introHeard = false;
  private earlyAt: number | null = null;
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
    const ext = !!this.o.external;
    if (s.opening?.introSaying) this.introHeard = true;
    const quiet = !s.voice.busy;
    if (quiet) this.quietSince ??= t; else this.quietSince = null;
    const quietFor = this.quietSince === null ? 0 : t - this.quietSince;
    const locked = ext ? !!s.opening?.placed : inp?.tracked.state === "locked";

    // Placement lost (steady) at any step after place: back to place.
    if (["confirm", "talk", "calibrate", "intro"].includes(this.step_)) {
      if ((ext || inp) && !locked) this.lostSince ??= t; else this.lostSince = null;
      if (this.lostSince !== null && t - this.lostSince >= LOST_STEADY_MS) {
        this.note(`placement lost in ${this.step_}${ext ? "" : ` (${inp?.tracked.issue?.id ?? "?"})`}: placing again`);
        if (this.step_ === "calibrate" && !ext) this.lostAt = this.lostSince;
        this.reentered = true;
        this.confirmSaid = false;
        this.setup = new SetupGoal(null, { offered: true });
        this.lostSince = null;
        this.go("place", t);
      }
    }

    // External placement: the screen's own placement voice speaks; this only waits for it.
    if (ext && (this.step_ === "find" || this.step_ === "place")) {
      if (locked) this.go(this.reentered || this.o.confirm !== false ? "confirm" : "talk", t);
      else if (this.step_ === "find") this.go("place", t);
    }

    // v0.109.1: with `openWithIntro`, a patient who starts the movement once placed (after any calibration) needn't
    // wait for the wrap-up or the intro: the reps open now, and the screen stops what is still being said.
    if (ext && this.o.openWithIntro && s.opening?.started && !s.opening?.calibrating
      && (this.step_ === "talk" || this.step_ === "intro")) {
      // v0.141.0: with `announce`, the reps wait for the announcement to start being heard (at most ANNOUNCE_WAIT_MS):
      // the words still going stop, the intro is asked for now, and the intro step opens the reps as it is said.
      if (this.o.announce && (this.o.intro ?? !this.o.reentry) && !this.introHeard) {
        if (this.earlyAt === null) {
          this.earlyAt = t;
          this.log.push({ kind: "opening_started" });
          this.note("the patient started early: the reps open once the exercise is announced");
          if (this.step_ === "talk") this.go("intro", t);
        }
        if (t - this.earlyAt < ANNOUNCE_WAIT_MS) {
          // fall through to the intro step (it asks for the intro and opens the reps as it is said)
        } else {
          this.finish(t, "reps open: the patient started, the announcement did not start in time");
          move.holdReps = false;
          move.events = [...this.log];
          return move;
        }
      } else {
      this.log.push({ kind: "opening_started" });
      this.finish(t, "reps open: the patient started the movement");
      move.holdReps = false;
      move.events = [...this.log];
      return move;
      }
    }

    switch (ext && (this.step_ === "find" || this.step_ === "place") ? "_" : this.step_) {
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
        // v0.117.0 (run A-22AEC991): placed again mid-calibration, "That's better. Carry on when you're ready." waited
        // behind the check's lines and came 8 s late, after "Keep your arms still", twice. Late, it is left unsaid.
        if (!this.confirmSaid && this.reentered && t - this.stepAt > RESUME_LATE_MS) {
          this.confirmSaid = true;
          this.note(`not said (late, ${((t - this.stepAt) / 1000).toFixed(1)} s after placed): "${RESUME_LINE}"`);
        }
        if (!this.confirmSaid && !this.reentered && s.opening?.setupCheck) {
          this.confirmSaid = true;
          this.note(`not said (the set-up check says it): "${PLACED_LINE}"`);
        }
        if (!this.confirmSaid && quiet) {
          this.confirmSaid = true;
          move.say = this.line(this.reentered ? RESUME_LINE : PLACED_LINE, "confirm",
            { key: this.reentered ? "opening_resume" : "opening_placed",
              validWhile: (st) => (ext ? !!st.opening?.placed : st.setup?.tracked.state === "locked") });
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
        if (ext) { this.go(s.opening?.calibrating ? "calibrate" : "intro", t); break; }
        if (!this.calib) this.calib = this.nextCalib(t);
        this.go(this.calib ? "calibrate" : "intro", t);
        break;
      }
      case "calibrate": {
        // External: the screen runs the check (or the scan); once it ends, its closing line is said, then the intro.
        if (ext) {
          if (s.opening?.calibrating) { this.closing = 0; break; }
          this.closing ||= t;
          if ((quietFor >= CLOSE_SETTLE_MS && t - this.closing >= CLOSE_SETTLE_MS) || t - this.closing >= CLOSE_MAX_MS) {
            this.note("calibration ended");
            this.closing = 0;
            this.go("intro", t);
          }
          break;
        }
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
        if (ext) {
          // A check (or scan) became due after all (the baseline was still being taken): it comes first.
          if (s.opening?.calibrating) { this.go("calibrate", t); break; }
          if (due && !this.introAsked) {
            this.introAsked = true;
            this.log.push({ kind: "opening_intro" });
            this.note("exercise intro asked for");
            break;
          }
          const waited = t - this.stepAt;
          if (due && this.o.openWithIntro && s.opening?.introSaying) {
            this.finish(t, "reps open with the intro (the patient may start while it is said)");
            move.holdReps = false;
            break;
          }
          const settled = !due || (quietFor >= INTRO_SETTLE_MS && waited >= INTRO_MIN_MS);
          if ((settled && quiet) || waited >= INTRO_MAX_MS) this.finish(t, waited >= INTRO_MAX_MS ? "reps open (the intro took too long)" : "reps open");
          if (this.finished) move.holdReps = false;
          break;
        }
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

  private finish(t: number, why: string) {
    this.go("open", t);
    this.finished = true;
    this.note(why);
    this.log.push({ kind: "opening_open" });
  }

  /** The start's time limit ran out (lib/conductor/startBudget.ts): the reps open now, whatever is left. */
  openNow(t: number, why: string) {
    if (this.finished) return;
    this.log = [];
    this.finish(t, `reps open: ${why}`);
  }

  /** The log lines and events from the last call (for `openNow`, which has no move). */
  takeEvents(): MoveEvent[] { const l = this.log; this.log = []; return l; }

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
