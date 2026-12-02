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
  skipped: null | "no_lift" | "in_front";  // never lifted; or lifted in front twice on an out-to-the-side check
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
    // v0.29.0 (the owner: Leena should lead the check, not copy): she demonstrates while she says it.
    // v0.34.0 (the owner: "Leena needs to explain like a coach what is happening"): she says what the calibration is for.
    // v0.36.0: shorter (the owner: the start felt slow; the line took 14 s).
    ask: `Quick calibration now, so I can learn how your arms move. Watch me, then lift ${arm} ${how}, as high as is comfortable, and hold.`,
    remind: `Lift ${arm} ${how}, as high as is comfortable.`,
  };
}

const side2 = (side: Arm | "both") => side === "both"
  ? "That looked like a forward lift. Once more, please: lift both arms out to the sides, like the guide."
  : "That looked like a forward lift. Once more, please: lift it out to the side, like the guide.";

/** v0.28.6 (the owner: "bring it down" came seconds too late, and nothing said to hold): the lines said at the top,
 *  made ahead on Begin (SessionRunner preloads REACH_TIMED_LINES) and said over anything still playing (`urgent`). */
// v0.29.0 (the owner): "raise, hold it here, taking a scan, yes I see you properly now, all set, ready to begin".
export const REACH_HOLD_LINE = "Hold it here. I'm taking a scan.";
export const REACH_DOWN_LINE = "Yes, I can see you properly now. And slowly down.";
export const REACH_THANKS_LINE = "Thank you, I can see you properly now.";
export const REACH_DONE_LINE = "All set, I've got what I need. Ready to begin the exercises.";
export const REACH_DONE_LOWER_LINE = "All set, I've got what I need. We'll work towards a little higher. Ready to begin the exercises.";
export const REACH_TIMED_LINES = [REACH_HOLD_LINE, REACH_DOWN_LINE, REACH_THANKS_LINE, REACH_DONE_LINE, REACH_DONE_LOWER_LINE];

/**
 * v0.29.0: where Leena's arm is during the quick check, as a share of the target (0 rest .. 1 at the target). She
 * leads: before the patient lifts she demonstrates (up, hold, down, a pause, again); once they are up she holds at the
 * top with them ("hold it here"); then she lowers over `DOWN_GUIDE_MS`.
 */
export const DEMO_CYCLE_MS = 5500;
export const DOWN_GUIDE_MS = 1300;
export function guideReachLift(stage: ReachStage, msInStage: number): number {
  const ease = (x: number) => 0.5 - 0.5 * Math.cos(Math.PI * Math.max(0, Math.min(1, x)));
  if (stage === "intro") {
    const t = msInStage % DEMO_CYCLE_MS;
    return t < 1500 ? ease(t / 1500) : t < 3300 ? 1 : t < 4500 ? 1 - ease((t - 3300) / 1200) : 0;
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
  private holdSaid = false;

  stage: ReachStage = "intro";
  private began: number;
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
  private introSaid = false;
  // v0.19.1 (run A-121F5771): an out-to-the-side check accepted a forward lift.
  private abd: Record<Arm, AbdSample[]> = { right: [], left: [] };
  private retried = false;

  constructor(
    private o: { side: Arm | "both"; start: number; target: number; nowMs: number; kind?: ReachKind }
  ) {
    this.began = o.nowMs;
  }

  /** Feed one frame; returns a line to say now, or null. `canSpeak`: nothing else is talking. */
  update(nowMs: number, metric: number | null, s: ReachSample, canSpeak = true): string | null {
    this.lastNow = nowMs;
    this.urgent = false;
    const w = words(this.o.kind ?? "forward", this.o.side);
    if (this.stage === "done") return null;
    if (this.stage === "intro") {
      if (!this.introSaid) {
        if (!canSpeak) { this.began = nowMs; return null; } // the clock starts once it has been asked
        this.introSaid = true;
        this.began = nowMs;
        return w.ask;
      }
      if (metric !== null && metric >= this.o.start) { this.stage = "up"; }
      else if (!this.reminded && nowMs - this.began >= REMIND_MS && canSpeak) {
        this.reminded = true;
        return w.remind;
      } else if (nowMs - this.began >= GIVE_UP_MS) {
        this.skipped = "no_lift";
        this.stage = "done";
        return "That's all right. Let's start the exercise.";
      } else return null;
    }
    if (metric === null) return null;

    // Up and at the top: track the peak, note the hand near the target.
    if (this.stage === "up" || this.stage === "hold") {
      if (Math.abs(metric - this.o.target) <= NEAR_TARGET && s.straight && s.off) this.offsets = [...this.offsets, s.off].slice(-15);
      if (s.elev3d !== null && metric >= this.o.start && s.straight) this.diffs = [...this.diffs, s.elev3d - metric].slice(-60);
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
      if (metric >= p - STEADY_BAND && p >= this.o.start + 15) {
        this.steadySince ??= nowMs;
        if (nowMs - this.steadySince >= STEADY_MS) { this.stage = "hold"; this.holdSince = nowMs; }
      } else this.steadySince = null;
      // Came down without holding: the peak still counts. Already on the way down: no "slowly down", just thanks.
      if (metric < p - 15 && p >= this.o.start + 15) {
        this.stage = "down"; this.downSince = nowMs; this.urgent = true;
        return metric < this.o.start + 10 ? REACH_THANKS_LINE : REACH_DOWN_LINE;
      }
      if (metric < this.o.start - 5) { this.stage = "intro"; this.steadySince = null; } // a false start
      // Up and steady (the scan starts now): ask them to hold, with a count that ends as the hold does.
      if (this.atTop && !this.holdSaid) { this.holdSaid = true; this.urgent = true; return REACH_HOLD_LINE; }
      return null;
    }
    if (this.stage === "hold") {
      if (!this.holdSaid) { this.holdSaid = true; this.urgent = true; return REACH_HOLD_LINE; }
      if (nowMs - this.holdSince! >= HOLD_MS || metric < this.peak! - 15) {
        this.stage = "down";
        this.downSince = nowMs;
        this.urgent = true;
        return metric < this.o.start + 10 ? REACH_THANKS_LINE : REACH_DOWN_LINE;
      }
      return null;
    }
    // down
    if (metric < this.o.start || nowMs - this.downSince! >= DOWN_MS) {
      // Out to the side, but it went up in front: once more; a second time, it isn't recorded.
      if (this.o.kind === "side" && this.wentInFront()) {
        if (!this.retried) {
          this.retried = true;
          this.restart(nowMs);
          return side2(this.o.side);
        }
        this.skipped = "in_front";
        this.peak = null;
        this.stage = "done";
        return "That's all right. Let's start the exercise, and lift out to the side, like the guide.";
      }
      this.stage = "done";
      return this.peak !== null && this.peak >= this.o.target ? REACH_DONE_LINE : REACH_DONE_LOWER_LINE;
    }
    return null;
  }

  private wentInFront(): boolean {
    const arms: Arm[] = this.o.side === "both" ? ["right", "left"] : [this.o.side];
    return arms.some((a) => abdArmVerdict(this.abd[a]) === "front");
  }

  private restart(nowMs: number) {
    this.stage = "intro"; this.began = nowMs; this.peak = null; this.peak3d = null; this.holdSaid = false;
    this.steadySince = null; this.holdSince = null; this.downSince = null;
    this.planes = []; this.elbows = []; this.armPlanes = { right: [], left: [] }; this.armElbows = { right: [], left: [] };
    this.abd = { right: [], left: [] }; this.reminded = true;
  }

  result(): ReachResult {
    return {
      peak: this.peak,
      peak3d: this.peak3d,
      reached: this.peak !== null && this.peak >= this.o.target,
      skipped: this.skipped,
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
