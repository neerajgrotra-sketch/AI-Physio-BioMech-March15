// ============================================================
// lib/conductor/goals/reentry.ts — placement lost after the reps are open (docs/OPENING.md step 4, v0.107.0)
// ============================================================
// The owner, after run A-84145236 round 5: "the conductor is not managing the situation properly; Leena is firing
// voice which does not match what the user is doing or needs to do". Once the reps were open, losing placement was
// handled by four parts that spoke on their own: the Playbook's placement ladder (a line for every flicker of the
// problem: too close, tilt up, hold still, nobody, in turn every few hundred ms), the hands-cut line, the stand
// follower ("You're standing now… let me fit the outline", "You've sat down…") and the resume gate ("That's better").
// 29 lines were cut or dropped as they spoke over each other.
//
// This goal is the one owner from the moment placement is lost until the reps open again:
//   - the reps are held throughout;
//   - ONE instruction at a time: a problem becomes the current one only once it has lasted `ISSUE_STEADY_MS` (the
//     first at once); "hold still" is progress, never an instruction; nobody in view only after `NOBODY_MS`;
//   - its line is said when the voice is quiet, never over the last one; the same problem's short repeat after
//     `RETRY_MS` of quiet; a new problem waits for quiet too;
//   - a change of posture (stood up, sat down) is said once, as part of the next instruction, never on its own;
//   - placed again: `RESUME_LINE` once (only if it said something), and the reps open when it has been heard (at the
//     latest `RESUME_MAX_MS`); placement lost again before that goes back to placing.
// Pure; tested in reentry.test.ts through the simulator's clock.
// ============================================================

import type { Goal } from "../goal";
import type { CoachMove, MoveEvent } from "../move";
import type { SessionState } from "../state";
import { RESUME_LINE, RESUME_KEY } from "@/lib/session/resumeGate";

export const REENTRY = "reentry";
export const ISSUE_STEADY_MS = 1200;
export const NOBODY_MS = 1500;
export const RETRY_MS = 8000;
export const RESUME_MAX_MS = 8000;
/** The voice must have been quiet this long before the next instruction (a breath between lines). */
export const QUIET_MS = 500;
export const NOBODY_LINE = "I can't see you. Please come back in front of the camera.";
export const NOBODY_RETRY = "Come back into view when you're ready.";
export const STOOD_PREFIX = "I can see you've stood up, that's fine.";
export const SAT_PREFIX = "I can see you've sat down, that's fine.";

/** Problems that mean "nearly there": never said as an instruction. */
const PROGRESS = new Set(["hold_still", "hold_still_seated", "settling"]);

export type ReentryIssue = { id: string; message: string; retry?: string | null };
export type ReentryInput = {
  /** Placed where the camera can measure this exercise. */
  placed: boolean;
  /** The first thing to fix (null while placed or when nothing is known). */
  issue: ReentryIssue | null;
  /** The patient is in view. */
  seen: boolean;
  posture: "seated" | "standing" | null;
};
export type ReentryWhy = "lost" | "hands_cut" | "resume";

type Phase = "placing" | "resuming" | "done";

export class ReentryGoal implements Goal {
  readonly id = REENTRY;
  readonly priority = 71;
  private phase: Phase = "placing";
  private current: ReentryIssue | null = null;
  private candidate: { issue: ReentryIssue; since: number } | null = null;
  private saidFor: string | null = null;
  private lastText: string | null = null;
  private saidAny = false;
  private lastLineAt = -Infinity;
  private quietSince: number | null = null;
  private unseenSince: number | null = null;
  private posture0: "seated" | "standing" | null | undefined = undefined;
  private postureSaid = false;
  private resumeAt = 0;
  private resumeHeard = false;
  private events: MoveEvent[] = [];
  readonly openedAt: number;

  /** `first`: a line to say at once (the hands-cut line), the problem it stands for. */
  constructor(t: number, readonly why: ReentryWhy, private first?: ReentryIssue) {
    this.openedAt = t;
    // After a pause she has already said she'll check she can still see them: "That's better" closes that.
    if (why === "resume") this.saidAny = true;
    this.log(`placement lost (${why}): reps held, one instruction at a time`);
  }

  get stepNow(): Phase { return this.phase; }
  done(): boolean { return this.phase === "done"; }
  outcome(): string { return `placed again after ${this.why}`; }
  takeEvents(): MoveEvent[] { const e = this.events; this.events = []; return e; }

  private log(text: string) { this.events.push({ kind: "setup_log", tag: "REENTRY", text }); }

  step(s: SessionState): CoachMove {
    const r = s.reentry;
    const t = s.t;
    if (s.voice.busy) this.quietSince = null; else this.quietSince ??= t;
    const quiet = this.quietSince !== null && t - this.quietSince >= QUIET_MS;
    if (!r) return { holdReps: this.phase !== "done", events: this.takeEvents() };
    if (this.posture0 === undefined) this.posture0 = r.posture;

    if (this.phase === "resuming") {
      if (!r.placed) {
        this.phase = "placing";
        this.log("placement lost again before the reps opened: placing");
      } else {
        if (s.voice.busy) this.resumeHeard = true;
        const heard = this.resumeHeard && quiet;
        if (!this.saidAny || heard || t - this.resumeAt >= RESUME_MAX_MS) {
          this.phase = "done";
          this.log(`reps open (${!this.saidAny ? "nothing to say" : heard ? "said" : "time"})`);
          this.events.push({ kind: "reentry_open" });
          return { holdReps: false, events: this.takeEvents() };
        }
        return { holdReps: true, events: this.takeEvents() };
      }
    }

    if (r.placed) {
      this.phase = "resuming";
      this.resumeAt = t;
      this.resumeHeard = false;
      this.candidate = null;
      this.current = null;
      this.saidFor = null;
      this.events.push({ kind: "reentry_placed" });
      this.log(this.saidAny ? "placed again: saying so, then the reps open" : "placed again before anything needed saying");
      if (!this.saidAny) return this.step(s);
      return {
        holdReps: true, events: this.takeEvents(),
        say: { text: RESUME_LINE, source: "system", key: RESUME_KEY, urgent: true, kind: "resume",
          validWhile: (x) => !!x.reentry?.placed },
      };
    }

    // Placing: settle on one problem.
    if (r.seen) this.unseenSince = null; else this.unseenSince ??= t;
    const raw: ReentryIssue | null = !r.seen
      ? (this.unseenSince !== null && t - this.unseenSince >= NOBODY_MS ? { id: "no_person", message: NOBODY_LINE, retry: NOBODY_RETRY } : null)
      : r.issue && !PROGRESS.has(r.issue.id) && r.issue.id !== "no_person" ? r.issue : null;
    if (this.first && !this.current) { this.current = this.first; this.first = undefined; }
    if (raw && raw.id !== this.current?.id) {
      if (!this.candidate || this.candidate.issue.id !== raw.id) this.candidate = { issue: raw, since: t };
      if (!this.current || t - this.candidate.since >= ISSUE_STEADY_MS) {
        this.log(`now: ${raw.id}${this.current ? ` (was ${this.current.id})` : ""}`);
        this.current = raw;
        this.candidate = null;
      }
    } else if (raw) {
      this.candidate = null; // the same problem: its words as first said (the hands-cut line keeps its own)
    }

    let say: CoachMove["say"];
    const c = this.current;
    if (c && (quiet || !this.saidAny)) {
      // A new problem with the same words (the hands-cut line stands for both too close and tilt up) isn't new.
      const fresh = this.saidFor !== c.id && this.lastText !== c.message;
      if (fresh || t - this.lastLineAt >= RETRY_MS) {
        let text = fresh ? c.message : (c.retry || c.message);
        const changed = r.posture && this.posture0 && r.posture !== this.posture0 && !this.postureSaid;
        if (changed) {
          text = `${r.posture === "standing" ? STOOD_PREFIX : SAT_PREFIX} ${text}`;
          this.postureSaid = true;
        }
        const id = c.id;
        say = { text, source: "position", key: `reentry_${id}`, urgent: !this.saidAny, kind: fresh ? "say" : "retry",
          validWhile: (x) => !x.reentry?.placed };
        this.saidFor = id;
        this.lastText = fresh ? c.message : this.lastText;
        this.saidAny = true;
        this.lastLineAt = t;
        this.quietSince = null;
      }
    }
    return { holdReps: true, say, events: this.takeEvents() };
  }
}
