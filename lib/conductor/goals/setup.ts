// ============================================================
// lib/conductor/goals/setup.ts — the session's opening: ready when the camera can measure (v0.97.0)
// ============================================================
// Run A-635414C9 (the owner: "the user was trying to move back. They moved back enough that they could easily execute
// the right arm raise exercise, but … you kept forcing them to align to the calibration figure. That was completely
// unnecessary"). v0.96 made the opening a figure to fit and a sitting-or-standing decision to wait for; the patient was
// measurable from about 64 s and was still being told to move when they gave up.
//
// Now the opening asks one question: can the camera measure THIS exercise from where they are? That is the positioning
// tracker's job (positionCoach.ts assessPosition: in view, facing the right way, the joints the exercise uses seen, the
// room the movement actually needs (`reachDeg`, not arms overhead), big enough to track (MIN_TORSO), not about to leave
// an edge), steady for LOCK_STILL_MS. The moment it is, the goal is done. Nothing else holds the patient:
//   - an instruction only for a real reason, said once, then progress words (FitCoach), never a figure to match;
//   - sitting or standing is never waited for: with "standing when able" in the profile she says ONE line when she
//     first sees them seated ("you can stand if you feel steady, or stay seated, either is fine") and carries on;
//     whatever they do is followed (a session that needs one posture is the tracker's posture check, as before);
//   - bright light behind them and nobody seen: said once.
// The reps are held until it is done. Failure ids are `setup_…` (the Playbook's question situation: logged, this goal
// speaks). Pure. Tested by setup.test.ts and, over real recordings, lib/testing/openingRecordings.test.ts.
// ============================================================

import type { Goal } from "../goal";
import type { CoachLine, CoachMove, MoveEvent } from "../move";
import type { SessionState } from "../state";
import type { PoseFrame } from "@/lib/types/pose";
import type { PositionIssue, TrackedPosition } from "@/lib/positioning/positionCoach";
import type { PrerequisiteFailure } from "@/lib/framing/framingMonitor";
import { PostureWatch, type Posture, type PostureFrame, type StandInvite } from "@/lib/session/standInvite";
import { FitCoach, type BodyGauge } from "@/lib/setup/fitCoach";

export const SETUP = "setup";
/** Too close (tooCloseIn) this long: the "step back" instruction. */
export const CLOSE_MS = 1000;
/** Seen seated (readable) this long before the standing line. */
export const OFFER_AFTER_MS = 1200;
/** v0.96.1: this share of blown-out pixels = bright light behind them (a window, the sun). */
export const GLARE_SHARE = 0.06;
/** Not seen this long with glare: the light line (once). */
export const LIGHT_AFTER_MS = 2500;

/** The tracker's own "too close" issues: said in our words (SETUP_LINES.close). */
export const TOO_CLOSE = new Set(["too_close", "too_close_wide"]);

export const SETUP_LINES = {
  close: "You're a little close to the camera. Step back slowly, until I can see you from your head to your hips.",
  closeRetry: "A little further back, please.",
  offerSoft: "You can do these standing if you feel steady, or stay seated. Either is fine, I'll follow you.",
  offerFirm: "Your physio would like these done standing, if it's safe for you. If you'd rather stay seated, that's fine too.",
  light: "There's bright light behind you, and it's hard for me to see you. If you can, close the blind, or turn so the window isn't behind you.",
};

/** One frame, as the hook sees it. */
export type SetupInput = {
  frame: PoseFrame | null;
  seen: boolean;                    // someone clearly in view
  tooClose: boolean;                // tooCloseIn: too close to see them properly
  posture: PostureFrame;            // the legs' reading, the hips
  tracked: TrackedPosition;         // the positioning tracker: can the exercise be measured from here?
  want: "seated" | "standing" | "either"; // what the session's exercises need here
  gauge?: BodyGauge;                // how big and where the body is (FitCoach's progress)
  light?: { glare: number; brightness: number } | null; // the picture's lighting (v0.96.1)
};

export type SetupStage = "finding";
export type SetupView = {
  stage: SetupStage;
  /** The instruction shown on the panel; null = the tracker's own. */
  issue: PositionIssue | null;
  /** The rep gate's failure (always `setup_…` while the goal runs). */
  failure: PrerequisiteFailure | null;
  /** The posture seen (the outline's shape while something needs fixing; null: the neutral one). */
  outline: Posture | null;
  /** The posture they are in once placed (null while running). */
  choice: Posture | null;
  /** v0.148.0: the choice was seen (the legs, a look), not assumed. */
  choiceSeen?: boolean;
};

type Lm = { x: number; y: number; score?: number } | undefined;
/**
 * v0.96.1 (run A-635414C9: up close and sideways in the sun, the legs read "standing" and the hips "seated"): a frame
 * the posture can be read from: both shoulders and both hips seen, the hips below the shoulders, the shoulders level
 * against the torso (not a body tipped across the picture).
 */
export function uprightIn(frame: PoseFrame | null): boolean {
  if (!frame) return false;
  const L = frame.landmarks as Record<string, Lm>;
  const ok = (k: string) => !!L[k] && (L[k]!.score ?? 1) >= 0.5;
  if (!["left_shoulder", "right_shoulder", "left_hip", "right_hip"].every(ok)) return false;
  const sy = (L.left_shoulder!.y + L.right_shoulder!.y) / 2, hy = (L.left_hip!.y + L.right_hip!.y) / 2;
  const torso = hy - sy;
  return torso > 0.05 && Math.abs(L.left_shoulder!.y - L.right_shoulder!.y) < torso * 0.5;
}

const fail = (note: string): PrerequisiteFailure => ({ id: "setup_finding", patientMessage: "", retryMessage: "", clinicalNote: note });

export class SetupGoal implements Goal {
  readonly id = SETUP;
  readonly priority = 70;
  view: SetupView = { stage: "finding", issue: null, failure: fail("set-up: finding the patient"), outline: null, choice: null };
  readonly stage: SetupStage = "finding";
  choice: Posture | null = null;
  choiceSeen = false;
  /** The one reading of the posture: the legs, the hips once known, Leena's look. Never assumed. */
  readonly watch = new PostureWatch(1500, false, false);
  private fit = new FitCoach();
  private finished = false;
  private closeSince: number | null = null;
  private seatedSince: number | null = null;
  private offered = false;
  private unseenSince: number | null = null;
  private lightSaid = false;
  private startedAt: number | null = null;

  /** `invite`: the profile allows standing (its mode, soft or firm, and the support line); null: no offer.
   *  `o.offered` (v0.104.1, run A-22AEC991): the set-up plan already told them, before the camera came on, that they
   *  could sit or stand; she doesn't offer it again (said at placement, after being fitted seated, with only half of
   *  them in the picture, it made no sense: standing there would take the head out of the picture). */
  constructor(readonly invite: StandInvite | null, o: { offered?: boolean } = {}) {
    if (o.offered) this.offered = true;
  }

  /** The posture as she knows it now (null: not known). */
  posture(): Posture | null { return this.watch.get(); }

  /** What Leena's look at a still picture saw. Only while the legs haven't said. */
  hint(p: Posture | null) {
    if (!p || this.watch.get() !== null) return;
    this.watch.set(p);
  }

  step(s: SessionState): CoachMove {
    const move: CoachMove = { holdReps: true };
    const inp = s.setup;
    if (!inp || this.finished) return move;
    const t = s.t;
    this.startedAt ??= t;
    const events: MoveEvent[] = [];
    const log = (text: string) => events.push({ kind: "setup_log", tag: "SETUP", text });
    let say: CoachLine | undefined;
    const quiet = !s.voice.busy;

    // The posture, from frames it can be read from (seen properly, not too close, upright).
    const readable = inp.seen && !inp.tooClose && uprightIn(inp.frame);
    const before = this.watch.get();
    this.watch.update(t, readable ? inp.posture : { legs: "unknown", hipY: null, torso: null });
    const p = this.watch.get();
    if (p !== before) log(`posture: ${p ?? "unknown"}`);

    // Bright light behind them and nobody seen: once.
    if (inp.seen) this.unseenSince = null; else this.unseenSince ??= t;
    if (!this.lightSaid && quiet && (inp.light?.glare ?? 0) >= GLARE_SHARE && this.unseenSince !== null && t - this.unseenSince >= LIGHT_AFTER_MS) {
      this.lightSaid = true;
      log(`bright light behind them (${Math.round(inp.light!.glare * 100)}% of the picture blown out)`);
      say = { text: SETUP_LINES.light, source: "system", key: "setup_light", kind: "light" };
    }

    // Standing when able: one line when first seen seated, then carry on (never waited for).
    if (p === "seated" && readable) this.seatedSince ??= t; else if (p !== "seated") this.seatedSince = null;
    if (!say && this.invite && !this.offered && quiet && this.seatedSince !== null && t - this.seatedSince >= OFFER_AFTER_MS) {
      this.offered = true;
      const text = `${this.invite.support ? `${this.invite.support} ` : ""}${this.invite.mode === "firm" ? SETUP_LINES.offerFirm : SETUP_LINES.offerSoft}`;
      log(`said they can stand if they like (${this.invite.mode}); not waiting for it`);
      say = { text, source: "system", key: "setup_offer", kind: "offer" };
    }
    if (this.invite && p === "standing") this.offered = true; // already standing: nothing to offer

    // Too close to see them properly (steady): our own words; otherwise the tracker's one reason, if any.
    if (inp.seen && inp.tooClose) this.closeSince ??= t; else this.closeSince = null;
    // v0.98.0 (docs/LEENA.md Part 7): advice, never a gate. Once the tracker has locked (the exercise can be measured,
    // measurable.ts), "too close" no longer holds the start: run A-635414C9's recording locked at 9 s and waited to 51 s.
    const close = this.closeSince !== null && t - this.closeSince >= CLOSE_MS && inp.tracked.state !== "locked";
    const closeIssue: PositionIssue = { id: "setup_close", say: SETUP_LINES.close, retry: SETUP_LINES.closeRetry, arrow: "back" };
    // v0.104.1 (run A-22AEC991): "too close" was said twice in different words ("…so I can see your arms above your
    // head", the tracker's, then "…from your head to your hips", ours). One line for it: ours.
    const trackedClose = !!inp.tracked.issue && TOO_CLOSE.has(inp.tracked.issue.id);
    const issue = close || trackedClose ? closeIssue : inp.tracked.issue;
    if (!say) {
      // "Hold still" only for a body she can actually read (not a close-up or a frame tipped across the picture).
      const state = close ? "adjusting" : inp.tracked.state === "hold_still" && !readable ? "adjusting" : inp.tracked.state;
      const l = this.fit.update(t, state === "adjusting" && inp.tracked.state === "hold_still" ? null : issue, state, inp.seen, inp.gauge ?? null, quiet);
      if (l) say = { text: l.text, source: "position", key: l.key, kind: l.kind };
    }

    // Measurable from here (the tracker locked): done.
    if (inp.tracked.state === "locked") {
      this.finished = true;
      this.choice = p ?? (inp.want === "either" ? "seated" : inp.want);
      // v0.148.0: whether the posture was seen, or only assumed (nothing below the hips in the picture).
      this.choiceSeen = !!p;
      log(`placed: the exercise can be measured from here (${p ?? "posture not read"}) after ${((t - this.startedAt) / 1000).toFixed(1)} s`);
      this.invite?.decide(this.choice, t);
      // Placed before the standing line was said: say it now, once, and carry on (never waited for).
      if (this.invite && !this.offered && this.choice === "seated" && !say) {
        this.offered = true;
        log(`said they can stand if they like (${this.invite.mode}); not waiting for it`);
        say = { text: `${this.invite.support ? `${this.invite.support} ` : ""}${this.invite.mode === "firm" ? SETUP_LINES.offerFirm : SETUP_LINES.offerSoft}`, source: "system", key: "setup_offer", kind: "offer" };
      }
    }

    if (say) move.say = say;
    if (events.length) move.events = events;
    this.view = {
      stage: "finding", issue: close || trackedClose ? closeIssue : null,
      failure: this.finished ? null : fail(`set-up: finding${issue ? ` (${issue.id})` : ""}`),
      outline: inp.want !== "either" ? inp.want : p, choice: this.choice, choiceSeen: this.choiceSeen,
    };
    return move;
  }

  done(): boolean { return this.finished; }

  outcome(): string {
    return `placed ${this.choice ?? "?"}${this.offered ? " (told they could stand)" : ""}`;
  }
}
