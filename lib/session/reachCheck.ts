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
// Pure: the screen feeds it frames and speaks what it returns. Tested by
// reachCheck.test.ts.
// ============================================================

import { abdArmVerdict, ABD_MID_HI, ABD_MID_LO, type AbdSample } from "@/lib/interpreter/liftPath";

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
};
export type ReachResult = {
  peak: number | null;        // highest measured angle (the scale reps are judged on)
  peak3d: number | null;      // BlazePose's 3D estimate at the top, when it had one
  reached: boolean;           // the peak made the exercise's target
  skipped: null | "no_lift" | "in_front" | "unsteady";  // never lifted; lifted in front twice on an out-to-the-side check;
  // or (v0.63.2) never held still at the top, twice: a swing or a shake can't be measured, so nothing is recorded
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
  };
}
/** Every line the check can say for a movement, to make them ahead on Begin. */
export function reachLines(kind: ReachKind, side: Arm | "both"): string[] {
  const w = words(kind, side);
  return [w.explain, w.watch, w.invite, w.remind, w.brief, w.small, w.noLift, w.steady, w.unsteady];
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
export type ReachLine = "explain" | "watch" | "invite" | "remind" | "giveup" | "hold" | "down" | "done" | "retry";

/** The steps before the lift (v0.44.4): wait for the voice, explain (arms down), show it once, then ask. */
export type IntroStep = "wait" | "explain" | "demo" | "invite";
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
    if (step === "wait" || step === "explain") return 0;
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
  private unsteadyTries = 0;
  private needDown = false;   // after a "once more": the arm must come back down before a new lift counts

  constructor(
    /** `brief`: the second arm, or a re-check: asked for at once, without the explanation and demonstration. */
    private o: { side: Arm | "both"; start: number; target: number; nowMs: number; kind?: ReachKind; brief?: boolean }
  ) {
    this.began = o.nowMs;
    this.created = o.nowMs;
    this.stepAt = o.nowMs;
    this.stageAt = o.nowMs;
  }

  /** Where this arm rested before the lift (the median of the frames before it), once seen. */
  get rest(): number | null { return this.restSamples.length >= 5 ? median(this.restSamples) : null; }
  /** The lift line: `LIFT_ABOVE_REST` above the rest, or the exercise's start line when that is higher (but no more than
   *  `LIFT_ABOVE_REST_MAX` above the rest: the start line came from the exercise's arm, which may be the other one). */
  get start(): number {
    const r = this.rest;
    return r === null ? this.o.start : Math.max(r + LIFT_ABOVE_REST, Math.min(this.o.start, r + LIFT_ABOVE_REST_MAX));
  }
  get target(): number { return this.o.target; }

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
    const w = words(this.o.kind ?? "forward", this.o.side);
    if (this.stage === "done") return null;
    if (this.stage === "intro") {
      const inStep = nowMs - this.stepAt;
      // Where the arm rests, from the frames before any lift (an arm already well up is left out).
      if (metric !== null && metric < this.o.start + 10 && (this.rest === null || metric < this.rest + LIFT_ABOVE_REST)) {
        this.restSamples = [...this.restSamples, metric].slice(-40);
      }
      // Lifting once she has started to explain (an eager patient, or copying her demonstration): go with it.
      // (Not before where it rests is known, or a second has passed: a brief check asks at once, and a hand resting on
      // the desk above the other arm's start line read as a lift.)
      const restKnown = this.rest !== null || nowMs - this.created >= 1000;
      // v0.63.2 (the owner: "I thought I have to follow Leena's pace"): not while she is still explaining. From her
      // demonstration on (copying her) or the ask.
      if (this.needDown && metric !== null && metric < this.start) this.needDown = false;
      if (this.introStep !== "wait" && this.introStep !== "explain" && !this.needDown && restKnown && metric !== null && metric >= this.start) { this.go("up", nowMs); }
      else if (this.introStep === "wait") {
        if (!canSpeak) return null;        // the line before (placement, "let's begin") is still being said
        if (this.o.brief) {
          this.step("invite", nowMs);
          this.began = nowMs;
          return this.said("invite", w.brief);
        }
        this.step("explain", nowMs);
        return this.said("explain", w.explain);
      } else if (this.introStep === "explain") {
        if (inStep < EXPLAIN_MIN_MS || !canSpeak) return null;
        this.step("demo", nowMs);
        return this.said("watch", w.watch);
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
          this.unsteadyTries += 1;
          if (this.unsteadyTries >= 2) {
            this.skipped = "unsteady";
            this.peak = null;
            this.go("done", nowMs);
            return this.said("giveup", w.unsteady);
          }
          const keep = this.retried;
          this.restart(nowMs);
          this.retried = keep;
          return this.said("retry", w.steady);
        }
        this.go("down", nowMs); this.downSince = nowMs;
        return null;
      }
      if (metric < this.start - 5) {
        // Back down without a real lift. A blip is a false start; a small lift (v0.55.0) is asked for once more, and
        // the second time it is taken as today's range (said, never a silent skip).
        const lasted = nowMs - this.stageAt >= SMALL_LIFT_MS;
        if (lasted && this.introStep === "invite") {
          this.smallTries += 1;
          if (this.smallTries >= 2) {
            this.small = true;
            this.go("done", nowMs);
            return this.said("done", REACH_DONE_LOWER_LINE);
          }
          const keep = this.retried;
          this.restart(nowMs);
          this.retried = keep;
          return this.said("retry", w.small);
        }
        this.go("intro", nowMs); this.steadySince = null; this.peak = null; this.peak3d = null; this.steadyBest = 0;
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
    // down: the thanks once the arm is really down (or after DOWN_MS, an arm left resting high).
    if (metric < this.start || nowMs - this.downSince! >= DOWN_MS) {
      // Out to the side, but it went up in front: once more; a second time, it isn't recorded.
      if (this.o.kind === "side" && this.wentInFront()) {
        if (!this.retried) {
          this.retried = true;
          this.restart(nowMs);
          return this.said("retry", side2(this.o.side));
        }
        this.skipped = "in_front";
        this.peak = null;
        this.go("done", nowMs);
        return this.said("giveup", "That's all right. Let's start the exercise, and lift out to the side, like the guide.");
      }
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
  }

  result(): ReachResult {
    return {
      peak: this.peak,
      peak3d: this.peak3d,
      reached: this.peak !== null && this.peak >= this.o.target,
      skipped: this.skipped,
      small: this.small,
      rest: this.rest,
      offsets: this.offsets.slice(-7),
      bias: median(this.diffs.slice(-30)),
      forwardRef: this.planes.length >= MIN_REF_SAMPLES ? median(this.planes) : null,
      straightRef: this.elbows.length >= MIN_REF_SAMPLES ? median(this.elbows) : null,
      refs: this.skipped === "in_front" ? {} : this.refs(),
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
