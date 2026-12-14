// ============================================================
// lib/conductor/flow.ts
// ============================================================
// The session flow: ONE picture of where the session is and what is true right now, that every part reads (the
// owner, after run A-F5D18BAB: "is Leena getting any smarter or still if then else?"). Every bug in that run was a part
// holding on to something no longer true: the placement from the last exercise, "seated" for a standing patient, a
// session still "running" after End. Positioning, the rep gate, the walk-away watcher and the voice each kept their own
// copy. Now the transitions (an exercise starts, the hands leave the picture, the session ends) happen here, once, and
// the facts that depend on them are dropped here, once:
//
//   - phase: idle -> greeting -> placing -> running (-> paused) -> ending -> done;
//   - the exercise in progress;
//   - placement: whether the patient is placed, FOR WHICH set-up (`family`), whether this exercise's set-up has been
//     checked on a frame (`checkedFor`), and whether the raised hands left the picture (`handsCut`);
//   - presence.
//
// Everything else is derived from it: may reps count (`repsOpen`), why they are frozen (`freeze`), who may speak
// (`voiceStage`), whether the walk-away watcher runs (`watchesAway`), whether "welcome back" may be said.
// Pure: the screen (SessionRunner, useFramingIntelligence, the rep loop's gate) tells it what happened and asks it what
// follows; flow.test.ts plays whole sessions through it, including every scenario from run A-F5D18BAB.
// ============================================================

import type { VoiceStage } from "@/lib/voice/director";

export type FlowPhase = "idle" | "greeting" | "placing" | "running" | "paused" | "ending" | "done";

export type Placement = {
  /** Placed and holding still (the positioning tracker is locked). */
  locked: boolean;
  /** The set-up the placement was found for (`setupFamily`): another set-up needs placing again. */
  family: string | null;
  /** The exercise whose set-up has been checked on a camera frame (reps wait for it). */
  checkedFor: string | null;
  /** The raised hands went out of the top of the picture: placing again needs room above the head. */
  handsCut: boolean;
};

export type FlowLog = (what: string) => void;

export class SessionFlow {
  private _phase: FlowPhase = "idle";
  private _exercise: string | null = null;
  private _present = true;
  private p: Placement = { locked: false, family: null, checkedFor: null, handsCut: false };

  constructor(private log: FlowLog = () => {}) {}
  setLogger(log: FlowLog) { this.log = log; }

  get phase(): FlowPhase { return this._phase; }
  get exercise(): string | null { return this._exercise; }
  get present(): boolean { return this._present; }
  get placement(): Readonly<Placement> { return this.p; }
  /** Ended or ending: nothing may coach, watch for the patient or count. */
  get over(): boolean { return this._phase === "ending" || this._phase === "done"; }

  // ── Transitions ───────────────────────────────────────────

  /** A new session (or a restart): everything known is forgotten. */
  reset() {
    this._phase = "idle"; this._exercise = null; this._present = true;
    this.p = { locked: false, family: null, checkedFor: null, handsCut: false };
    this.log("reset");
  }

  /** The camera (re)started: the placement and the exercise are forgotten, but the session keeps its phase.
   * v0.53.1 (run A-27B2B914): the camera's start used `reset`, which put a placing session back to idle, so the
   * voice stage was idle and every placement line (too close, the stand question) was dropped. */
  cameraStarted() {
    this._exercise = null; this._present = true;
    this.p = { locked: false, family: null, checkedFor: null, handsCut: false };
    this.log(`camera started (phase ${this._phase} kept)`);
  }

  /** The session's own steps (greeting, placing, running, paused). Never moves a session back out of ending / done. */
  setPhase(next: Exclude<FlowPhase, "ending" | "done">) {
    if (this.over || next === this._phase) return;
    this.log(`phase ${this._phase} -> ${next}`);
    this._phase = next;
  }

  /** End pressed, walked away for good, or the last exercise done: from here it only saves and says goodbye. */
  end(why: string) {
    if (this.over) return;
    this.log(`phase ${this._phase} -> ending (${why})`);
    this._phase = "ending";
  }

  /** All exercises complete (the celebration may still play) or the save is finished. */
  finish(why: string) {
    if (this._phase === "done") return;
    this.log(`phase ${this._phase} -> done (${why})`);
    this._phase = "done";
  }

  /**
   * The next exercise starts. The placement carries over only when it was found for the same set-up (and the hands
   * stayed in the picture); otherwise it is dropped here, at once, before any frame of the new exercise. Either way the
   * new exercise's set-up must still be checked on a frame (`checkSetup`) before reps open.
   */
  startExercise(id: string, family: string): "kept" | "place_again" {
    this._exercise = id;
    this.p.checkedFor = null;
    const keep = this.p.locked && this.p.family === family && !this.p.handsCut;
    if (!keep) {
      if (this.p.locked) this.log(`placement dropped: ${this.p.family} -> ${family} (new set-up)`);
      this.p.locked = false;
      this.p.family = null;
    }
    this.log(`exercise ${id} (${family}): ${keep ? "placement kept" : "place again"}`);
    return keep ? "kept" : "place_again";
  }

  /**
   * The positioning coach's first look at this exercise's set-up on a camera frame. Returns true when the placement
   * no longer holds (another set-up, or facing the wrong way for this one) and the tracker must start over.
   */
  checkSetup(id: string, family: string, facingWrong: boolean): boolean {
    if (this.p.checkedFor === id) return false;
    this._exercise = id;
    this.p.checkedFor = id;
    const same = this.p.locked && this.p.family === family && !facingWrong;
    if (!same) this.p.locked = false;
    this.p.family = family;
    this.log(`set-up checked for ${id}: ${same ? "still placed" : facingWrong ? "facing the wrong way: place again" : "place"}`);
    return !same;
  }

  /** Placement forgotten (positioning starts over: camera off, a full reset). */
  unplace(why: string) {
    if (this.p.locked || this.p.family || this.p.checkedFor) this.log(`placement forgotten (${why})`);
    this.p.locked = false; this.p.family = null; this.p.checkedFor = null;
  }

  /** v0.104.3 (run A-84145236, resumed after a pause): check the placement again from scratch, same set-up. */
  recheck(why: string): boolean {
    if (this._phase !== "running") return false;
    this.p.locked = false;
    this.log(`placement checked again (${why})`);
    return true;
  }

  /** The positioning tracker's verdict, every frame it runs. Placed again after the hands left the picture: cleared. */
  placed(locked: boolean) {
    if (locked && !this.p.locked) this.log("placed");
    if (!locked && this.p.locked) this.log("placement lost");
    this.p.locked = locked;
    if (locked && this.p.handsCut) { this.p.handsCut = false; this.log("placed again with room for the raised arms"); }
  }

  /** The raised hands went out of the top of the picture during a rep. True when it changes something. */
  handsCut(): boolean {
    if (this._phase !== "running" || this.p.handsCut) return false;
    this.p.handsCut = true;
    this.p.locked = false;
    this.log("hands out of the top of the picture: place again, with room above the head");
    return true;
  }

  /** Presence (steadied by PresenceTracker). Returns what changed, for the screen's announcements. */
  seen(present: boolean): "left" | "back" | null {
    if (present === this._present) return null;
    this._present = present;
    return present ? "back" : "left";
  }

  // ── What follows ──────────────────────────────────────────

  /** May the rep counter move for this exercise? Running, the patient here, placed, and THIS exercise's set-up checked. */
  repsOpen(id: string | null): boolean {
    return this._phase === "running" && this._present && this.p.locked && id !== null && this.p.checkedFor === id;
  }

  /** Why reps stand still mid-set (null: they may run). */
  freeze(): null | "away" | "reposition" {
    if (this._phase !== "running") return null;
    if (!this._present) return "away";
    if (!this.p.locked) return "reposition";
    return null;
  }

  /** The walk-away watcher (pause, countdown, save and close) runs only in a live session. */
  watchesAway(): boolean { return this._phase === "running"; }

  /** "Welcome back. Let's carry on." only when there is something to carry on with. */
  mayWelcomeBack(): boolean { return this._phase === "running"; }

  /**
   * Who may speak now (lib/voice/director.ts ALLOWED). `rest`: a rest screen; `reach`: a quick check is on or due.
   */
  voiceStage(o: { rest?: boolean; reach?: boolean } = {}): VoiceStage {
    if (this.over) return "done";
    if (o.rest) return "rest";
    if (this._phase === "idle") return "idle";
    if (this._phase === "greeting") return "greeting";
    if (this._phase === "paused") return "paused";
    if (this._phase !== "running") return "positioning";
    if (!this._present) return "away";
    if (o.reach) return "reach";
    if (!this.p.locked) return "positioning";
    return "exercise";
  }

  /** One line for the debug log's TRACE. */
  trace(): string {
    const p = this.p;
    return `flow=${this._phase}${this._present ? "" : ",away"} placed=${p.locked ? p.family ?? "?" : "no"}` +
      `${p.checkedFor && p.checkedFor === this._exercise ? "" : ",unchecked"}${p.handsCut ? ",handsCut" : ""}`;
  }
}
