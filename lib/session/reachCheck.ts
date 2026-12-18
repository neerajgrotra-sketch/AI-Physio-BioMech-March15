// ============================================================
// lib/session/reachCheck.ts
// ============================================================
// The range check: one guided raise of each arm before its first exercise
// (the owner's idea, v0.12.0). "Lift your right arm forward, as high as is
// comfortable, and hold it there." Not a rep and not judged. It tells us,
// before rep 1:
//   - the patient's comfortable range today (saved for the physio),
//   - where their hand really is when the measured angle makes the target,
//     so the hand circle is right from the first rep (it used to start too
//     low and only move once the target had been reached once),
//   - how the measured angle compares with BlazePose's 3D estimate for this
//     person and camera (`AngleBias`), for the circle when the target isn't
//     reached.
// "Comfortable", not "as high as you can": these are rehab patients.
//
// v0.71.0 (run A-8A613FCB, the owner: "if Leena is asking for calibration a certain way and the patient does it
// differently, why is calibration accepted at all?"): the check has rules, and a lift that breaks one is never
// learned from. First the patient rests the way they will rest between lifts and keeps still (`rest` step, the
// resting baseline is taken then); then the lift must be the asked arm only (`wrong_arm`, `both_arms`), forward when
// asked forward (`sideways`, the elbow's sideways share and the 3D plane both out to the side) or out to the side when
// asked out (`in_front`), with the elbow straight (`bent`), held still at the top (`unsteady`) and lowered back to
// rest. Each broken rule is said at once (a correction, never dropped) and the lift is asked again; after
// `MAX_FAILS` the usual settings are used and nothing is learned. v0.113.0: no rule is refused again until the last
// refusal's line is over (`refusalSaid`) and the arms are back down; a lift that breaks one meanwhile counts for
// nothing and is asked again silently. A forward reference that already reads out to the
// side is never kept (`refsRejected`). Every attempt is kept (`attempts`) for the physio.
// Pure: the screen feeds it frames and speaks what it returns. Tested by
// reachCheck.test.ts.
// ============================================================

import { abdArmVerdict, ABD_MID_HI, ABD_MID_LO, OUT_SIDE, type AbdSample } from "@/lib/interpreter/liftPath";

export type ReachStage = "intro" | "up" | "hold" | "down" | "done";
export type HandOffset = { dx: number; dy: number };
export type Arm = "right" | "left";
export type ArmForm = { plane: number | null; elbow: number | null };
export type ReachSample = {
  off: HandOffset | null; straight: boolean; elev3d: number | null;
  plane3d?: number | null; elbow3d?: number | null; // BlazePose 3D form readings, for this arm's references
  arms?: Partial<Record<Arm, ArmForm>>;            // both arms at once (a both-arms check)
  /** v0.19.1, out-to-the-side checks: each arm's elevation and sideways share (liftPath.ts), to tell a forward lift. */
  abd?: Partial<Record<Arm, { elev: number | null; out: number | null }>>;
  /** v0.71.0, one-arm checks: the other arm's reading (same scale), for the wrong-arm and both-arms rules. */
  other?: number | null;
  /** v0.71.0: the exercise's resting baseline has been taken (the rest step waits for it). Undefined = yes. */
  baselineReady?: boolean;
};

/** v0.71.0: how each lift went. "ok" and "small" are learned from; the rest are broken rules. */
export type AttemptOutcome = "ok" | "small" | "wrong_arm" | "both_arms" | "sideways" | "in_front" | "bent" | "unsteady";
export type ReachAttempt = { n: number; outcome: AttemptOutcome; peak: number | null; ms: number };
/** v0.71.0: the rest step: where the arm (and the other arm) rested, whether they were still, how long it took. */
export type RestStep = { arm: number | null; other: number | null; still: boolean; ms: number;
  /** v0.94.0: taken as it was because Leena's look said the arms were resting naturally (a stuck set-up). */
  accepted?: boolean };
export type BrokenRule = Exclude<AttemptOutcome, "ok" | "small">;
/** v0.94.0: what Leena may do to a stuck calibration (lib/setup/stuck.ts chooses). */
export type StuckReachMove = "accept_rest" | "standard" | "show_again";
export type ReachResult = {
  peak: number | null;        // highest measured angle (the scale reps are judged on)
  peak3d: number | null;      // BlazePose's 3D estimate at the top, when it had one
  reached: boolean;           // the peak made the exercise's target
  skipped: null | "no_lift" | "stuck" | "time" | BrokenRule;  // never lifted; "stuck" (v0.94.0): Leena's look chose the usual settings; or (v0.71.0) a rule broken `MAX_FAILS` times (the last one):
  // nothing is learned and the usual settings are used
  /** v0.55.0: only small lifts, twice (under `REAL_LIFT_DEG` above where the arm rested); the peak is still the range. */
  small: boolean;
  /** v0.55.0: where the arm rested before the lift (measured), or null. */
  rest: number | null;
  offsets: HandOffset[];      // hand positions when the measured angle was at the target, straight arm
  bias: number | null;        // median (3D - measured) near the top
  forwardRef: number | null;  // this arm's 3D plane reading lifted forward, today (median near the top)
  straightRef: number | null; // this arm's 3D elbow reading held straight, today
  /** Per arm (both arms on a both-arms check): the plane and elbow readings near the top. */
  refs: Partial<Record<Arm, ArmForm>>;
  /** v0.71.0: every lift, in order, with what it was judged. */
  attempts: ReachAttempt[];
  restStep: RestStep | null;
  /** v0.71.0: whether the arm came back down to rest after the lift (null: not got that far). */
  lowered: "fully" | "not_fully" | null;
  /** v0.71.0: a form reference refused because it can't be right (a "forward" plane already out to the side). */
  refsRejected: string | null;
};

/** v0.17.0: forward raises and abduction, one arm or both. */
export type ReachKind = "forward" | "side";
function words(kind: ReachKind, side: Arm | "both") {
  const arm = side === "both" ? "both arms" : `your ${side} arm`;
  const how = kind === "forward" ? "forward" : side === "both" ? "out to the sides" : "out to the side";
  return {
    // v0.22.1 (the owner: patients couldn't tell the check from the exercise): say it isn't counted.
    // v0.34.0 (the owner: "Leena needs to explain like a coach what is happening"): she says what the calibration is for.
    // v0.44.4 (run A-6853436F, the owner: she was already raising her arms as the calibration began): she explains
    // first with her arms down, then shows it once ("watch me"), then asks the patient to follow (`invite`).
    explain: `Before we start the exercises, a quick calibration. It isn't counted. I just want to see how ${side === "both" ? "your arms move" : `your ${side} arm moves`} today, so I can guide you properly.`,
    watch: "Watch me first.",
    invite: `Now you. Lift ${arm} ${how}, as high as is comfortable, and hold it there.`,
    remind: `Whenever you're ready: lift ${arm} ${how}, as high as is comfortable.`,
    // v0.55.0 (station set-up): the second arm, and a re-check, are asked for briefly (no explanation, no demonstration).
    brief: side === "both"
      ? `Now both arms. Lift them ${how}, as high as is comfortable, and hold them there.`
      : `Now ${arm}. Lift it ${how}, as high as is comfortable, and hold it there.`,
    // v0.55.0: said what was seen, honestly, never a silent skip.
    small: side === "both"
      ? `That was only a small lift. Once more, if you can: lift both arms ${how}, as high as is comfortable.`
      : `That was only a small lift. Once more, if you can: lift ${arm} ${how}, as high as is comfortable.`,
    noLift: `I didn't see ${side === "both" ? "your arms" : arm} lift, so I'll use the usual settings for now.`,
    // v0.63.2 (run A-C6F01AAD, the owner shook his arm about and it was taken as his range): a lift must be held still.
    steady: `That was a bit quick for me to measure. Lift ${side === "both" ? "both arms" : arm} ${how} slowly, and hold ${side === "both" ? "them" : "it"} still at the top for a moment.`,
    unsteady: `I couldn't get a steady reading, so I'll use the usual settings for now, and learn as we go.`,
    // v0.71.0: the rules.
    rest: side === "both"
      ? "First, rest your arms the way you'll rest them between lifts, on your lap or by your sides, and keep them still for a moment."
      : `First, rest both arms the way you'll rest them between lifts, on your lap or by your sides, and keep them still for a moment.`,
    restBrief: "Arms resting first, and keep them still.",
    still: "Keep your arms still for a moment, please.",
    // v0.114.0 (run A-880C2AA6: resting with the hand at the chin, never still, and her look thought something was held).
    handsDown: "Rest your hands down, on your lap or by your sides, not up by your face.",
    wrongArm: side === "both" ? "" : `That's your ${side === "right" ? "left" : "right"} arm. Rest it down, and lift your ${side} arm, like me.`,
    bothArms: side === "both" ? "" : `Just your ${side} arm, please. Rest your ${side === "right" ? "left" : "right"} arm down, and lift only your ${side} arm.`,
    sideways: `That went out to the side. Lower your arm, and lift it straight in front of you, like me.`,
    bent: `Keep your arm straight, all the way up, like me. Lower it, and lift again with a straight arm.`,
    lower: side === "both" ? "And all the way down, to rest your arms." : "And all the way down, to rest your arm.",
    standard: "No problem. I'll use the standard settings for now, and learn as we go.",
    // v0.94.0: shown again after a look at a stuck check.
    again: "Let me show you once more. Watch me first.",
  };
}
/** Every line the check can say for a movement, to make them ahead on Begin. */
export function reachLines(kind: ReachKind, side: Arm | "both"): string[] {
  const w = words(kind, side);
  return [w.explain, w.watch, w.invite, w.remind, w.brief, w.small, w.noLift, w.steady, w.unsteady,
    w.rest, w.restBrief, w.still, w.handsDown, w.wrongArm, w.bothArms, w.sideways, w.bent, w.lower, w.standard, w.again].filter(Boolean);
}

const side2 = (side: Arm | "both") => side === "both"
  ? "That looked like a forward lift. Once more, please: lift both arms out to the sides, like the guide."
  : "That looked like a forward lift. Once more, please: lift it out to the side, like the guide.";

/** v0.28.6 (the owner: "bring it down" came seconds too late, and nothing said to hold): the lines said at the top,
 *  made ahead on Begin (SessionRunner preloads REACH_TIMED_LINES) and said over anything still playing (`urgent`).
 *  v0.44.4 (run A-6853436F: "Yes, I can see you properly now. And slowly down." took 5.7 s and the arms were down
 *  1.5 s into it): "slowly down" is short and said only while the arm is still up; the thanks comes once it is down. */
export const REACH_HOLD_LINE = "Hold it there. I'm taking a scan.";
export const REACH_DOWN_LINE = "Lovely. And slowly down.";
export const REACH_DONE_LINE = "That's it, thank you. I can see you properly now.";
export const REACH_DONE_LOWER_LINE = "Thank you. That's your comfortable range today, and we'll work towards a little higher.";
export const REACH_TIMED_LINES = [REACH_HOLD_LINE, REACH_DOWN_LINE, REACH_DONE_LINE, REACH_DONE_LOWER_LINE];

/** What kind of line `update` last returned (the conductor checks each kind is still right as it starts playing). */
export type ReachLine = "explain" | "watch" | "invite" | "remind" | "giveup" | "hold" | "down" | "done" | "retry"
  | "rest" | "still" | "correction" | "lower";

/** The steps before the lift (v0.44.4): wait for the voice, explain (arms down), show it once, then ask. */
export type IntroStep = "wait" | "explain" | "rest" | "demo" | "invite";
export const EXPLAIN_MIN_MS = 1500; // the explanation is at least this long, then waits until it has been said
export const DEMO_MOVE_MS = 4500;   // the one demonstration: up 1.5 s, at the top 1.8 s, down 1.2 s
export const DEMO_MIN_MS = 5000;    // ...then a moment's pause before "now you"
export const INVITE_UP_MS = 1500;   // while asking, she lifts and holds at the top for them to copy

/**
 * Where Leena's arm is during the quick check, as a share of the target (0 rest .. 1 at the target). v0.29.0: she
 * leads rather than copies. v0.44.4: arms down while she explains, one demonstration, then up and held at the top
 * while she asks; at the top with the patient; lowered over `DOWN_GUIDE_MS`.
 */
export const DEMO_CYCLE_MS = 5500;
export const DOWN_GUIDE_MS = 1300;
const ease = (x: number) => 0.5 - 0.5 * Math.cos(Math.PI * Math.max(0, Math.min(1, x)));
function demoShape(t: number): number {
  return t < 1500 ? ease(t / 1500) : t < 3300 ? 1 : t < DEMO_MOVE_MS ? 1 - ease((t - 3300) / 1200) : 0;
}
export function guideReachLift(stage: ReachStage, msInStage: number, step: IntroStep = "demo"): number {
  if (stage === "intro") {
    if (step === "wait" || step === "explain" || step === "rest") return 0;
    if (step === "invite") return ease(msInStage / INVITE_UP_MS);
    return demoShape(msInStage);
  }
  if (stage === "up") return Math.max(0.6, ease(Math.min(1, msInStage / 600)));
  if (stage === "hold") return 1;
  if (stage === "down") return 1 - ease(msInStage / DOWN_GUIDE_MS);
  return 0;
}

export const STEADY_MS = 1200;   // at the top, steady this long...
export const HOLD_MS = 1500;     // ...then held this long, then "and slowly down"
export const STEADY_BAND = 5;    // within this of the peak counts as steady
export const REMIND_MS = 12000;  // no lift yet: say it once more
export const GIVE_UP_MS = 25000; // still no lift: carry on without it
/** v0.118.0 (run A-22AEC991, the fourth): back in place while waiting for the lift, at least this long before giving up. */
export const RESUME_GRACE_MS = 10000;
export const DOWN_MS = 7000;     // lowering takes at most this long
export const NEAR_TARGET = 5;    // hand positions are noted within this of the target
export const MIN_REF_SAMPLES = 8; // frames near the top needed for the form references
/** v0.55.0: a lift starts this far above where the arm rested (or at the exercise's start line, when that is more,
 *  up to `LIFT_ABOVE_REST_MAX` above the rest), and counts as a real lift `REAL_LIFT_DEG` above the rest... */
export const LIFT_ABOVE_REST = 20;
export const LIFT_ABOVE_REST_MAX = 35;
/** ...the start + 15 (the steady-at-the-top rule). A lift that falls back below the start before that, lasting at
 *  least `SMALL_LIFT_MS`, is a small lift: asked once more, then taken as the range. */
export const SMALL_LIFT_MS = 400;
/** v0.63.2 (run A-C6F01AAD): a lift is measured only once the arm has been still at the top (within `STEADY_BAND`) this
 *  long. Shaking the arm about reached 62° and came straight down, and was taken as the range; now it is asked again
 *  ("slowly, and hold it still"), and a second unsteady lift records nothing (`skipped` "unsteady"). */
export const MEASURE_MS = 700;

/** v0.71.0, the rest step: both arms within `REST_BAND` for `REST_MS`; "keep still" after `REST_NAG_MS` (at most
 *  twice); after `REST_GIVE_MS` she carries on (recorded as not still). */
export const REST_MS = 3000;
export const REST_BAND = 6;
/** v0.73.1: the frames left out at each end when judging still (a glitch frame or two; a real move lasts longer). */
export const REST_TRIM = 2;
/** v0.93.1 (run A-635414C9): and at least this share of the frames at each end. Facing the camera, an arm resting
 *  still reads within about ±5° frame to frame, so the full spread of 90 frames passed the band only by luck: Leena
 *  said "keep still" to a still arm. Without the odd frames either end it is the arm; a real move still widens it. */
export const REST_TRIM_SHARE = 0.1;
/** ...but no more than this many frames (0.2 s), so a real move after a long still spell is never trimmed away. */
export const REST_TRIM_MAX = 6;
export const REST_NAG_MS = 8000;
/** v0.114.0 (run A-880C2AA6, the arm "resting" at 45-80° with the elbow at 46-62°, the hand at the chin): an elbow
 *  bent closer than this (3D) in at least `HAND_UP_SHARE` of the rest step's last `REST_MS` is a hand up by the face or
 *  shoulder, and the nag asks for the hands down instead of "keep still". A hand on the lap keeps the elbow far more open. */
export const HAND_UP_ELBOW = 75;
export const HAND_UP_SHARE = 0.6;
export const REST_GIVE_MS = 20000;
/** The other arm `WRONG_RISE` above where it rested for `WRONG_MS` is the wrong arm (before the lift) or both arms. */
export const WRONG_RISE = 25;
export const WRONG_MS = 500;
/** Bent at the top: at least `BENT_MIN_FRAMES` frames near the peak, `BENT_SHARE` of them with the elbow bent. */
export const BENT_MIN_FRAMES = 20;
export const BENT_SHARE = 0.6;
/** v0.117.0 (run A-22AEC991): a small lift's top this many frames, `BENT_SHARE` of them bent (or the elbow under
 *  `SMALL_BENT_ELBOW` in 3D), is a hand brought up to the chin, not a small lift. */
export const SMALL_BENT_MIN_FRAMES = 10;
export const SMALL_BENT_ELBOW = 120;
/** Lowered: back within `LOWER_WITHIN` of where it rested. */
export const LOWER_WITHIN = 15;
/** Broken rules before she uses the usual settings. */
export const MAX_FAILS = 2;
/** v0.113.0 (run A-AF4BADA2): after a refusal, no other until its line is over (`refusalSaid`) and the arms are back
 *  down. With no word from the voice (a replay, a test), the line counts as over this long after the refusal: a
 *  correction waits up to 10 s to be said (calibrate.ts) and takes ~5 s. */
export const HEARD_MAX_MS = 15000;
/** The default path limit (the sideways allowance 75 less the path margin 15, liftPath.ts). */
export const DEFAULT_PATH_LIMIT = 60;

/**
 * v0.71.0: forward or out to the side, for a forward check: from where the arm passed shoulder height, the elbow's
 * sideways share (`out`, 2D) and the 3D plane. Both must say "side" when both are there (a forward raise's share can
 * read up to 0.75, the plane swings with the posture); either alone decides when it is the only one.
 */
export function forwardVerdict(samples: AbdSample[], pathLimit = DEFAULT_PATH_LIMIT): "forward" | "side" | null {
  const outs = samples.map((x) => x.out).filter((x): x is number => x !== null);
  const planes = samples.map((x) => x.plane).filter((x): x is number => x !== null);
  const mid = (v: number[]) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)];
  const byOut = outs.length >= 4 ? (mid(outs) >= OUT_SIDE ? "side" : "forward") : null;
  const byPlane = planes.length >= 4 ? (mid(planes) > pathLimit ? "side" : "forward") : null;
  if (byOut && byPlane) return byOut === "side" && byPlane === "side" ? "side" : "forward";
  return byOut ?? byPlane;
}

/** v0.71.0: a forward reference that already reads beyond the path limit is a side lift's, never kept. */
export const plausibleForward = (plane: number | null, pathLimit = DEFAULT_PATH_LIMIT) => plane === null || plane <= pathLimit;

const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};

export class ReachCheck {
  /** v0.24.1: the arm is up and steady, or being held: the body scan plays now (the "calibration" patients see). */
  // (Steady since half a second: while rising every frame is the highest yet, which also starts the steady timer.)
  get atTop(): boolean {
    return this.stage === "hold" || (this.stage === "up" && this.steadySince !== null && this.lastNow - this.steadySince >= 500);
  }
  private lastNow = 0;
  /** The last line returned should be said at once, over anything still playing (the hold count, "slowly down"). */
  urgent = false;
  /** The kind of the last line returned (null when the last frame said nothing). */
  lastLine: ReachLine | null = null;
  private holdSaid = false;

  stage: ReachStage = "intro";
  /** v0.44.4: where the check is before the lift. */
  introStep: IntroStep = "wait";
  private stepAt: number;
  private stageAt: number;
  private began: number;
  private created: number;
  private reminded = false;
  private peak: number | null = null;
  private peak3d: number | null = null;
  private steadySince: number | null = null;
  private holdSince: number | null = null;
  private downSince: number | null = null;
  private offsets: HandOffset[] = [];
  private diffs: number[] = [];
  private planes: number[] = [];
  private elbows: number[] = [];
  private armPlanes: Record<Arm, number[]> = { right: [], left: [] };
  private armElbows: Record<Arm, number[]> = { right: [], left: [] };
  private skipped: ReachResult["skipped"] = null;
  // v0.19.1 (run A-121F5771): an out-to-the-side check accepted a forward lift.
  private abd: Record<Arm, AbdSample[]> = { right: [], left: [] };
  private retried = false;
  private restSamples: number[] = [];
  private smallTries = 0;
  private small = false;
  private steadyBest = 0;     // the longest the arm was still at the top in this lift (ms)
  private needDown = false;   // after a "once more": the arm must come back down before a new lift counts
  // v0.71.0: the rules.
  /** The last line returned is a correction (a broken rule): said at once, as a correction, never dropped. */
  correction = false;
  /** Goes up every frame the arms are not (yet) still in the rest step: the screen takes the resting baseline again. */
  restRestarts = 0;
  private restSince: number | null = null;
  private restWin: { m: number[]; o: number[] } = { m: [], o: [] };
  private restTail: { t: number; m: number; o: number; up?: boolean }[] = [];
  private restNags = 0;
  /** v0.114.0: rest-step nags that asked for the hands down (a hand up by the face). */
  handUpNags = 0;
  private restNagAt = 0;
  private restStep: RestStep | null = null;
  private otherSamples: number[] = [];
  private otherRestFixed: number | null = null;
  private wrongSince: number | null = null;
  private fwd: AbdSample[] = [];
  private topFrames = 0;
  private bentFrames = 0;
  private smallTop = 0;
  private smallBent = 0;
  private fails = 0;
  private attempts: ReachAttempt[] = [];
  private lowerAsked = false;
  private lowered: ReachResult["lowered"] = null;
  private liftAt = 0;
  /** v0.113.0: the last line returned is a refusal (a broken rule, asked again); `refusalN` names it for `refusalSaid`. */
  refusal = false;
  refusalN = 0;
  /** v0.113.0: a refusal's line not yet over, or the arms not yet back down since: no refusal now. */
  private refuseHold = false;
  private refusalHeard = false;
  private refusedAt = 0;
  /** v0.94.0: a move chosen after Leena's look at a stuck set-up, carried out on the next frame she may speak. */
  private pending: StuckReachMove | null = null;

  constructor(
    /** `brief`: the second arm, or a re-check: asked for at once, without the explanation and demonstration. */
    private o: { side: Arm | "both"; start: number; target: number; nowMs: number; kind?: ReachKind; brief?: boolean;
      /** v0.71.0: the rest step first (default on). */
      rest?: boolean;
      /** v0.71.0: the sideways limit on the way up (liftPath `pathLimit` of the patient's allowance). */
      pathLimit?: number }
  ) {
    this.began = o.nowMs;
    this.created = o.nowMs;
    this.stepAt = o.nowMs;
    this.stageAt = o.nowMs;
  }

  /** Where this arm rested before the lift (the median of the frames before it), once seen. */
  get rest(): number | null { return this.restSamples.length >= 5 ? median(this.restSamples) : null; }
  /** Where the other arm rested (one-arm checks), once seen. */
  get otherRest(): number | null { return this.otherRestFixed ?? (this.otherSamples.length >= 5 ? median(this.otherSamples) : null); }
  /** The lift line: `LIFT_ABOVE_REST` above the rest, or the exercise's start line when that is higher (but no more than
   *  `LIFT_ABOVE_REST_MAX` above the rest: the start line came from the exercise's arm, which may be the other one). */
  get start(): number {
    const r = this.rest;
    return r === null ? this.o.start : Math.max(r + LIFT_ABOVE_REST, Math.min(this.o.start, r + LIFT_ABOVE_REST_MAX));
  }
  get target(): number { return this.o.target; }

  /** v0.94.0: broken rules so far, and "keep still" nags in the rest step (the stuck watch reads them). */
  get failCount(): number { return this.fails; }
  get restNagCount(): number { return this.restNags; }
  get inRestStep(): boolean { return this.stage === "intro" && this.introStep === "rest"; }

  /**
   * v0.94.0: carry out a move chosen after Leena's look at a stuck set-up. "accept_rest": the rest step ends with the
   * arms where they are now; "standard": the check ends with the usual settings (nothing learned, `skipped` "stuck");
   * "show_again": back to her demonstration. False when the move doesn't fit the check's step now.
   */
  /**
   * v0.99.0 (docs/LEENA.md Part 7 A2): the start budget ran out (lib/conductor/startBudget.ts): the check ends with the
   * usual settings, as a "standard" move does, recorded as `skipped` "time". False when it has already ended.
   */
  timeUp(): boolean {
    if (this.stage === "done") return false;
    this.pending = "standard";
    this.outOfTime = true;
    return true;
  }
  private outOfTime = false;

  /**
   * v0.104.1 (run A-22AEC991): the patient was out of place (placement lost: the arm out of the picture, gone) for
   * `ms`: the check's clocks stop meanwhile, so it doesn't give up or nag for time it couldn't see them, and anything
   * measured mid-movement starts over (the rest step's stillness, a lift's steady top and hold).
   */
  pause(ms: number): void {
    if (ms <= 0 || this.stage === "done") return;
    this.stepAt += ms; this.stageAt += ms; this.began += ms; this.created += ms; this.lastNow += ms;
    this.restNagAt += ms; this.liftAt += ms; this.refusedAt += ms;
    // Mid-lift: the hold and the way down start again from now (they read the clock unchecked in those stages).
    this.steadySince = null; this.wrongSince = null;
    this.holdSince = this.stage === "hold" ? this.lastNow : null;
    this.downSince = this.stage === "down" ? this.lastNow : null;
    this.restSince = null; this.restWin = { m: [], o: [] }; this.restTail = [];
    // v0.118.0 (run A-22AEC991, the fourth): placed again 23 s into the wait for a lift, "That's better. Carry on when
    // you're ready." was followed at once by "I didn't see your left arm lift": the patient had no time to lift.
    if (this.stage === "intro" && this.introStep === "invite") this.began = Math.max(this.began, this.lastNow - GIVE_UP_MS + RESUME_GRACE_MS);
  }

  act(move: StuckReachMove): boolean {
    if (this.stage === "done") return false;
    if (move === "accept_rest" && !this.inRestStep) return false;
    if (move === "show_again" && this.stage !== "intro" && this.stage !== "up") return false;
    this.pending = move;
    return true;
  }

  /**
   * v0.113.0 (run A-AF4BADA2: "That's your right arm…" was refused a second time 1.5 s into being said, before the
   * patient could act on it): refusal `n`'s line is over (said, or cut or dropped: the voice's `onDone`). From then, once
   * the arms are back down, a broken rule is refused again.
   */
  refusalSaid(n: number): void {
    if (n === this.refusalN) this.refusalHeard = true;
  }
  /** v0.113.0: a refusal is being waited out (its line, then the arms down). */
  get refusing(): boolean { return this.refuseHold; }

  /** Leena's arm now (0 rest .. 1 at the target), on the same clock as `update`. */
  guideLift(nowMs: number): number {
    return guideReachLift(this.stage, nowMs - (this.stage === "intro" ? this.stepAt : this.stageAt), this.introStep);
  }

  private go(stage: ReachStage, nowMs: number) {
    if (stage !== this.stage) this.stageAt = nowMs;
    this.stage = stage;
  }

  private step(step: IntroStep, nowMs: number) {
    this.introStep = step;
    this.stepAt = nowMs;
  }

  /** Feed one frame; returns a line to say now, or null. `canSpeak`: nothing else is talking. */
  update(nowMs: number, metric: number | null, s: ReachSample, canSpeak = true): string | null {
    this.lastLine = null;
    const line = this.next(nowMs, metric, s, canSpeak);
    if (line === null) this.lastLine = null;
    return line;
  }

  private said(kind: ReachLine, text: string): string { this.lastLine = kind; return text; }

  private next(nowMs: number, metric: number | null, s: ReachSample, canSpeak: boolean): string | null {
    this.lastNow = nowMs;
    this.urgent = false;
    this.correction = false;
    this.refusal = false;
    // v0.113.0: the last refusal's line is over and the arms are back down: a broken rule may be refused again.
    if (this.refuseHold && (this.refusalHeard || nowMs - this.refusedAt >= HEARD_MAX_MS)
      && metric !== null && metric < this.start && this.otherDown(s)) this.refuseHold = false;
    const w = words(this.o.kind ?? "forward", this.o.side);
    if (this.stage === "done") return null;
    if (this.pending && canSpeak && this.pending !== "accept_rest") {
      const move = this.pending; this.pending = null;
      if (move === "standard") {
        this.skipped = this.outOfTime ? "time" : "stuck";
        this.peak = null; this.peak3d = null; this.offsets = []; this.diffs = [];
        this.planes = []; this.elbows = []; this.armPlanes = { right: [], left: [] }; this.armElbows = { right: [], left: [] };
        this.go("done", nowMs);
        return this.said("giveup", w.standard);
      }
      const keep = this.retried;
      this.restart(nowMs);
      this.retried = keep;
      this.step("demo", nowMs);
      return this.said("watch", w.again);
    }
    if (this.stage === "intro") {
      const inStep = nowMs - this.stepAt;
      // Where the arm rests, from the frames before any lift (an arm already well up is left out).
      // v0.73.1 (run A-CE8C439D): a ceiling that doesn't follow the rest. Measured from the rest alone, a moment with
      // the arms hanging (0-10°) set the rest low, and the arms back on the lap (47°) were never taken again.
      if (!this.restStep && metric !== null && (metric < this.o.start + 10 || (this.rest !== null && metric < this.rest + LIFT_ABOVE_REST))) {
        this.restSamples = [...this.restSamples, metric].slice(-40);
      }
      if (this.otherRestFixed === null && s.other != null && (s.other < this.o.start + 10 || (this.otherRest !== null && s.other < this.otherRest + WRONG_RISE))) {
        this.otherSamples = [...this.otherSamples, s.other].slice(-40);
      }
      // v0.71.0: the wrong arm, before the lift (copying her with the other arm): said at once, and asked again.
      if ((this.introStep === "demo" || this.introStep === "invite") && !this.needDown && this.otherUp(nowMs, s, metric === null || metric < this.start)) {
        return this.fail("wrong_arm", nowMs, w);
      }
      // Lifting once she has started to explain (an eager patient, or copying her demonstration): go with it.
      // (Not before where it rests is known, or a second has passed: a brief check asks at once, and a hand resting on
      // the desk above the other arm's start line read as a lift.)
      const restKnown = this.rest !== null || nowMs - this.created >= 1000;
      // v0.63.2 (the owner: "I thought I have to follow Leena's pace"): not while she is still explaining. From her
      // demonstration on (copying her) or the ask.
      // v0.73.1 (run A-CE8C439D): the other arm is "down" when it is no longer up (the same line as the wrong-arm rule).
      // Half that line, against a rest read too low, was never reached: the check waited for nothing, said nothing when
      // the left arm was lifted, ignored the right arm's lift to 115° and gave up with "I didn't see your right arm lift".
      if (this.needDown && metric !== null && metric < this.start && this.otherDown(s)) this.needDown = false;
      if ((this.introStep === "demo" || this.introStep === "invite") && !this.needDown && restKnown && metric !== null && metric >= this.start) {
        this.go("up", nowMs); this.liftAt = nowMs;
      }
      else if (this.introStep === "wait") {
        if (!canSpeak) return null;        // the line before (placement, "let's begin") is still being said
        if (this.o.rest !== false && this.o.brief) {
          this.step("rest", nowMs);
          return this.said("rest", w.restBrief);
        }
        if (this.o.brief) {
          this.step("invite", nowMs);
          this.began = nowMs;
          return this.said("invite", w.brief);
        }
        this.step("explain", nowMs);
        return this.said("explain", w.explain);
      } else if (this.introStep === "explain") {
        if (inStep < EXPLAIN_MIN_MS || !canSpeak) return null;
        if (this.o.rest !== false) {
          this.step("rest", nowMs);
          this.restNagAt = nowMs;
          return this.said("rest", w.rest);
        }
        this.step("demo", nowMs);
        return this.said("watch", w.watch);
      } else if (this.introStep === "rest") {
        return this.restFrame(nowMs, metric, s, canSpeak, w);
      } else if (this.introStep === "demo") {
        if (inStep < DEMO_MIN_MS || !canSpeak) return null;
        this.step("invite", nowMs);
        this.began = nowMs;                // the reminder and giving up count from the ask
        return this.said("invite", w.invite);
      } else {
        if (!this.reminded && nowMs - this.began >= REMIND_MS && canSpeak) {
          this.reminded = true;
          return this.said("remind", w.remind);
        }
        if (nowMs - this.began >= GIVE_UP_MS) {
          this.skipped = "no_lift";
          this.go("done", nowMs);
          return this.said("giveup", w.noLift);
        }
        return null;
      }
    }
    if (metric === null) return null;

    // Up and at the top: track the peak, note the hand near the target.
    if (this.stage === "up" || this.stage === "hold") {
      if (Math.abs(metric - this.o.target) <= NEAR_TARGET && s.straight && s.off) this.offsets = [...this.offsets, s.off].slice(-15);
      if (s.elev3d !== null && metric >= this.start && s.straight) this.diffs = [...this.diffs, s.elev3d - metric].slice(-60);
      // Form references from near the top (v0.16.2): how "forward" and
      // "straight" read for this arm on this camera today.
      if (metric >= this.o.target - 10) {
        if (s.plane3d != null) this.planes = [...this.planes, s.plane3d].slice(-90);
        if (s.elbow3d != null) this.elbows = [...this.elbows, s.elbow3d].slice(-90);
        for (const a of ["right", "left"] as const) {
          const f = s.arms?.[a];
          if (f?.plane != null) this.armPlanes[a] = [...this.armPlanes[a], f.plane].slice(-90);
          if (f?.elbow != null) this.armElbows[a] = [...this.armElbows[a], f.elbow].slice(-90);
        }
      }
      if (this.o.kind === "side") {
        for (const a of ["right", "left"] as const) {
          const x = s.abd?.[a];
          if (x && x.elev !== null && x.out !== null && x.elev >= ABD_MID_LO && x.elev <= ABD_MID_HI) this.abd[a] = [...this.abd[a], { out: x.out, plane: null }].slice(-90);
        }
      }
      if (this.peak === null || metric > this.peak) {
        this.peak = metric;
        if (s.elev3d !== null) this.peak3d = s.elev3d;
      }
    }

    // v0.71.0: the rules while the arm is up.
    if (this.stage === "up" || this.stage === "hold") {
      const arm: Arm | null = this.o.side === "both" ? null : this.o.side;
      if (arm && this.otherUp(nowMs, s, true)) return this.fail("both_arms", nowMs, w);
      if (arm && (this.o.kind ?? "forward") === "forward") {
        const x = s.abd?.[arm];
        if (x && x.elev !== null && x.elev >= ABD_MID_LO && x.elev <= ABD_MID_HI && (x.out !== null || s.plane3d != null)) {
          this.fwd = [...this.fwd, { out: x.out, plane: s.plane3d ?? null }].slice(-90);
        }
        if (forwardVerdict(this.fwd, this.o.pathLimit ?? DEFAULT_PATH_LIMIT) === "side") return this.fail("sideways", nowMs, w);
      }
      const p0 = this.peak!;
      // v0.117.0: the top of any lift, small ones included (the bent rule below starts 15° above the start).
      if (metric >= p0 - STEADY_BAND && p0 > this.start) {
        this.smallTop += 1;
        if (!s.straight || (s.elbow3d != null && s.elbow3d < SMALL_BENT_ELBOW)) this.smallBent += 1;
      }
      if (p0 >= this.start + 15 && metric >= p0 - STEADY_BAND) {
        this.topFrames += 1;
        if (!s.straight) this.bentFrames += 1;
        if (this.topFrames >= BENT_MIN_FRAMES && this.bentFrames / this.topFrames >= BENT_SHARE) return this.fail("bent", nowMs, w);
      }
    }

    if (this.stage === "up") {
      const p = this.peak!;
      if (metric >= p - STEADY_BAND && p >= this.start + 15) {
        this.steadySince ??= nowMs;
        this.steadyBest = Math.max(this.steadyBest, nowMs - this.steadySince);
        if (nowMs - this.steadySince >= STEADY_MS) { this.go("hold", nowMs); this.holdSince = nowMs; }
      } else this.steadySince = null;
      // Came down without holding: the peak still counts. They are already lowering, so nothing is said until the arm
      // is down (v0.44.4: "and slowly down" over an arm already coming down didn't match what they did).
      if (metric < p - 15 && p >= this.start + 15) {
        if (this.steadyBest < MEASURE_MS) {
          // v0.63.2: up and straight down again, never still at the top: a swing can't be measured.
          return this.fail("unsteady", nowMs, w);
        }
        this.go("down", nowMs); this.downSince = nowMs;
        return null;
      }
      if (metric < this.start - 5) {
        // Back down without a real lift. A blip is a false start; a small lift (v0.55.0) is asked for once more, and
        // the second time it is taken as today's range (said, never a silent skip).
        const lasted = nowMs - this.stageAt >= SMALL_LIFT_MS;
        // v0.117.0 (run A-22AEC991): the hand brought up to the chin, elbow bent 90-100°, read as a small lift (54-56°)
        // and was taken as today's range. A bent small lift is a bent lift.
        if (lasted && this.introStep === "invite" && this.smallTop >= SMALL_BENT_MIN_FRAMES && this.smallBent / this.smallTop >= BENT_SHARE) {
          return this.fail("bent", nowMs, w);
        }
        if (lasted && this.introStep === "invite") {
          this.smallTries += 1;
          if (this.smallTries >= 2) {
            this.small = true;
            this.attempts.push({ n: this.attempts.length + 1, outcome: "small", peak: this.peak, ms: nowMs - this.created });
            this.lowered = "fully";
            this.go("done", nowMs);
            return this.said("done", REACH_DONE_LOWER_LINE);
          }
          this.attempts.push({ n: this.attempts.length + 1, outcome: "small", peak: this.peak, ms: nowMs - this.created });
          const keep = this.retried;
          this.restart(nowMs);
          this.retried = keep;
          return this.said("retry", w.small);
        }
        this.go("intro", nowMs); this.steadySince = null; this.peak = null; this.peak3d = null; this.steadyBest = 0; this.smallTop = 0; this.smallBent = 0;
      }
      // Up and steady (the scan starts now): ask them to hold.
      if (this.atTop && !this.holdSaid) { this.holdSaid = true; this.urgent = true; return this.said("hold", REACH_HOLD_LINE); }
      return null;
    }
    if (this.stage === "hold") {
      if (!this.holdSaid) { this.holdSaid = true; this.urgent = true; return this.said("hold", REACH_HOLD_LINE); }
      const lowering = metric < this.peak! - 15;
      if (nowMs - this.holdSince! >= HOLD_MS || lowering) {
        this.go("down", nowMs);
        this.downSince = nowMs;
        // Still up: now they may lower, slowly. Already on the way down by themselves: nothing to say yet.
        if (lowering || metric < this.start + 10) return null;
        this.urgent = true;
        return this.said("down", REACH_DOWN_LINE);
      }
      return null;
    }
    // down: the thanks once the arm is really down. v0.71.0: back within `LOWER_WITHIN` of where it rested (else the
    // start line); after DOWN_MS still up, she asks once for all the way down, then carries on (recorded).
    const restLine = this.rest !== null ? Math.max(this.rest + LOWER_WITHIN, Math.min(this.start, this.rest + LOWER_WITHIN + 10)) : this.start;
    const down = metric < Math.min(restLine, this.start);
    if (!down && nowMs - this.downSince! >= DOWN_MS && !this.lowerAsked && this.rest !== null && this.o.rest !== false) {
      this.lowerAsked = true;
      this.downSince = nowMs;
      return this.said("lower", w.lower);
    }
    if (down || nowMs - this.downSince! >= DOWN_MS) {
      // Out to the side, but it went up in front: once more; a second time, it isn't recorded.
      if (this.o.kind === "side" && this.wentInFront()) return this.fail("in_front", nowMs, w);
      this.lowered = down ? "fully" : "not_fully";
      this.attempts.push({ n: this.attempts.length + 1, outcome: "ok", peak: this.peak, ms: nowMs - this.created });
      this.go("done", nowMs);
      return this.said("done", this.peak !== null && this.peak >= this.o.target ? REACH_DONE_LINE : REACH_DONE_LOWER_LINE);
    }
    return null;
  }

  private wentInFront(): boolean {
    const arms: Arm[] = this.o.side === "both" ? ["right", "left"] : [this.o.side];
    return arms.some((a) => abdArmVerdict(this.abd[a]) === "front");
  }

  private restart(nowMs: number) {
    this.go("intro", nowMs); this.step("invite", nowMs); this.began = nowMs; this.peak = null; this.peak3d = null; this.holdSaid = false;
    this.steadySince = null; this.holdSince = null; this.downSince = null;
    this.planes = []; this.elbows = []; this.armPlanes = { right: [], left: [] }; this.armElbows = { right: [], left: [] };
    this.abd = { right: [], left: [] }; this.reminded = true; this.steadyBest = 0; this.needDown = true;
    this.fwd = []; this.topFrames = 0; this.bentFrames = 0; this.smallTop = 0; this.smallBent = 0; this.wrongSince = null; this.lowerAsked = false;
  }

  /** v0.71.0: the other arm up `WRONG_RISE` above where it rested, for `WRONG_MS` (one-arm checks only). `when`: the rule applies now. */
  private otherUp(nowMs: number, s: ReachSample, when: boolean): boolean {
    const r = this.otherRest;
    if (this.o.side === "both" || !when || s.other == null || r === null || s.other < r + WRONG_RISE) { this.wrongSince = null; return false; }
    this.wrongSince ??= nowMs;
    return nowMs - this.wrongSince >= WRONG_MS;
  }
  private otherDown(s: ReachSample): boolean {
    const r = this.otherRest;
    return this.o.side === "both" || s.other == null || r === null || s.other < r + WRONG_RISE;
  }

  /** v0.71.0: a broken rule. Said at once and the lift asked again; after `MAX_FAILS`, the usual settings. */
  private fail(kind: BrokenRule, nowMs: number, w: ReturnType<typeof words>): string | null {
    // v0.113.0 (run A-AF4BADA2): the last refusal's line is still being said, or the arms haven't come down since: this
    // lift counts for nothing and is asked again without a word (the line being said already asks for it), never a
    // second refusal (which, at `MAX_FAILS`, gave up on the check before the patient had heard the first).
    if (this.refuseHold) {
      const keep = this.retried;
      this.restart(nowMs);
      this.retried = keep;
      return null;
    }
    this.attempts.push({ n: this.attempts.length + 1, outcome: kind, peak: this.peak, ms: nowMs - this.created });
    this.fails += 1;
    if (this.fails >= MAX_FAILS) {
      this.skipped = kind;
      this.peak = null; this.peak3d = null;
      this.offsets = []; this.diffs = [];
      this.planes = []; this.elbows = []; this.armPlanes = { right: [], left: [] }; this.armElbows = { right: [], left: [] };
      this.go("done", nowMs);
      return this.said("giveup", kind === "unsteady" ? w.unsteady : kind === "in_front"
        ? "That's all right. Let's start the exercise, and lift out to the side, like the guide." : w.standard);
    }
    const keep = this.retried;
    this.restart(nowMs);
    this.retried = keep;
    this.refuseHold = true; this.refusalHeard = false; this.refusedAt = nowMs;
    this.refusal = true; this.refusalN += 1;
    if (kind === "unsteady") return this.said("retry", w.steady);
    if (kind === "in_front") { this.retried = true; return this.said("retry", side2(this.o.side)); }
    this.urgent = true;
    this.correction = true;
    return this.said("correction", kind === "wrong_arm" ? w.wrongArm : kind === "both_arms" ? w.bothArms : kind === "sideways" ? w.sideways : w.bent);
  }

  /** v0.71.0, the rest step: both arms still `REST_MS` (and the baseline taken), then the demonstration or the ask. */
  private restFrame(nowMs: number, metric: number | null, s: ReachSample, canSpeak: boolean, w: ReturnType<typeof words>): string | null {
    const inStep = nowMs - this.stepAt;
    const vals = { m: [...this.restWin.m, metric ?? NaN], o: [...this.restWin.o, s.other ?? NaN] };
    // v0.73.1: the spread without the odd frame either side (one glitch frame restarted the wait).
    const spread = (v: number[]) => {
      const f = v.filter(Number.isFinite).sort((a, b) => a - b);
      if (!f.length) return 0;
      const cut = f.length >= 10 ? Math.min(REST_TRIM_MAX, Math.max(REST_TRIM, Math.floor(f.length * REST_TRIM_SHARE))) : 0;
      return f[f.length - 1 - cut] - f[cut];
    };
    if (metric !== null) this.restTail.push({ t: nowMs, m: metric, o: s.other ?? NaN, up: s.elbow3d != null && s.elbow3d < HAND_UP_ELBOW });
    while (this.restTail.length && nowMs - this.restTail[0].t > REST_MS) this.restTail.shift();
    if (metric === null || this.restSince === null || spread(vals.m) > REST_BAND || spread(vals.o) > REST_BAND) {
      this.restSince = metric === null ? null : nowMs;
      this.restWin = { m: metric === null ? [] : [metric], o: s.other == null ? [] : [s.other] };
      this.restRestarts += 1;
    } else this.restWin = { m: vals.m.slice(-200), o: vals.o.slice(-200) };
    const stillMs = this.restSince === null ? 0 : nowMs - this.restSince;
    const finish = (still: boolean) => {
      const m = this.restWin.m.filter(Number.isFinite), o = this.restWin.o.filter(Number.isFinite);
      if (still && m.length >= 5) this.restSamples = m.slice(-40);
      if (still && o.length >= 5) { this.otherSamples = o.slice(-40); this.otherRestFixed = median(o); }
      // v0.73.1 (run A-CE8C439D): never still, she carries on with where the arms are now (the last `REST_MS`), not
      // with whatever was seen before she asked them to rest.
      if (!still) {
        const tm = this.restTail.map((x) => x.m), to = this.restTail.map((x) => x.o).filter(Number.isFinite);
        if (tm.length >= 5) this.restSamples = tm.slice(-40);
        if (to.length >= 5) { this.otherSamples = to.slice(-40); this.otherRestFixed = median(to); }
      }
      this.restStep = { arm: this.rest, other: this.otherRest, still, ms: inStep };
      if (this.o.brief) { this.step("invite", nowMs); this.began = nowMs; return this.said("invite", w.brief); }
      this.step("demo", nowMs);
      return this.said("watch", w.watch);
    };
    if (this.pending === "accept_rest" && canSpeak && this.restTail.length >= 5) {
      this.pending = null;
      const line = finish(false);
      this.restStep!.accepted = true;
      return line;
    }
    if (stillMs >= REST_MS && s.baselineReady !== false && canSpeak) return finish(true);
    if (inStep >= REST_GIVE_MS && canSpeak) return finish(false);
    if (stillMs < REST_MS && nowMs - this.restNagAt >= REST_NAG_MS && this.restNags < 2 && canSpeak) {
      this.restNags += 1; this.restNagAt = nowMs;
      const up = this.restTail.filter((r) => r.up).length;
      if (this.restTail.length >= 10 && up >= this.restTail.length * HAND_UP_SHARE) { this.handUpNags += 1; return this.said("still", w.handsDown); }
      return this.said("still", w.still);
    }
    return null;
  }

  result(): ReachResult {
    const limit = this.o.pathLimit ?? DEFAULT_PATH_LIMIT;
    const fwdKind = (this.o.kind ?? "forward") === "forward";
    let refsRejected: string | null = null;
    let forwardRef = this.planes.length >= MIN_REF_SAMPLES ? median(this.planes) : null;
    if (fwdKind && !plausibleForward(forwardRef, limit)) {
      refsRejected = `forward plane ${Math.round(forwardRef!)}° reads out to the side (limit ${Math.round(limit)}°): not kept`;
      forwardRef = null;
    }
    const refs = this.skipped ? {} : this.refs();
    if (fwdKind) for (const a of ["right", "left"] as const) {
      const f = refs[a];
      if (f && !plausibleForward(f.plane, limit)) {
        refsRejected ??= `${a} forward plane ${Math.round(f.plane!)}° reads out to the side (limit ${Math.round(limit)}°): not kept`;
        refs[a] = { plane: null, elbow: f.elbow };
      }
    }
    return {
      peak: this.peak,
      peak3d: this.peak3d,
      reached: this.peak !== null && this.peak >= this.o.target,
      skipped: this.skipped,
      small: this.small,
      rest: this.rest,
      offsets: this.offsets.slice(-7),
      bias: median(this.diffs.slice(-30)),
      forwardRef,
      straightRef: this.elbows.length >= MIN_REF_SAMPLES ? median(this.elbows) : null,
      refs,
      attempts: [...this.attempts],
      restStep: this.restStep,
      lowered: this.lowered,
      refsRejected,
    };
  }

  private refs(): Partial<Record<Arm, ArmForm>> {
    const ref = (xs: number[]) => (xs.length >= MIN_REF_SAMPLES ? median(xs) : null);
    const out: Partial<Record<Arm, ArmForm>> = {};
    if (this.o.side !== "both") {
      out[this.o.side] = { plane: ref(this.planes), elbow: ref(this.elbows) };
    }
    for (const a of ["right", "left"] as const) {
      if (this.armPlanes[a].length || this.armElbows[a].length) out[a] = { plane: ref(this.armPlanes[a]), elbow: ref(this.armElbows[a]) };
    }
    return out;
  }
}

/**
 * How much higher BlazePose's 3D angle reads than the measured one near the
 * top, for this person and camera. Facing the camera the measured angle
 * reads about 20-25° low near overhead, so the circle placed by geometry at
 * the target sat too low until the patient had reached it once (the owner's
 * v0.11.0 screenshots). Learned from the range check and from every lift.
 */
export class AngleBias {
  private diffs: number[] = [];
  seed(bias: number | null) { if (bias !== null) this.diffs = Array(10).fill(bias); }
  reset() { this.diffs = []; }
  add(metric: number | null, elev3d: number | null, straight: boolean) {
    if (metric === null || elev3d === null || !straight || metric < 70) return;
    this.diffs = [...this.diffs, elev3d - metric].slice(-40);
  }
  /** Degrees to add to the target for the geometric circle (0 until known, never negative, at most 35). */
  get(): number {
    const m = median(this.diffs);
    return m === null || this.diffs.length < 5 ? 0 : Math.max(0, Math.min(35, m));
  }
}
