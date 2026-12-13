// ============================================================
// lib/conductor/goals/setup.ts
// ============================================================
// The conductor's third goal (docs/LEENA.md S3, PR 3): setting the patient up at the start of the session. Leena looks
// first, asks the stand question if the profile allows it, and waits until the patient is placed where the camera can
// measure. Until v0.81.0 this ran inside useFramingIntelligence's frame callback, which called the voice itself, while
// the ask and its repeats went out through the Playbook's placement ladder. Now one pure goal owns the order and the
// words, and the simulator can play the whole opening:
//
//   look    FirstLook (lib/session/firstLook.ts): nobody in view ("I can't see you yet…"), too close ("move back a bit"),
//           then the posture settles. Without a stand question she says what she saw (`seenLine`).
//   ask     StandInvite (lib/session/standInvite.ts): the ask once the camera has settled ("There you are… please
//           stand up. Or, to stay seated, just raise a hand."), its short repeat every ASK_RETRY_MS while the voice is
//           quiet, "step back" while too close to tell. A raised hand counts only once the ask has been heard: the
//           voice quiet ASK_HEARD_QUIET_MS after at least ASK_HEARD_MIN_MS, or ASK_HEARD_MAX_MS at the latest (v0.45.1).
//   place   the positioning tracker (placeFrame, in the hook) says where to move through the Playbook's placement
//           ladder, as before; the goal waits for it to lock.
//
// The reps are held throughout (`holdReps`). `view` says what the panel and the rep gate show while the look or the
// question holds (null: the tracker's own instruction). Events: `setup_log` lines, and `setup_restart` when placement
// (and holding still) should start over: after she has said what she sees. Tested by setup.test.ts.
// ============================================================

import type { Goal } from "../goal";
import type { CoachLine, CoachMove, MoveEvent } from "../move";
import type { SessionState } from "../state";
import type { PoseFrame } from "@/lib/types/pose";
import type { PositionIssue, TrackedPosition } from "@/lib/positioning/positionCoach";
import type { PrerequisiteFailure } from "@/lib/framing/framingMonitor";
import { FirstLook, LOOK_LINES, seenLine } from "@/lib/session/firstLook";
import { CLOSE_RETRY, LINES as STAND_LINES, StandInvite, type PostureFrame } from "@/lib/session/standInvite";
import { HandRaise } from "@/lib/session/handRaise";
import { DWELL_MS } from "@/lib/session/handTap";

export const SETUP = "setup";
/** The ask's short repeat (it was the placement ladder's 8 s). */
export const ASK_RETRY_MS = 8000;
export const ASK_HEARD_MIN_MS = 1000;
export const ASK_HEARD_QUIET_MS = 600;
export const ASK_HEARD_MAX_MS = 15000;

/** One frame, as the hook sees it. */
export type SetupInput = {
  frame: PoseFrame | null;          // for the raised hand
  seen: boolean;                    // someone clearly in view
  tooClose: boolean;                // tooCloseIn: too close to tell sitting from standing
  posture: PostureFrame;            // the legs' reading, the hips
  tracked: TrackedPosition;         // the positioning tracker, this frame
  want: "seated" | "standing" | "either"; // the set-up's posture (what she says when there is no stand question)
  click: number | null;             // when "stay seated" was clicked on the screen (same clock), its ring then fills
};

export type SetupView = {
  stage: "looking" | "asking" | "placing";
  /** The instruction shown while the look or the question holds; null = the tracker's. */
  issue: PositionIssue | null;
  /** The rep gate's failure while the look or the question holds; null = the tracker's. */
  failure: PrerequisiteFailure | null;
  /** The raised-hand ring, while asking. */
  raise?: { progress: number; label: string };
  /** The click has been used (or no longer counts): the screen forgets it. */
  clickDone: boolean;
};

export class SetupGoal implements Goal {
  readonly id = SETUP;
  readonly priority = 70;
  view: SetupView = { stage: "looking", issue: null, failure: null, clickDone: false };
  private finished = false;
  private hand = new HandRaise(true);
  private askAt: number | null = null;       // when the ask (or "step back") was last said
  private askKey: string | null = null;      // which: stand_choice / stand_close
  private askedAt: number | null = null;     // when the ask was first said (a raised hand counts once it was heard)
  private quietSince: number | null = null;
  private raiseLog = { at: 0, up: 0 };

  constructor(readonly look: FirstLook, readonly invite: StandInvite | null) {}

  step(s: SessionState): CoachMove {
    const move: CoachMove = { holdReps: true };
    const inp = s.setup;
    if (!inp || this.finished) return move;
    const t = s.t;
    const events: MoveEvent[] = [];
    const log = (tag: string, text: string) => events.push({ kind: "setup_log", tag, text });
    let say: CoachLine | undefined;
    const look = this.look, invite = this.invite;
    let lookPending = false;

    // 1. Leena looks first.
    if (look.state !== "done") {
      const st = look.update(t, inp.posture, inp.seen, inp.seen && inp.tooClose);
      if (st.event) log("LOOK", st.event);
      if (st.say) say = { text: st.say.text, source: "position", key: st.say.key, kind: st.say.key };
      lookPending = st.pending;
      if (!lookPending) {
        events.push({ kind: "setup_restart" }); // placement (and holding still) starts after she has said what she sees
        if (invite) invite.settled();           // the ask goes straight away, starting with "There you are."
        else say = { text: seenLine(look.posture, inp.want), source: "system", key: "look_seen", kind: "seen" };
      }
    }

    let issue: PositionIssue | null = null, failure: PrerequisiteFailure | null = null;
    let raise: SetupView["raise"];
    let clickDone = false;
    let standPending = false;
    if (lookPending) {
      issue = look.close
        ? { id: "look_close", say: LOOK_LINES.closePanel, retry: "", arrow: "back" }
        : { id: "looking", say: look.state === "seeing" ? LOOK_LINES.looking : LOOK_LINES.findingYou, retry: "", arrow: null };
      failure = { id: "looking", patientMessage: "", retryMessage: "", clinicalNote: "first look: waiting to see the patient" };
    } else if (invite && invite.state !== "done") {
      // 2. The stand question.
      const asking = invite.state === "asking";
      if (s.voice.busy) this.quietSince = null; else this.quietSince ??= t;
      const a = this.askedAt;
      const heard = asking && a !== null && (t - a >= ASK_HEARD_MAX_MS ||
        (t - a >= ASK_HEARD_MIN_MS && this.quietSince !== null && t - this.quietSince >= ASK_HEARD_QUIET_MS));
      const r = asking ? this.hand.update(t, inp.frame, heard) : { progress: 0, raised: false, up: 0 };
      if (asking && r.up !== this.raiseLog.up && t - this.raiseLog.at > 700) {
        this.raiseLog = { at: t, up: r.up };
        log("STAND", r.up ? `hand up seen (${r.up}), ring ${Math.round(r.progress * 100)}%` : "hands down");
      }
      // A click fills the same ring, and counts only when it is full (v0.23.1).
      const clickP = asking && inp.click !== null ? Math.min(1, Math.max(0, t - inp.click) / DWELL_MS) : 0;
      const pressed = r.raised || clickP >= 1;
      clickDone = !asking || clickP >= 1;
      const st = invite.update(t, inp.posture, inp.seen, pressed, inp.seen && inp.tooClose);
      if (st.event) {
        log("STAND", `${st.event}${invite.choice ? ` (choice: ${invite.choice})` : ""}, posture ${invite.watch.get() ?? "?"}`);
        if (pressed && invite.choice === "seated") log("STAND", r.raised ? "hand raised: staying seated" : "stay seated clicked");
      }
      if (st.wantLook) events.push({ kind: "posture_look" });
      // "system", so the placement's "Perfect" waits for it.
      if (st.say) say = { text: st.say.text, source: "system", key: st.say.key, kind: st.say.key };
      standPending = st.pending;
      if (standPending && invite.state === "waiting") {
        issue = { id: "stand_wait", say: "One moment…", retry: "", arrow: null };
        failure = { id: "stand_wait", patientMessage: "", retryMessage: "", clinicalNote: "stand invite: camera settling" };
      } else if (standPending) {
        raise = { progress: Math.max(r.progress, clickP), label: "Raise a hand to stay seated" };
        const key = invite.close ? "stand_close" : "stand_choice";
        issue = invite.close
          ? { id: "stand_close", say: STAND_LINES.close, retry: CLOSE_RETRY, arrow: "back" }
          : { id: "stand_choice", say: invite.mode === "firm" ? "Please stand up, or raise a hand to stay seated." : "Stand up if you can, or raise a hand to stay seated.", retry: invite.retry, arrow: "stand" };
        failure = invite.close
          ? { id: "stand_close", patientMessage: STAND_LINES.close, retryMessage: CLOSE_RETRY, clinicalNote: "stand invite: too close to see the posture" }
          : { id: "stand_choice", patientMessage: invite.ask, retryMessage: invite.retry, clinicalNote: "stand invite: waiting to stand or for a raised hand" };
        // The ask (or "step back") when it starts or changes; its short repeat while it lasts, when the voice is quiet.
        if (!say) {
          if (key !== this.askKey) {
            say = { text: failure.patientMessage, source: "position", key, kind: key === "stand_close" ? "close" : "ask" };
            if (key === "stand_choice" && this.askedAt === null) { this.askedAt = t; this.quietSince = null; }
            this.askKey = key; this.askAt = t;
          } else if (!s.voice.busy && this.askAt !== null && t - this.askAt >= ASK_RETRY_MS) {
            say = { text: failure.retryMessage ?? failure.patientMessage, source: "position", key, kind: "retry" };
            this.askAt = t;
          }
        }
      }
    } else if (invite && !say) {
      // Answered, still being placed: the invite keeps watching (standing up is praised, and its posture draws the
      // outline), as it does for the rest of the session.
      const st = invite.update(t, inp.posture, inp.seen, false, inp.seen && inp.tooClose);
      if (st.event) log("STAND", `${st.event}${invite.choice ? ` (choice: ${invite.choice})` : ""}, posture ${invite.watch.get() ?? "?"}`);
      if (st.say) say = { text: st.say.text, source: "system", key: st.say.key, kind: st.say.key };
    }
    if (say) move.say = say;
    if (events.length) move.events = events;
    if (look.state === "done" && (!invite || invite.state === "done")) {
      this.view = { stage: "placing", issue: null, failure: null, clickDone: true };
      // 3. Placed: the goal is reached (re-placing later in the session is the tracker's and the ladder's).
      if (inp.tracked.state === "locked") this.finished = true;
    } else {
      this.view = { stage: lookPending ? "looking" : "asking", issue, failure, raise, clickDone };
    }
    return move;
  }

  done(): boolean { return this.finished; }

  outcome(): string {
    const p = this.look.posture ?? "posture unknown";
    const q = this.invite ? `asked to stand: ${this.invite.choice ?? "?"}` : "no stand question";
    return `saw them ${p}, ${q}, placed`;
  }
}
