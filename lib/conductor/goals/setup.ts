// ============================================================
// lib/conductor/goals/setup.ts — the session's opening: outline first (v0.96.0)
// ============================================================
// Run A-F7435B4F (the owner: "This whole situation is worse than ever … Leena should put the calibration outline on the
// screen and ask the user to position themselves against the calibration figure … Leena needs to be smart"). Until
// v0.95 the opening was a first look (no outline, "move back" and "I can't see you" by voice alone), then a stand
// question answered by a raised hand, with the placement tracker locking on its own meanwhile: that run was placed
// seated while the question was still open, stood up, and went straight on with the seated placement and the head out of
// the picture. Now one goal owns the opening, with the outline on the screen from the first frame:
//
//   finding   the outline is up at once: the posture the session needs, or a neutral head-to-hips outline when it can
//             be either and she doesn't know yet. FitCoach (lib/setup/fitCoach.ts) talks them in: too close ("step back
//             slowly…", then "that's it, keep going back" while they do), the tracker's own instruction otherwise.
//   deciding  once she can see them properly (not too close, a moment in view): sitting or standing, read from the body,
//             never from a button or a gesture.
//               session needs one posture: the other one seen -> asked once ("…please sit on your chair"), and waited for;
//               either, with "standing when able" / "standing" in the profile: seen standing -> standing; seen seated ->
//               one offer ("If you feel steady, you can stand… Staying seated is fine too."), then she watches: the hips
//               rising -> she waits for them to be up; still seated and settled STAY_MS after the offer was heard ->
//               seated. Legs out of the picture: one look at a still picture (`posture_look`), and the hips.
//   fitting   the outline for the chosen posture (standing: head to feet, with room above the head for the arms); the
//             tracker starts afresh (`setup_restart`), so nothing placed before the choice counts. Locked, in that
//             posture -> done. Standing up or sitting down meanwhile changes the choice (either) or asks again (fixed).
//
// One reading of the posture (`posture()`, a PostureWatch fed every frame and Leena's look) is what the outline, the
// placement, her look at the room and the after-set-up watch all use. The reps are held throughout. Every failure id is
// `setup_…`, so the Playbook files it under the "question" situation (logged, not spoken: this goal speaks).
// Pure. Tested by setup.test.ts.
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
/** Too close this long: the "step back" instruction. */
export const CLOSE_MS = 1000;
/** Seen properly (in view, not too close) this long before she decides about sitting or standing. */
export const SEEN_MS = 1200;
/** With no posture reading this long after deciding starts, she asks for a look (once). */
export const LOOK_AFTER_MS = 1500;
/** No reading at all this long: she goes with the session's usual posture (seated when it can be either). */
export const UNKNOWN_MS = 12000;
/** After the offer is heard, settled in the same posture this long = their choice. */
export const STAY_MS: Record<"soft" | "firm", number> = { soft: 8000, firm: 15000 };
/** The offer is heard once the voice has been quiet this long after it started (or at the latest HEARD_MAX_MS). */
export const HEARD_QUIET_MS = 600;
export const HEARD_MAX_MS = 15000;
/** The hips this many torso lengths above where they sat: they are getting up; she waits. */
export const RISE_SHIFT = 0.2;
export const RISE_WAIT_MS = 8000;
/** v0.96.1: the hips must stay up this long to count as getting up (backlit tracking jitters). */
export const RISE_STEADY_MS = 800;
/** v0.96.1: where they sit = the median of the hips over this long, while not rising. */
export const HIP_WINDOW_MS = 3000;
/** v0.96.1 (run A-635414C9, 48 s of silence): after the offer is heard she decides within this long, whatever happens. */
export const DECIDE_MAX_MS = 25000;
/** v0.96.1: this share of blown-out pixels = bright light behind them (a window, the sun). */
export const GLARE_SHARE = 0.06;
/** Not seen this long with glare: the light line (once). */
export const LIGHT_AFTER_MS = 2500;
/** A fixed posture asked for again this often while waiting. */
export const ASK_AGAIN_MS = 10000;
/** A change of posture while fitting must last this long. */
export const SWITCH_MS = 2000;

export const SETUP_LINES = {
  close: "You're a little close to the camera. Step back slowly, until you fit inside the outline.",
  closeRetry: "A little further back, please.",
  offerSoft: "If you feel steady, you can stand for these exercises. Staying seated is fine too. I'll follow what you do.",
  offerFirm: "Your physio would like these done standing. If it's safe, please stand up now. If you'd rather stay seated, that's fine too.",
  sitAsk: "These exercises are done sitting down. If it's safe, please sit on your chair.",
  standAsk: "These exercises are done standing. If it's safe, please stand up, with something steady beside you.",
  rising: "That's it, take your time.",
  chooseStanding: "Great, we'll do them standing. Now fit yourself inside the outline, from your head to your feet.",
  alreadyStanding: "I can see you're standing. Great, we'll do them standing. Fit yourself inside the outline, from your head to your feet.",
  chooseSeated: "That's fine, we'll do them seated. I'll sit with you. Now line yourself up with the outline.",
  fitSeated: "Now line yourself up with the outline.",
  fitStanding: "Now fit yourself inside the outline, from your head to your feet.",
  nowStanding: "You're standing now. That's fine, let's fit you in the standing outline.",
  nowSeated: "You've sat down. That's fine, let's fit you in the seated outline.",
  light: "There's bright light behind you, and it's hard for me to see you. If you can, close the blind, or turn so the window isn't behind you.",
  noStand: "That's fine, we'll do them seated. Now line yourself up with the outline.",
};

/** One frame, as the hook sees it. */
export type SetupInput = {
  frame: PoseFrame | null;
  seen: boolean;                    // someone clearly in view
  tooClose: boolean;                // tooCloseIn: too close to see them properly
  posture: PostureFrame;            // the legs' reading, the hips
  tracked: TrackedPosition;         // the positioning tracker, this frame (for the outline in force)
  want: "seated" | "standing" | "either"; // what the session's exercises need here
  gauge?: BodyGauge;                // how big and where the body is (FitCoach's progress)
  light?: { glare: number; brightness: number } | null; // the picture's lighting (v0.96.1)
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

export type SetupStage = "finding" | "deciding" | "fitting";
export type SetupView = {
  stage: SetupStage;
  /** The instruction shown on the panel; null = the tracker's own. */
  issue: PositionIssue | null;
  /** The rep gate's failure (always `setup_…` while the goal runs). */
  failure: PrerequisiteFailure | null;
  /** The posture the outline is drawn in (null: the neutral head-to-hips outline). */
  outline: Posture | null;
  /** The posture chosen, once chosen (the fitting outline and the placement's set-up). */
  choice: Posture | null;
};

const fail = (id: string, note: string): PrerequisiteFailure => ({ id: `setup_${id}`, patientMessage: "", retryMessage: "", clinicalNote: note });

export class SetupGoal implements Goal {
  readonly id = SETUP;
  readonly priority = 70;
  view: SetupView = { stage: "finding", issue: null, failure: fail("finding", "set-up: finding the patient"), outline: null, choice: null };
  stage: SetupStage = "finding";
  choice: Posture | null = null;
  /** The one reading of the posture: the legs, the hips once known, Leena's look. Never assumed. */
  readonly watch = new PostureWatch(1500, false, false);
  private fit = new FitCoach();
  private finished = false;
  private closeSince: number | null = null;
  private goodSince: number | null = null;
  private decideAt = 0;
  private lookAsked = false;
  private offerAt: number | null = null;
  private quietSince: number | null = null;
  private heardAt: number | null = null;
  private settledSince: number | null = null;
  private seatedHip: number | null = null;
  private hips: { t: number; y: number }[] = [];
  private riseRawSince: number | null = null;
  private riseSince: number | null = null;
  private unseenSince: number | null = null;
  private lightSaid = false;
  private readableNow = false;
  private riseSaid = false;
  private askedAt = -Infinity;
  private fitStartedAt = 0;
  private otherSince: number | null = null;
  private lastFrame: PostureFrame | null = null;

  /** `invite`: the profile allows standing (its mode, soft or firm, and the support line); null: no offer. */
  constructor(readonly invite: StandInvite | null) {}

  /** The posture as she knows it now (null: not known). */
  posture(): Posture | null { return this.watch.get(); }

  /** What Leena's look at a still picture saw. Only while the legs haven't said. */
  hint(p: Posture | null) {
    if (!p || this.watch.get() !== null) return;
    this.watch.set(p, this.lastFrame ?? undefined);
  }

  step(s: SessionState): CoachMove {
    const move: CoachMove = { holdReps: true };
    const inp = s.setup;
    if (!inp || this.finished) return move;
    const t = s.t;
    const events: MoveEvent[] = [];
    const log = (text: string) => events.push({ kind: "setup_log", tag: "SETUP", text });
    const out: { say?: CoachLine } = {};
    const quiet = !s.voice.busy;
    this.lastFrame = inp.posture;
    const before = this.watch.get();
    // Only a frame the posture can be read from counts (v0.96.1): seen properly, not too close, upright.
    const readable = inp.seen && !inp.tooClose && uprightIn(inp.frame);
    this.readableNow = readable;
    this.watch.update(t, readable ? inp.posture : { legs: "unknown", hipY: null, torso: null });
    const p = this.watch.get();
    if (p !== before) log(`posture: ${p ?? "unknown"} (${inp.posture.legs !== "unknown" ? "legs" : "hips or look"})`);

    // Too close (steady): the set-up's own "step back" instruction, in any stage but a settled fit.
    if (inp.seen && inp.tooClose) this.closeSince ??= t; else this.closeSince = null;
    const close = this.closeSince !== null && t - this.closeSince >= CLOSE_MS;
    const closeIssue: PositionIssue = { id: "setup_close", say: SETUP_LINES.close, retry: SETUP_LINES.closeRetry, arrow: "back" };
    const fitSay = (issue: PositionIssue | null, state: TrackedPosition["state"]) => {
      const l = this.fit.update(t, issue, state, inp.seen, inp.gauge ?? null, quiet);
      if (l) out.say = { text: l.text, source: "position", key: l.key, kind: l.kind };
    };

    let issue: PositionIssue | null = null;
    // Bright light behind them and nobody seen: say so once (v0.96.1, run A-635414C9: the sun behind the patient).
    if (inp.seen) this.unseenSince = null; else this.unseenSince ??= t;
    if (!this.lightSaid && this.stage !== "fitting" && quiet && (inp.light?.glare ?? 0) >= GLARE_SHARE
      && this.unseenSince !== null && t - this.unseenSince >= LIGHT_AFTER_MS) {
      this.lightSaid = true;
      log(`bright light behind them (${Math.round((inp.light!.glare) * 100)}% of the picture blown out)`);
      out.say = { text: SETUP_LINES.light, source: "system", key: "setup_light", kind: "light" };
    }
    if (this.stage === "finding") {
      if (readable) this.goodSince ??= t; else this.goodSince = null;
      // The tracker's own instruction, only while adjusting: "hold still" means nothing before the outline is chosen.
      issue = close ? closeIssue : inp.seen && inp.tracked.state === "adjusting" ? inp.tracked.issue : null;
      if (!out.say) fitSay(issue, "adjusting");
      if (this.goodSince !== null && t - this.goodSince >= SEEN_MS) {
        this.stage = "deciding"; this.decideAt = t;
        log(`seen properly${p ? `, ${p}` : ", posture not known yet"}: deciding how they'll do the exercises`);
      }
    }

    if (this.stage === "deciding" && !out.say) {
      const r = this.decide(t, inp, p, quiet, log, events);
      if (r.say) out.say = r.say;
      issue = close ? closeIssue : r.issue;
      if (close && !out.say) fitSay(closeIssue, "adjusting");
    }

    if (this.stage === "fitting") {
      // A change of posture while fitting: either -> follow it; a fixed posture -> ask again.
      if (p && this.choice && p !== this.choice) {
        this.otherSince ??= t;
        if (t - this.otherSince >= SWITCH_MS) {
          this.otherSince = null;
          if (inp.want === "either") {
            this.choice = p;
            log(`changed posture while fitting: now ${p}`);
            this.startFit(t, events);
            out.say = { text: p === "standing" ? SETUP_LINES.nowStanding : SETUP_LINES.nowSeated, source: "system", key: "setup_switch", kind: "switch" };
          } else {
            log(`left the ${this.choice} posture while fitting: asking again`);
            this.stage = "deciding"; this.decideAt = t; this.askedAt = -Infinity;
          }
        }
      } else this.otherSince = null;
    }
    if (this.stage === "fitting") {
      if (!out.say) fitSay(close ? closeIssue : inp.tracked.issue, close ? "adjusting" : inp.tracked.state);
      if (close) issue = closeIssue;
      if (inp.tracked.state === "locked" && t > this.fitStartedAt && (p === null || p === this.choice)) {
        this.finished = true;
        log(`placed in the ${this.choice} outline`);
        this.invite?.decide(this.choice!, t);
      }
    }

    if (out.say) move.say = out.say;
    if (events.length) move.events = events;
    const outline = this.stage === "fitting" ? this.choice : inp.want !== "either" ? inp.want : p;
    this.view = {
      stage: this.stage, issue: this.stage === "fitting" && !close ? null : issue,
      failure: this.finished ? null : fail(this.stage, `set-up: ${this.stage}${this.choice ? ` (${this.choice})` : ""}`),
      outline, choice: this.choice,
    };
    return move;
  }

  /** The deciding stage: one frame. Says what to say, and moves to fitting once the choice is made. */
  private decide(t: number, inp: SetupInput, p: Posture | null, quiet: boolean, log: (s: string) => void, events: MoveEvent[]): { say?: CoachLine; issue: PositionIssue | null } {
    const since = t - this.decideAt;
    const choose = (c: Posture, why: string, text?: string) => {
      this.choice = c;
      log(`chose ${c}: ${why}`);
      this.startFit(t, events);
      return { say: text ? { text, source: "system" as const, key: `setup_${c}`, kind: "choice" } : undefined, issue: null };
    };
    // Legs out of the picture: one look at a still picture.
    if (p === null && !this.lookAsked && since >= LOOK_AFTER_MS) { this.lookAsked = true; events.push({ kind: "posture_look" }); log("posture not known from the legs: Leena looks"); }

    const fitLine = (c: Posture) => c === "standing" ? SETUP_LINES.fitStanding : SETUP_LINES.fitSeated;
    if (inp.want !== "either") {
      const need = inp.want;
      if (p === need || (p === null && since >= LOOK_AFTER_MS + (this.lookAsked ? 6000 : 0))) return choose(need, p ? `seen ${p}` : "posture not known: the session's posture", fitLine(need));
      if (p && p !== need) {
        const ask: PositionIssue = { id: `setup_${need === "seated" ? "sit" : "stand"}`, say: need === "seated" ? SETUP_LINES.sitAsk : SETUP_LINES.standAsk, retry: need === "seated" ? SETUP_LINES.sitAsk : SETUP_LINES.standAsk, arrow: need === "seated" ? "sit" : "stand" };
        if (quiet && t - this.askedAt >= ASK_AGAIN_MS) { this.askedAt = t; return { say: { text: ask.say, source: "system", key: ask.id, kind: "ask" }, issue: ask }; }
        return { issue: ask };
      }
      return { issue: null };
    }

    // Either posture.
    if (!this.invite) return p || since >= UNKNOWN_MS ? choose(p ?? "seated", p ? `seen ${p}` : "posture not known") : { issue: null };
    if (p === "standing" && this.offerAt === null) return choose("standing", "already standing", SETUP_LINES.alreadyStanding);
    if (p === null && this.offerAt === null) {
      if (since >= UNKNOWN_MS) return choose("seated", "posture not known (no legs in view, no answer from the look)", SETUP_LINES.fitSeated);
      return { issue: null };
    }
    // Seated (or seen seated before): the offer, once.
    const mode = this.invite.mode;
    if (this.offerAt === null) {
      if (!quiet) return { issue: null };
      this.offerAt = t; this.quietSince = null;
      const text = `${this.invite.support ? `${this.invite.support} ` : ""}${mode === "firm" ? SETUP_LINES.offerFirm : SETUP_LINES.offerSoft}`;
      log(`offered standing (${mode})`);
      return { say: { text, source: "system", key: "setup_offer", kind: "offer" }, issue: { id: "setup_offer", say: text, retry: "", arrow: "stand" } };
    }
    const offerIssue: PositionIssue = { id: "setup_offer", say: mode === "firm" ? "Stand up if it's safe, or stay seated." : "Stand up if you feel steady, or stay seated.", retry: "", arrow: "stand" };
    // Heard: the voice quiet a moment after the offer (or long enough anyway).
    if (this.heard(t, quiet)) this.heardAt ??= t;
    if (p === "standing") { this.riseSince = null; return choose("standing", "stood up after the offer", SETUP_LINES.chooseStanding); }
    // Never left waiting (v0.96.1, run A-635414C9: a false "getting up" and 48 s of silence): decided within DECIDE_MAX_MS.
    if (this.heardAt !== null && t - this.heardAt >= DECIDE_MAX_MS)
      return choose("seated", `no clear stand within ${DECIDE_MAX_MS / 1000} s of the offer`, SETUP_LINES.noStand);
    // Getting up: the hips steadily above where they sit (the median of the last HIP_WINDOW_MS while not rising).
    const hip = this.readableNow ? inp.posture.hipY : null, torso = inp.posture.torso;
    const anchor = this.seatedHip;
    const raw = hip !== null && anchor !== null && !!torso && torso > 1e-3 && (anchor - hip) / torso > RISE_SHIFT;
    if (raw) this.riseRawSince ??= t; else this.riseRawSince = null;
    const rising = this.riseRawSince !== null && t - this.riseRawSince >= RISE_STEADY_MS;
    if (hip !== null && this.riseSince === null) {
      this.hips.push({ t, y: hip });
      while (this.hips.length && t - this.hips[0].t > HIP_WINDOW_MS) this.hips.shift();
      const ys = this.hips.map((h) => h.y).sort((a, b) => a - b);
      this.seatedHip = ys[Math.floor(ys.length / 2)];
    }
    if (rising) {
      this.riseSince ??= t;
      this.settledSince = null;
      if (t - this.riseSince < RISE_WAIT_MS) {
        if (!this.riseSaid && quiet) { this.riseSaid = true; log("getting up: waiting"); return { say: { text: SETUP_LINES.rising, source: "system", key: "setup_rising", kind: "rising" }, issue: offerIssue }; }
        return { issue: offerIssue };
      }
      // Up a while but never read as standing: where they are now is where they sit; carry on watching.
      log("no stand seen after the rise: watching again from here");
      this.hips = hip !== null ? [{ t, y: hip }] : []; this.seatedHip = hip; this.riseRawSince = null; this.riseSince = null;
    } else if (!raw) this.riseSince = null;
    if (this.heardAt === null) return { issue: offerIssue };
    // Settled seated (or still unknown) after the offer: seated.
    if (inp.tooClose) { this.settledSince = null; return { issue: offerIssue }; }
    this.settledSince ??= t;
    if (t - this.settledSince >= STAY_MS[mode]) return choose("seated", p ? "stayed seated after the offer" : "posture not known after the offer", SETUP_LINES.chooseSeated);
    return { issue: offerIssue };
  }

  /** Fitting starts (again): the tracker starts afresh, so a placement found before the choice never counts. */
  private startFit(t: number, events: MoveEvent[]) {
    this.stage = "fitting";
    this.fitStartedAt = t;
    this.fit.reset();
    events.push({ kind: "setup_restart" });
  }

  done(): boolean { return this.finished; }

  outcome(): string {
    return `placed ${this.choice ?? "?"}${this.offerAt !== null ? " (offered standing)" : ""}`;
  }

  /** The offer has been heard: the voice quiet a moment after it (or long enough anyway). */
  private heard(t: number, quiet: boolean): boolean {
    if (!quiet) { this.quietSince = null; return false; }
    this.quietSince ??= t;
    const a = this.offerAt ?? t;
    return t - a >= HEARD_MAX_MS || (t - a >= 1000 && t - this.quietSince >= HEARD_QUIET_MS);
  }
}
