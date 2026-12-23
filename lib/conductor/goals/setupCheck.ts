// ============================================================
// lib/conductor/goals/setupCheck.ts — the set-up check: can Leena measure this patient here? (v0.138.0)
// ============================================================
// The owner, after run A-76586AA2: "I don't think the purpose of calibration is what it is supposed to be. It is
// supposed to be able to confirm that person is positioned properly, all body parts are visible that is required by the
// exercise, as the person moves their arm side, up, etc, nothing is being cut from the camera, same for the feet.
// environment is safe etc. … Calibration should be a setting in the control panel itself on what is the objective of
// the calibration to begin with". In that run "calibration" was a range check of each arm ("as high as is comfortable…
// That's your comfortable range today") plus a body scan, said over the placement voice, 81 s before the first rep.
//
// This goal replaces both, once per position (station), when the clinic has it on (Coach Lab, "Set-up check"). It
// checks only what decides whether the camera can measure the exercises, MEASURED from the body points, and says ONE
// fix for the first thing that fails:
//   look   "Let me check I can see you properly…" then `LOOK_MS` of frames: every body point the position's exercises
//          need is seen (ScanQuality), the light (too dark; bright light behind them), the clothing (the points seen,
//          but only faintly, in good light: a top that blends into the background), and the feet when the position
//          needs them (standing, or the legs).
//   sweep  (arm positions) "Reach both arms up high… then out wide… and down": the hands and elbows must stay in the
//          picture at the top and out wide (a hand past an edge says which way to move). Not a rep, not judged, no
//          range is recorded: "as far as is comfortable".
//   fix    the first problem's line, then `FIX_MS` to fix it (and placed again), and that part once more, at most
//          `retries` times.
//   done   "All set…", or, out of tries or out of time (`budgetMs`), "I'll do my best with what I can see": the
//          problems left are its `caveats`, kept for the physio. The patient is never stuck here.
// v0.139.0 (step 1b, the owner: "once all the calibration is done, then we know that the body, like the measurement
// points are fully attached to the body properly and the environment is safe"):
//   env    first the room: while Leena's AI look at the placed patient is still out (`scan.lookBusy`, at most
//          `ENV_WAIT_MS`) the check waits, and the look's remark (safety, space, light: `remark`) is said before anything
//          is asked of the body. Then the look and the movement as below.
//   legs   (leg positions) "lift one foot a little off the floor, then the other" (standing: "one heel, then the
//          other"): each ankle lifts, and the feet stay in the picture.
//   track  through the arm sweep or the leg lift, lib/session/trackCheck.ts checks the points stay on the body (no bone
//          stretched past a real one, left and right not swapped, no point leaping across the picture); if not, the
//          fix is a plain wall behind them and more light.
// v0.143.0 (step 2, docs/SESSION_SPEC.md R13: "a returning patient in the same scene is checked silently", 5 s or
// less; R1: a returning patient exercising within 20 s):
//   quiet  with `known` (last session's body at this position, where its check passed: lib/setup/setupMemory.ts
//          `knownScene`), nothing is said: QUIET_MS of frames, the same look as above (every point seen, the light,
//          the feet) and the body against last time's (size, facing, posture: setupWatch `differences`). The same:
//          done, no line. Not the same, a problem, or no steady body by QUIET_MAX_MS: "Things look a little different
//          today. Let me check I can see you properly." and the full check from the look, in the same time limit.
// Safety (space, a chair on wheels, a walker) is the AI look's (lib/vision), with the clinic's own instructions (Coach
// Lab `setupLookNotes`). The resting position is taken silently by the rep loop as before.
// Same shape as ScanGoal (id SCAN, `summaries`, `timeUp`, the scan events), so the screen runs it in the scan's slot.
// Pure; tested by setupCheck.test.ts.
// ============================================================

import type { Goal } from "../goal";
import type { CoachLine, CoachMove, MoveEvent } from "../move";
import type { SessionState } from "../state";
import { ScanQuality, type Frame, type ScanSummary } from "@/lib/session/scanQuality";
import type { ScanGroup } from "@/lib/session/scanPlan";
import { SCAN } from "./scan";
import { GLARE_SHARE } from "./setup";
import { TrackCheck, type Limb } from "@/lib/session/trackCheck";
import { differences, readBody, type BodyReading } from "@/lib/session/setupWatch";

export const LOOK_MS = 2500;
export const SWEEP_MAX_MS = 14000;   // the sweep's time to happen once asked (said, then done)
export const ASK_MAX_MS = 9000;      // a step starts by this long after asking, even if the voice is still busy
export const FIX_MS = 7000;          // after a fix's line, before trying that part again
export const EDGE = 0.02;            // a point this close to the picture's edge (or past it) is cut off
export const SEEN = 0.5;
export const FEET_SHARE = 0.7;       // the ankles seen in this share of the look's frames
export const ENV_WAIT_MS = 10000;    // waiting for the AI look at the room before the body (its own limit is 12 s)
export const ENV_START_MS = 1500;    // an expected look not sent by then (its own limits): the body goes ahead
export const SETTLE_MS = 1500;       // after out wide, the sweep ends by this long even if the arms stay up
export const LIFT = 0.08;
export const CLOSE_WAIT_MS = 12000;
export const FIX_ROOM_MS = 13000;     // a fix's line, FIX_MS to act on it, and a look again
export const CLOSE_RESERVE_MS = 6500;
/** v0.146.0: the sweep is asked only with this long left (its line, then the reach), and once asked it has it. */
export const SWEEP_ROOM_MS = SWEEP_MAX_MS; // of the time limit, kept for the line still playing and the closing line after it  // the closing and fix lines wait this long for the line being said (a long sweep line)
export const SIMPLE_FIX_MS = 4000;   // v0.150.0: after a fix's line, before asking the move again
export const QUIET_MS = 2500;        // the quiet check's look (a returning patient, the same position as last time)
export const QUIET_MAX_MS = 5000;    // no steady reading of the body by then: the full check
export const QUIET_READINGS = 5;     // body readings the quiet check needs
export const LIGHT_SCORE = 0.8;      // the points' mean confidence under which the light is worth a fix            // a foot (or heel) lifted: the ankle this far up, in shin lengths

export type SetupCheckTune = {
  /** The arm sweep (positions with arm exercises). */
  sweep: boolean;
  /** The leg lift (positions with leg exercises). */
  legs: boolean;
  /** The points must stay on the body through the sweep or the lift. */
  tracking: boolean;
  /** The feet must be in the picture where the position needs them. */
  feet: boolean;
  /** The light: too dark, or bright behind them. */
  light: boolean;
  /** Clothing that blends in: the points seen only faintly in good light (mean score under `clothingScore`). */
  clothing: boolean;
  clothingScore: number;
  /** Tries to fix a problem before carrying on with it noted. */
  retries: number;
  /** The whole check, at most (then it ends with what is left as caveats). */
  budgetMs: number;
  /** v0.150.0 (the owner: "simplify it"): the calibration in two steps. Getting into position (the whole body in the
   *  picture) is the placement's; this goal is then only one movement: "Raise both arms up high, then lower them" (or
   *  one leg), checked to stay in the picture and on the body, fixed and tried again up to `retries` times, with no time
   *  limit and no look at the room, light or clothing. Passed: "Good, I can see you clearly." Not passed after the
   *  tries: Leena says plainly what she can't measure (LIMIT_LINES). Off: the v0.138.0 check. */
  simple: boolean;
};
export const SETUP_CHECK_DEFAULTS: SetupCheckTune = { sweep: true, legs: true, tracking: true, feet: true, light: true, clothing: true, clothingScore: 0.7, retries: 1, budgetMs: 30000, simple: false };

/** v0.150.0: the simple calibration's lines. */
export const MOVE_ARMS_LINE = "Raise both arms up high, then lower them.";
export const MOVE_LEG_SEATED_LINE = "Straighten one leg out in front of you, then lower it.";
export const MOVE_LEG_STANDING_LINE = "Lift one heel, then put it down.";
export const MOVE_AGAIN_ARMS_LINE = "Try again: both arms up high, then lower them.";
export const CLEAR_LINE = "Good, I can see you clearly.";
/** v0.150.0: the second and third asks differ (the voice drops a line said word for word again). */
export const MOVE_TRY_PREFIX = ["Try again", "One more time", "Last try"];
export const STILL_LINES: Partial<Record<SetupProblem, string>> = {
  cut_top: "Your hands still went out of the top. Take one more step back.",
  cut_left: "Your right hand still went out of the picture. A little more to your left.",
  cut_right: "Your left hand still went out of the picture. A little more to your right.",
  feet: "I still can't see your feet. Step back a little more.",
  tracking_arms: "I'm still losing your arms. Move them a little more slowly.",
  tracking_legs: "I'm still losing your legs. Move a little more slowly.",
};
/** v0.150.0: the move not seen at all. */
export const NOT_MOVED_ARMS_LINE = "I didn't see your arms go up.";
export const NOT_MOVED_LEG_LINE = "I didn't see your leg move.";
/** v0.150.0: still not measurable after the tries: what she can't measure, said plainly (never "All set"). */
export const LIMIT_LINES: Partial<Record<SetupProblem, string>> = {
  cut_top: "I still can't see your hands at the top, so I'll measure your arm lifts as far up as I can see.",
  cut_left: "I still can't see your right hand when it goes out, so I'll measure as far as I can see.",
  cut_right: "I still can't see your left hand when it goes out, so I'll measure as far as I can see.",
  feet: "I still can't see your feet properly, so your leg exercises may not count well.",
  tracking_arms: "I'm still having trouble following your arms, so some lifts may not count.",
  tracking_legs: "I'm still having trouble following your legs, so some leg exercises may not count.",
  no_sweep: "Let's go on, and I'll watch your arms as we go.",
  no_legs: "Let's go on, and I'll watch your legs as we go.",
};
export function limitLine(p: SetupProblem | undefined): string {
  return (p && LIMIT_LINES[p]) || "Let's go on, and I'll do what I can.";
}

export type SetupProblem = "not_seen" | "dark" | "backlight" | "clothing" | "feet" | "cut_top" | "cut_left" | "cut_right" | "no_sweep" | "tracking_arms" | "tracking_legs" | "no_legs";

export const LOOK_LINE = "Let me check I can see you properly. Stay as you are for a moment.";
export const SWEEP_LINE = "Now reach both arms up high, as far as is comfortable, then out wide to the sides, and back down.";
export const SWEEP_AGAIN_LINE = "Once more, please: both arms up high, then out wide, and back down.";
export const LEGS_SEATED_LINE = "Now lift one foot a little off the floor, then the other, and put them down.";
export const LEGS_STANDING_LINE = "Now lift one heel, then the other, keeping your toes on the floor.";
export const LEGS_AGAIN_LINE = "Once more, please: one foot, then the other.";
export const DONE_LINE = "All set, I can see you well.";
export const CAVEAT_LINE = "Thank you. I'll do my best with what I can see.";
export const AGAIN_LINE = "Thank you. Let me check again.";
/** v0.143.0: a returning patient whose scene is not the same as last time (docs/SESSION_SPEC.md, example scripts). */
export const CHANGED_LINE = "Things look a little different today. Let me check I can see you properly.";
/** One fix per problem: what to do, in the patient's words (their left and right). */
export const FIX_LINES: Record<SetupProblem, string> = {
  not_seen: "I can't quite see all of you. Move back a little, so I can see you from your head to your hips, and your hands.",
  dark: "It's a little dark for me to see you well. Could you turn on a light in front of you, or open the curtains?",
  backlight: "There's bright light behind you, which makes you hard to see. Could you close the curtains behind you, or turn so the light is in front of you?",
  clothing: "It's hard for me to pick out your arms against the background. A top that stands out from the wall behind you would help, or more light in front of you.",
  feet: "Step back a little, so I can see your feet as well.",
  cut_top: "Your hands went out of the picture at the top. Step back a little, or tilt the camera up a touch.",
  // The picture's left is the patient's right (facing the camera, not mirrored).
  cut_left: "Your right hand went out of the picture. Move a little to your left, into the middle.",
  cut_right: "Your left hand went out of the picture. Move a little to your right, into the middle.",
  no_sweep: "",
  tracking_arms: "I'm having trouble following your arms. A plain wall behind you, and more light in front of you, would help.",
  tracking_legs: "I'm having trouble following your legs. A clear floor around your feet, and more light, would help.",
  no_legs: "",
};
/** For the physio. */
export const PROBLEM_WORDS: Record<SetupProblem, string> = {
  not_seen: "body points not all seen", dark: "too dark", backlight: "bright light behind them", clothing: "clothing blends into the background",
  feet: "feet not in the picture", cut_top: "hands cut off at the top when reaching up", cut_left: "right hand cut off when reaching out",
  cut_right: "left hand cut off when reaching out", no_sweep: "didn't reach up and out (sweep not seen)",
  tracking_arms: "body points didn't stay on the arms when moving", tracking_legs: "body points didn't stay on the legs when moving",
  no_legs: "didn't lift their feet (leg check not seen)",
};

export type SetupCheckOptions = {
  group: ScanGroup;
  why: string;
  aspect?: number;
  /** The position needs the feet seen (standing, or the legs). */
  feet?: boolean;
  /** Standing (the leg check lifts the heels, not the feet). */
  standing?: boolean;
  /** An AI look at the room is expected now (the look is on): wait for it before the body. */
  lookExpected?: boolean;
  /** v0.143.0: last session's body at this position, where its check passed: the check runs quietly. */
  known?: { body: BodyReading; at: string } | null;
  tune?: Partial<SetupCheckTune>;
};

type Phase = "quiet" | "env" | "ask_look" | "look" | "ask_sweep" | "sweep" | "fix" | "closing" | "done";
type Part = "look" | "sweep";

export type SetupCheckReport = { passed: boolean; problems: SetupProblem[]; caveats: SetupProblem[]; tries: number; ms: number; outOfTime: boolean;
  /** v0.143.0: checked quietly (the same as last time), and why a known scene got the full check instead. */
  quiet: boolean; changed: string | null };

const ARM_POINTS = ["left_wrist", "right_wrist", "left_elbow", "right_elbow"];

export class SetupCheckGoal implements Goal {
  readonly id = SCAN;
  readonly priority = 55;
  readonly tune: SetupCheckTune;
  private phase: Phase = "env";
  private remarks: string[] = [];
  private lookSeen = false;
  private track: TrackCheck | null = null;
  private feetBase: { left: number; right: number; shin: number } | null = null;
  private lifted = { left: false, right: false };
  private part: Part = "look";
  private startedAt: number | null = null;
  private askedAt = 0;
  private stepAt = 0;
  private q: ScanQuality;
  private ankles = { seen: 0, n: 0 };
  private glare: number[] = [];
  private sweep = { up: false, upAt: 0, wide: false, wideAt: 0, down: false, cut: null as SetupProblem | null };
  private results: ScanSummary[] = [];
  private found: SetupProblem[] = [];
  private tries = 0;
  private outOfTime = false;
  private lastProblems: SetupProblem[] = [];
  private finishedAt = 0;
  /** v0.146.0: when the check first spoke (the time limit runs from here), and whether the movement part was judged. */
  private spokeAt: number | null = null;
  private swept = false;
  private lastFix: SetupProblem | null = null;
  private bodies: BodyReading[] = [];
  private quietPassed = false;
  private changedWhy: string | null = null;

  constructor(readonly o: SetupCheckOptions) {
    this.tune = { ...SETUP_CHECK_DEFAULTS, ...o.tune };
    this.q = new ScanQuality(o.group, o.why, o.aspect);
    if (o.known) { this.phase = "quiet"; this.stepAt = -1; }
  }

  get summaries(): ScanSummary[] { return this.results; }
  get stage(): Phase { return this.phase; }
  /** What moves in the movement part: the arms (arm positions), the legs (leg positions), or nothing. */
  private get limb(): Limb | null {
    return this.o.group === "upper" ? (this.tune.sweep ? "arms" : null) : this.tune.legs ? "legs" : null;
  }
  private get sweeps() { return this.limb !== null; }

  /** Something about the room to say first (the AI look's remark). Taken only before the body is checked. */
  remark(text: string): boolean {
    if (this.tune.simple) return false; // v0.150.0: no look round the room
    if ((this.phase !== "quiet" && this.phase !== "env" && this.phase !== "ask_look") || this.tries || !text.trim()) return false;
    if (!this.remarks.includes(text)) this.remarks.push(text);
    return true;
  }

  step(s: SessionState): CoachMove {
    const move: CoachMove = { holdReps: true, caption: this.caption() };
    const events: MoveEvent[] = [];
    this.startedAt ??= s.t;
    // Out of time: end with what is left. v0.142.0 (docs/SESSION_SPEC.md R13: the whole check in 30 s or less; the replay
    // measured up to 37 s): the budget is the whole check as the patient lives it, from its start (the wait for the room's
    // look included) to the end of its closing line, which is given CLOSE_RESERVE_MS of it.
    // v0.146.0 (run on 2026-12-22, A-C6F01AAD: the wait for the room's look and the look's own line used 14 s of it, the
    // sweep was asked with 9 s left and cut 2 s after its line ended, then "All set" with the arms still up): it runs
    // from the check's first line (the wait for the look is silent and has its own limit, ENV_WAIT_MS), and a sweep that
    // has been asked is never cut (it was only asked with SWEEP_ROOM_MS left).
    const used = this.spokeAt === null ? 0 : s.t - this.spokeAt;
    if (!this.tune.simple && this.phase !== "done" && this.phase !== "closing" && this.phase !== "ask_sweep" && this.phase !== "sweep"
      && used >= this.tune.budgetMs - CLOSE_RESERVE_MS) {
      this.outOfTime = true;
      this.close(s.t, move);
    }
    switch (this.phase) {
      case "quiet": {
        if (this.stepAt < 0) { this.stepAt = s.t; events.push({ kind: "scan_start", ms: QUIET_MS, why: `${this.o.why}, quiet` }); }
        const f = s.scan?.frame ?? null;
        this.q.addFrame(f);
        this.q.addLighting(s.scan?.lighting ?? null);
        if (s.scan?.lighting?.glare !== undefined) this.glare.push(s.scan.lighting.glare);
        if (f) {
          this.ankles.n++;
          if (["left_ankle", "right_ankle"].some((k) => inPicture(f, k))) this.ankles.seen++;
          this.noteFeet(f);
          const b = readBody({ personDetected: true, ...f } as never, this.o.standing ? "standing" : this.o.known!.body.posture, true);
          if (b) this.bodies.push(b);
        }
        const ms = s.t - this.stepAt;
        if (ms < QUIET_MS || (this.bodies.length < QUIET_READINGS && ms < QUIET_MAX_MS)) break;
        const sum = this.q.summary();
        const problems = this.lookProblems(sum);
        const diffs = this.bodies.length >= QUIET_READINGS ? differences(this.o.known!.body, middle(this.bodies)) : null;
        // A room remark from the AI look (safety, space) is always said: the full check, which says it first.
        this.changedWhy = this.remarks.length ? "the room look has something to say"
          : !diffs ? "no steady reading of the body" : diffs.length ? `changed since last time: ${diffs.join(", ")}`
          : problems.length ? `today: ${problems.map((p) => PROBLEM_WORDS[p]).join(", ")}` : null;
        events.push({ kind: "scan_end", summary: sum, next: this.changedWhy ? "retry" : "done" });
        if (!this.changedWhy) {
          this.results.push(sum);
          this.quietPassed = true;
          this.phase = "done";
          break;
        }
        this.phase = "ask_look";
        this.q = new ScanQuality(this.o.group, this.o.why, this.o.aspect);
        this.ankles = { seen: 0, n: 0 };
        this.glare = [];
        if (s.held) break;
      }
      // falls through
      case "env": {
        // v0.150.0: the simple calibration: the placement saw the whole body; straight to the one movement.
        // (From the quiet check, a changed scene: the movement too.)
        if (this.tune.simple) {
          if (!this.sweeps) { this.phase = "done"; this.quietPassed = true; break; }
          this.phase = "ask_sweep";
          if (s.held) break;
          this.askSweep(s.t, move);
          break;
        }
        // The room first: wait for the AI look that is still out, then say its remark (one at a time, voice quiet).
        // (From the quiet check, the phase is already ask_look: the look has had its time.)
        if (this.phase === "env") {
          const waited = s.t - this.startedAt;
          if (s.scan?.lookBusy) this.lookSeen = true;
          const waiting = this.o.lookExpected && waited < ENV_WAIT_MS && (s.scan?.lookBusy || (!this.lookSeen && waited < ENV_START_MS));
          if (waiting) break;
          this.phase = "ask_look";
        }
      }
      // falls through
      case "ask_look": {
        if (s.held) break;
        if (this.remarks.length) {
          if (s.voice.busy) break;
          move.say = { text: this.remarks.shift()!, source: "system", kind: "setup_room", maxWaitMs: 8000 };
          break;
        }
        this.askedAt = s.t; this.phase = "look"; this.stepAt = -1;
        move.say = this.line(this.tries ? AGAIN_LINE : this.changedWhy ? CHANGED_LINE : LOOK_LINE, "setup_look", ["look"]);
        break;
      }
      case "look": {
        if (this.stepAt < 0) {
          // Look once the ask has been said (the voice quiet), or ASK_MAX_MS on.
          if (s.voice.busy && s.t - this.askedAt < ASK_MAX_MS) break;
          this.stepAt = s.t;
          this.q = new ScanQuality(this.o.group, this.o.why, this.o.aspect);
          this.ankles = { seen: 0, n: 0 };
          this.glare = [];
          events.push({ kind: "scan_start", ms: LOOK_MS, why: this.o.why });
          break;
        }
        if (s.t < this.stepAt + LOOK_MS) {
          const f = s.scan?.frame ?? null;
          this.q.addFrame(f);
          this.q.addLighting(s.scan?.lighting ?? null);
          if (s.scan?.lighting?.glare !== undefined) this.glare.push(s.scan.lighting.glare);
          if (f) {
            this.ankles.n++;
            if (["left_ankle", "right_ankle"].some((k) => inPicture(f, k))) this.ankles.seen++;
            this.noteFeet(f);
          }
          break;
        }
        const sum = this.q.summary();
        this.results.push(sum);
        const problems = this.lookProblems(sum);
        events.push({ kind: "scan_end", summary: sum, next: problems.length && this.tries < this.tune.retries ? "retry" : "done" });
        this.after("look", problems, s.t, move);
        break;
      }
      case "ask_sweep": {
        if (s.held) break;
        if (this.tune.simple) { this.askSweep(s.t, move); break; }
        this.askedAt = s.t; this.phase = "sweep"; this.stepAt = -1;
        this.sweep = { up: false, upAt: 0, wide: false, wideAt: 0, down: false, cut: null };
        this.lifted = { left: false, right: false };
        this.track = this.tune.tracking && this.limb ? new TrackCheck(this.limb) : null;
        const again = this.part === "sweep" && this.tries;
        const text = this.limb === "legs" ? (again ? LEGS_AGAIN_LINE : this.o.standing ? LEGS_STANDING_LINE : LEGS_SEATED_LINE)
          : again ? SWEEP_AGAIN_LINE : SWEEP_LINE;
        move.say = this.line(text, this.limb === "legs" ? "setup_legs" : "setup_sweep", ["sweep"]);
        break;
      }
      case "sweep": {
        if (this.stepAt < 0) this.stepAt = this.askedAt;
        const f = s.scan?.frame ?? null;
        this.track?.add(s.t, f ? (f.landmarks as never) : null);
        if (f) { if (this.limb === "legs") this.watchLegs(f); else this.watchSweep(f, s.t); }
        const legs = this.limb === "legs";
        // The arms: up and out, then back down (or SETTLE_MS after out wide): a hand cut off at full stretch still counts.
        const back = this.tune.simple
          ? (legs ? this.lifted.left || this.lifted.right : this.sweep.up && (this.sweep.down || s.t - this.sweep.upAt >= SETTLE_MS))
          : legs ? this.lifted.left && this.lifted.right
          : this.sweep.up && this.sweep.wide && (this.sweep.down || s.t - this.sweep.wideAt >= SETTLE_MS);
        if (this.sweep.cut || back || s.t - this.stepAt >= SWEEP_MAX_MS) {
          const v = this.track?.verdict() ?? null;
          if (v) this.trackNotes.push(`${legs ? "legs" : "arms"}: ${v.why ?? "stayed on the body"} (${v.frames} frames)`);
          const problems: SetupProblem[] = this.sweep.cut ? [this.sweep.cut]
            : v && !v.ok ? [legs ? "tracking_legs" : "tracking_arms"]
            : back ? [] : [legs ? "no_legs" : "no_sweep"];
          this.swept = true;
          this.after("sweep", problems, s.t, move);
        }
        break;
      }
      case "fix": {
        // After the fix's line: a while to fix it, placed again and the voice quiet, then that part once more.
        const wait = this.tune.simple ? SIMPLE_FIX_MS : FIX_MS;
        if (s.t - this.stepAt >= wait && s.placed !== false && !s.voice.busy) this.phase = this.part === "look" ? "ask_look" : "ask_sweep";
        break;
      }
      case "closing": {
        if (!s.voice.busy && s.t > this.finishedAt) this.phase = "done";
        break;
      }
    }
    if (move.say && this.spokeAt === null) this.spokeAt = s.t;
    if (events.length) move.events = events;
    return move;
  }

  /** A step ended: on to the next, a fix, or the end. */
  private after(part: Part, problems: SetupProblem[], t: number, move: CoachMove) {
    this.part = part;
    this.lastProblems = problems;
    if (this.tune.simple) {
      for (const p of problems) if (!this.found.includes(p)) this.found.push(p);
      if (!problems.length) { this.close(t, move); return; }
      if (this.tries < this.tune.retries) {
        this.tries++;
        this.phase = "fix"; this.stepAt = t;
        const p = problems[0];
        const legs = this.limb === "legs";
        // The fix and "try again" in one line; the move is asked again after it (MOVE_AGAIN_*).
        const again = this.tries > 1 && this.found.length && this.lastFix === p;
        const text = p === "no_sweep" ? (again ? (this.tries > 2 ? "I haven't seen your arms go up yet." : "I still didn't see your arms go up.") : NOT_MOVED_ARMS_LINE)
          : p === "no_legs" ? (again ? (this.tries > 2 ? "I haven't seen your leg move yet." : "I still didn't see your leg move.") : NOT_MOVED_LEG_LINE)
          : again && this.tries > 2 && FIX_LINES[p] ? `Still not quite. ${FIX_LINES[p]}`
          : (again && STILL_LINES[p]) || FIX_LINES[p] || (legs ? NOT_MOVED_LEG_LINE : NOT_MOVED_ARMS_LINE);
        this.lastFix = p;
        move.say = { text, source: "system", kind: `setup_fix_${p}`, maxWaitMs: CLOSE_WAIT_MS };
        return;
      }
      this.close(t, move);
      return;
    }
    const fixable = problems.filter((p) => FIX_LINES[p]);
    for (const p of problems) if (!this.found.includes(p)) this.found.push(p);
    // v0.142.0 (R13; the replay: "Step back a little…" asked with 4 s left, then "I'll do my best", and the check ran
    // over): a fix is asked only with time left to act on it and look again (FIX_ROOM_MS); else the physio is told.
    const room = this.spokeAt === null ? Infinity : this.spokeAt + this.tune.budgetMs - CLOSE_RESERVE_MS - t;
    if (fixable.length && this.tries < this.tune.retries && room >= FIX_ROOM_MS) {
      this.tries++;
      this.phase = "fix"; this.stepAt = t;
      // v0.141.0 (the whole-start replay): it waits for the line being said, as the others do (it was dropped after 5 s).
      move.say = { text: FIX_LINES[fixable[0]], source: "system", kind: `setup_fix_${fixable[0]}`, maxWaitMs: CLOSE_WAIT_MS };
      return;
    }
    // v0.146.0: the sweep only with time for it to finish; else it is left out and noted for the physio.
    if (part === "look" && this.sweeps && room >= SWEEP_ROOM_MS) { this.phase = "ask_sweep"; return; }
    this.close(t, move);
  }

  private close(t: number, move: CoachMove) {
    this.phase = "closing"; this.finishedAt = t;
    // v0.141.0 (the whole-start replay: "All set" dropped behind the sweep's own line, the check ended in silence).
    const left = this.caveats();
    const text = this.tune.simple ? (left.length ? limitLine(left[0]) : CLEAR_LINE) : left.length ? CAVEAT_LINE : DONE_LINE;
    move.say = { text, source: "system", kind: "setup_done", maxWaitMs: CLOSE_WAIT_MS };
  }

  /** v0.150.0: the simple calibration's one movement, asked (again after a fix). */
  private askSweep(t: number, move: CoachMove) {
    this.askedAt = t; this.phase = "sweep"; this.stepAt = -1;
    this.sweep = { up: false, upAt: 0, wide: false, wideAt: 0, down: false, cut: null };
    this.lifted = { left: false, right: false };
    this.track = this.tune.tracking && this.limb ? new TrackCheck(this.limb) : null;
    const legs = this.limb === "legs";
    const pre = MOVE_TRY_PREFIX[Math.min(this.tries, MOVE_TRY_PREFIX.length) - 1];
    const text = this.tries ? `${pre}: ${legs ? "one leg, then lower it." : "both arms up high, then lower them."}`
      : legs ? (this.o.standing ? MOVE_LEG_STANDING_LINE : MOVE_LEG_SEATED_LINE) : MOVE_ARMS_LINE;
    this.part = "sweep";
    move.say = this.line(text, legs ? "setup_legs" : "setup_sweep", ["sweep"]);
  }

  private lookProblems(sum: ScanSummary): SetupProblem[] {
    const out: SetupProblem[] = [];
    // v0.140.0 (run A-C6F01AAD: every point seen at full confidence, in a kitchen with a white wall, and she asked them
    // to close the curtains, then ran out of time): the light is a problem only when it costs the points. Measured
    // points decide; brightness alone never does.
    const pointsSuffer = sum.visibility !== "good" || sum.meanScore < LIGHT_SCORE;
    if (this.tune.light && sum.lighting === "dark" && pointsSuffer) out.push("dark");
    // Bright behind them: the whole picture too bright, or a share of it blown out (a window: run A-635414C9's 6-11%).
    const glare = this.glare.length ? [...this.glare].sort((a, b) => a - b)[Math.floor(this.glare.length / 2)] : 0;
    if (this.tune.light && pointsSuffer && (sum.lighting === "bright" || glare >= GLARE_SHARE)) out.push("backlight");
    if (sum.visibility === "poor" && !out.includes("dark") && !out.includes("backlight")) out.push("not_seen");
    else if (this.tune.clothing && sum.lighting === "good" && sum.seenPct >= 60 && sum.meanScore < this.tune.clothingScore) out.push("clothing");
    if (this.tune.feet && this.o.feet && this.ankles.n > 0 && this.ankles.seen / this.ankles.n < FEET_SHARE) out.push("feet");
    return out;
  }

  /** The tracking checks' findings, for the log. */
  readonly trackNotes: string[] = [];

  /** The feet at rest in the look, for the leg lift: each ankle's height and the shin's length. */
  private noteFeet(f: NonNullable<Frame>) {
    const lm = f.landmarks;
    const la = lm.left_ankle, ra = lm.right_ankle, lk = lm.left_knee, rk = lm.right_knee;
    if (![la, ra, lk, rk].every((p) => p && (p.score ?? 1) >= SEEN)) return;
    const shin = (Math.hypot(la!.x - lk!.x, la!.y - lk!.y) + Math.hypot(ra!.x - rk!.x, ra!.y - rk!.y)) / 2;
    const b = this.feetBase;
    this.feetBase = b ? { left: (b.left * 3 + la!.y) / 4, right: (b.right * 3 + ra!.y) / 4, shin: (b.shin * 3 + shin) / 4 } : { left: la!.y, right: ra!.y, shin };
  }

  /** Each foot (or heel) lifted LIFT shins above where it rested; a foot at the picture's edge is cut off. */
  private watchLegs(f: NonNullable<Frame>) {
    const lm = f.landmarks;
    for (const side of ["left", "right"] as const) {
      const a = lm[`${side}_ankle`];
      if (!a || (a.score ?? 1) < SEEN) continue;
      if (a.y >= 1 - EDGE && !this.sweep.cut) this.sweep.cut = "feet";
      if (!this.feetBase) { this.noteFeet(f); continue; }
      if (this.feetBase[side] - a.y > LIFT * this.feetBase.shin) this.lifted[side] = true;
    }
  }

  /** The hands up high (above the nose) and out wide (well past the shoulders); a hand or elbow at an edge is cut off. */
  private watchSweep(f: NonNullable<Frame>, t: number) {
    const lm = f.landmarks;
    const ls = lm.left_shoulder, rs = lm.right_shoulder, nose = lm.nose;
    if (!ls || !rs) return;
    const sw = Math.abs(ls.x - rs.x) || 0.1;
    const mid = (ls.x + rs.x) / 2;
    const topY = nose && (nose.score ?? 1) >= SEEN ? nose.y : Math.min(ls.y, rs.y) - sw * 0.6;
    for (const k of ARM_POINTS) {
      const p = lm[k];
      if (!p) continue;
      const edge = p.y <= EDGE ? "cut_top" : p.x <= EDGE ? "cut_left" : p.x >= 1 - EDGE ? "cut_right" : null;
      // Only while reaching (above the shoulders, or out past them): resting hands at the bottom edge don't count.
      const reaching = p.y < Math.min(ls.y, rs.y) || Math.abs(p.x - mid) > sw * 1.2;
      if (edge && reaching && !this.sweep.cut) this.sweep.cut = edge;
    }
    const wr = ["left_wrist", "right_wrist"].map((k) => lm[k]).filter((p): p is NonNullable<typeof p> => !!p && (p.score ?? 1) >= SEEN);
    if (!this.sweep.up && wr.length === 2 && wr.every((p) => p.y < topY)) { this.sweep.up = true; this.sweep.upAt = t; }
    if (!this.sweep.wide && wr.length === 2 && wr.every((p) => Math.abs(p.x - mid) > sw * 1.3 && p.y < Math.max(ls.y, rs.y) + sw * 0.5)) {
      this.sweep.wide = true; this.sweep.wideAt = t;
    }
    if (this.sweep.wide && wr.length === 2 && wr.every((p) => p.y > Math.max(ls.y, rs.y) + sw * 0.3 && Math.abs(p.x - mid) < sw * 1.2)) this.sweep.down = true;
    // v0.150.0: the simple move is up and back down (no out wide): down is the hands below the shoulders again.
    if (this.tune.simple && this.sweep.up && wr.length === 2 && wr.every((p) => p.y > Math.max(ls.y, rs.y) + sw * 0.3)) this.sweep.down = true;
  }

  /** The problems still there at the end (the last try's), for the physio. */
  caveats(): SetupProblem[] {
    // v0.142.0: out of time before the body was looked at is "not seen" whatever phase it ended in (it read as passed).
    if (this.phase === "quiet" || this.phase === "env" || this.phase === "ask_look" || (this.phase === "look" && !this.results.length)
      || (this.outOfTime && !this.results.length)) return this.outOfTime ? ["not_seen"] : [];
    const left = this.lastProblems.filter((p) => (p !== "no_sweep" && p !== "no_legs") || this.sweeps);
    // v0.146.0: the movement part never seen (left out for time, or the time ran out first) is never "All set".
    const none: SetupProblem = this.limb === "legs" ? "no_legs" : "no_sweep";
    if (this.sweeps && !this.swept && !this.quietPassed && !left.includes(none)) left.push(none);
    return left;
  }

  report(t: number): SetupCheckReport {
    const caveats = this.caveats();
    return { passed: !caveats.length, problems: [...this.found], caveats, tries: this.tries, ms: this.startedAt === null ? 0 : t - this.startedAt, outOfTime: this.outOfTime,
      quiet: this.quietPassed, changed: this.changedWhy };
  }

  done(): boolean { return this.phase === "done"; }

  /** The start's time limit ran out: it ends with what it has. False if already done. */
  timeUp(): boolean {
    if (this.phase === "done") return false;
    this.outOfTime = true;
    this.phase = "done";
    return true;
  }

  outcome(): string {
    const c = this.caveats();
    if (this.quietPassed) return "all set, the same as last time (checked quietly)";
    return `${this.changedWhy ? `not the same as last time (${this.changedWhy}): ` : ""}${c.length ? `done with ${c.map((p) => PROBLEM_WORDS[p]).join(", ")}` : "all set"}${this.tries ? ` (${this.tries} fix${this.tries > 1 ? "es" : ""} asked)` : ""}${this.outOfTime ? ", out of time" : ""}`;
  }

  caption(): string {
    return this.phase === "quiet" ? "Checking I can see you"
      : this.phase === "env" ? "Checking your space"
      : this.phase === "sweep" || this.phase === "ask_sweep"
        ? (this.tune.simple ? (this.limb === "legs" ? "Straighten one leg, then lower it" : "Raise both arms up high, then lower them")
          : this.limb === "legs" ? "Lift one foot, then the other" : "Reach up high, then out wide")
      : this.phase === "fix" ? "Let's fix that, then check again" : "Checking I can see you";
  }

  private line(text: string, kind: string, phases: Phase[]): CoachLine {
    // Not urgent: it waits for a line being said to end (run A-76586AA2: set-up lines cut each other), up to 8 s.
    return { text, source: "system", kind, maxWaitMs: 8000, validWhile: () => phases.includes(this.phase) };
  }
}

/** The middle reading (by size): one odd frame doesn't decide. */
function middle(list: BodyReading[]): BodyReading {
  return [...list].sort((a, b) => (a.torso ?? a.shoulderW) - (b.torso ?? b.shoulderW))[Math.floor(list.length / 2)];
}

const inPicture = (f: NonNullable<Frame>, k: string) => {
  const p = f.landmarks[k];
  return !!p && (p.score ?? 1) >= SEEN && p.x > EDGE && p.x < 1 - EDGE && p.y > EDGE && p.y < 1 - EDGE;
};
