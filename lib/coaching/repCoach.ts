// ============================================================
// lib/coaching/repCoach.ts
// ============================================================
// What a physio says DURING a rep, from what the patient is doing right
// now (the owner's request: coach the person through the rep, not repeat
// blindly). Pure: feed it each frame, it returns at most one short line to
// say, with its own pacing so it never nags.
//
//   lifting, stalled below the target   -> "A little higher."
//   elbow bent while raising / holding   -> "Keep your arm straight."
//   arm going out to the side (forward
//   raise)                               -> "Bring your arm in front of you."
//   corrected that while still going up  -> "That's better."
//     (corrected at the target, the hold starts and "Hold it there" plays)
//   back at rest after a rep             -> "And again."
//   the OTHER arm lifted, exercise arm
//   still down (the mirror confuses)     -> "That's your left arm. Rest it down and lift your right arm."
//
// The other moments already have their lines elsewhere: the exercise
// intro, "Hold it there" and the countdown, the rep-completed praise with
// "Now lower your arm slowly", the failure lines (useCoachingBrain).
// Tested by repCoach.test.ts.
// ============================================================

import { armUpLine } from "@/lib/exercises/bendArm";
import { UPRIGHT_LINE } from "@/lib/interpreter/upright";
import { ruleForCoach, type Cues, type Side } from "@/lib/exercises/rulebook";

/** v0.122.0 (rulebook R2): a cue from the movement's rule (lib/exercises/rulebook.ts), by side; `orElse` for a
 *  movement whose rule has none (as said before). */
function cueOf(movement: string | undefined, side: string | undefined, k: "pathFirst" | "pathAgain" | "plane", orElse: string): string {
  const s: Side = side === "right" || side === "left" ? side : "both";
  return ruleForCoach(movement)?.cues[k]?.[s] ?? orElse;
}
/** v0.158.0: the movement's own line for "a little higher", "lower more slowly" or "and down", else `orElse`. */
const lineOf = (movement: string | undefined, k: "higher" | "slower" | "down", orElse: string): string =>
  ruleForCoach(movement)?.cues[k] ?? orElse;
import { VARIANTS, variant } from "@/lib/coach/leena";
import { nextRest, nextResettle, restShareFor, REST_TAU_MS, type Resettle } from "@/lib/interpreter/restEstimate";
import type { Figure } from "@/lib/exercises/movements/guide";

export type RepCoachInput = {
  nowMs: number;
  phase: string;              // ready | lifting | top | holding | lowering | complete
  metric: number | null;      // the measured angle now
  target: number;
  repCount: number;
  repTarget: number;
  elbowBent: boolean | null;  // facing the camera only, else null
  wrongPlane: boolean | null; // forward raise going out to the side (v0.111.0: a side bend's reaching arm down), else null
  /** v0.135.0: an arm raise with the body leaning or the shoulders tilted (lib/interpreter/upright.ts); null: not judged. */
  notUpright?: boolean | null;
  /** This lift went up out to the side (lib/interpreter/liftPath.ts): it won't count however it ends. */
  wrongPath?: boolean;
  /** One-arm exercises: which arm it is, and the OTHER arm's elevation now. */
  side?: "right" | "left" | "both";
  /** v0.17.0: "side" for abduction, where wrongPlane means the arm is drifting in front.
   *  v0.19.0: "knee" (leg extension) and "stand" (sit to stand) change the words. */
  movement?: Figure;
  oppositeMetric?: number | null;
  /** v0.155.0: the other limb is the far one, side on (hidden behind the exercising one): its reading follows the near
   *  limb, so "both up" (otherUp) isn't judged from it. The other limb alone up (wrongArm) still is. */
  oppositeHidden?: boolean;
  /** v0.167.3: the other limb counts as lifted at or above this angle, instead of against where it was seen resting (a
   *  one-arm curl side on: the far arm is only seen when it curls, so its rest can't be learned). */
  oppositeLiftDeg?: number;
  startThreshold?: number;     // the exercise arm counts as down below this
  /** v0.18.0, both-arms exercises: one arm is up and the other still down (the owner's run: no word was said).
   *  v0.55.1: both-legs extensions too, one knee straight and the other down ("Straighten both legs together."). */
  oneArmOnly?: boolean;
};

export const STALL_MS = 1500;          // no real progress for this long while lifting
export const STALL_PROGRESS_DEG = 3;
export const NEAR_TARGET_DEG = 5;      // within this of the target, don't say "higher"
export const FORM_PERSIST_MS = 700;    // a form problem must last this long
/** v0.149.0 (the run on 2026-12-22): a wrong movement still held this long after it was named is named again, shorter
 *  (at most HELD_REMINDERS times a lift): she no longer waits in silence while it is held. */
export const HELD_REMIND_MS = 5000;
export const HELD_REMINDERS = 2;
export const AGAIN_AFTER_MS = 2500;    // after the rep, at rest this long -> "And again." (1.5 s: always stale for a patient who goes straight on)
// v0.16.1 (run A-30156354): "Now lower your arm slowly" used to follow every
// rep and was heard as the arm reached rest. Now the coach looks:
export const DOWN_AFTER_MS = 1200;     // still up this long after the rep counted -> "And down, slowly."
export const FAST_DROP_MS = 700;       // from counted to down quicker than this...
export const FAST_DROPS = 2;           // ...this many reps running -> "lower it a little more slowly"
export const WRONG_ARM_RISE_DEG = 30;  // the other arm this far above its rest = it's being lifted
// v0.120.0 (run A-635414C9): 400 ms called flickers (0.0 s and 0.5 s lifts, one while turned side on) and the line was
// cut "no longer true" at once; the real wrong lifts lasted 1.4 s and more.
export const WRONG_ARM_PERSIST_MS = 700; // quicker than other form cues: it's an obvious mistake
export const WRONG_ARM_MIN_GAP_MS = 2000;
// v0.45.1 (run A-F5D18BAB: no word when the other knee was straightened, "Leena goes into chaos"). Leg extensions
// are judged on the other knee's interior angle; side on the far knee is noisier, so the margin and the wait are larger.
export const WRONG_LEG_RISE_DEG = 35;   // the other knee this much straighter than where it rests
export const WRONG_LEG_PERSIST_MS = 700;
/** v0.168.0, Sit to Stand: a dip to this score or lower (standing reads 165-175, seated 80-100; Test 004's dips 107-147)
 *  that comes back within STAND_BACK_UP of the target without sitting is called out (sitCheck). */
export const STAND_DIP_SCORE = 150;
export const STAND_BACK_UP = 12;
export const SIT_DOWN_LINE = "Sit all the way down on the chair each time, then stand up again.";
// v0.55.1 (run A-80B599BE: the owner leaned the wrong way in Side Bend Right for 9 s and nothing was said): a side bend
// leaning the other way, past this (or the exercise's start line, if larger), for this long, is called out.
export const WRONG_WAY_DEG = 6;
export const WRONG_WAY_PERSIST_MS = 700;
/** v0.162.1 (run A-38ECBED2): after an alternating exercise switches side, this long before "wrong way" or "wrong
 *  arm" is judged, so "Now lean to your left" is heard and acted on first (it was cut off within a second). */
export const SWITCH_GRACE_MS = 3000;
// Where the other arm rests: lib/interpreter/restEstimate.ts (shared with the
// isolation check; its history explains the v0.6.0 and v0.6.1 failures).
export const WRONG_ARM_MAX_CALLS = 3;
export const WRONG_ARM_BACKOFF_MS = 20000;
const COOLDOWN_MS: Record<string, number> = { otherUp: 5000, wrongWay: 4000, higher: 3500, straight: 5000, plane: 5000, better: 4000, wrongArm: 4000, slower: 20000, both: 4000 };

/** Adjustable from the Coach Lab (lib/coach/coachSettings.ts); defaults = the constants above. */
/** v0.149.0: the reminder for a wrong-way lift still held. */
export function heldPathLine(movement: RepCoachInput["movement"]): string {
  return movement === "side" ? "Out to the side, please. Lower your arm and start again."
    : "In front of you, please. Lower your arm and start again.";
}

export type RepCoachOptions = { stallMs?: number; wrongArmRiseDeg?: number; wrongArmPersistMs?: number; restTauMs?: number };

/** The wrong-arm call in rotating wordings (the first is the original). Exported for preloading. */
export function wrongArmLines(side: "right" | "left"): string[] {
  const other = side === "right" ? "left" : "right";
  return [
    `That's your ${other} arm. Rest it down and lift your ${side} arm.`,
    `Oops, other arm! Rest your ${other} arm and lift your ${side} one.`,
    `Not that one, that's your ${other} arm. Your ${side} arm, please.`,
  ];
}
/** v0.167.3: a one-arm curl with the other arm. */
export function wrongCurlLine(side: "right" | "left"): string {
  return `That's your ${side === "right" ? "left" : "right"} arm. Rest it down and curl your ${side} arm.`;
}
/** v0.170.0: a one-side Knee Raise with the other knee. */
export function wrongKneeLine(side: "right" | "left"): string {
  return `That's your ${side === "right" ? "left" : "right"} leg. Rest it down and lift your ${side} knee.`;
}
/** v0.175.0: Elbow to Knee with the other knee. */
export function wrongCrossLine(side: "right" | "left"): string {
  const o = side === "right" ? "left" : "right";
  return `That's your ${o} knee. Lower it, and bring your ${side} knee up to your ${o} elbow.`;
}
/** v0.120.0 (run A-635414C9: the left arm went up four times in a right-arm set): from the second call in a set, which
 *  arm, as they see it on the screen (the picture is a mirror). Exported for preloading. */
export function wrongArmMirrorLine(side: "right" | "left"): string {
  return `Your ${side} arm is the one on the ${side} of the screen, like a mirror. Lift that one.`;
}
/** v0.120.0: the second lift in a row that went the wrong way, said another way. Exported for preloading. */
export function pathAgainLine(movement: string | undefined, side: string | undefined): string {
  return cueOf(movement, side, "pathAgain", "Still out to the side. Reach straight towards the screen, as if pointing at me.");
}
/** The wrong-leg call in leg extensions (v0.45.1). Exported for preloading. */
export function wrongLegLines(side: "right" | "left"): string[] {
  const other = side === "right" ? "left" : "right";
  return [
    `That's your ${other} leg. Rest it down and straighten your ${side} leg.`,
    `Oops, other leg! Lower your ${other} leg and straighten your ${side} one.`,
    `Not that one, that's your ${other} leg. Your ${side} leg, please.`,
  ];
}
/** The wrong-way call in side bends (v0.55.1). Exported for preloading. */
export function wrongWayLines(side: "right" | "left"): string[] {
  const other = side === "right" ? "left" : "right";
  return [
    `That's leaning to your ${other}. Come back to the middle, then lean to your ${side}.`,
    `Other way! Come back up, and lean over to your ${side}.`,
    `That's your ${other} side. Straighten up, then lean to your ${side}, please.`,
  ];
}
function wrongArmLine(original: string, n: number): string {
  const arm = / lift your (right|left) arm\.$/.exec(original)?.[1] as "right" | "left" | undefined;
  const leg = / straighten your (right|left) leg\.$/.exec(original)?.[1] as "right" | "left" | undefined;
  const way = /, then lean to your (right|left)\.$/.exec(original)?.[1] as "right" | "left" | undefined;
  const list = arm ? wrongArmLines(arm) : leg ? wrongLegLines(leg) : way ? wrongWayLines(way) : null;
  return list ? list[n % list.length] : original;
}

export class RepCoach {
  private opt: Required<RepCoachOptions>;
  constructor(o: RepCoachOptions = {}) {
    this.opt = {
      stallMs: o.stallMs ?? STALL_MS,
      wrongArmRiseDeg: o.wrongArmRiseDeg ?? WRONG_ARM_RISE_DEG,
      wrongArmPersistMs: o.wrongArmPersistMs ?? WRONG_ARM_PERSIST_MS,
      restTauMs: o.restTauMs ?? REST_TAU_MS,
    };
  }
  /** Change the adjustable values (keeps what the coach has learned). */
  configure(o: RepCoachOptions): void {
    this.opt = { ...this.opt, ...Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) } as Required<RepCoachOptions>;
  }
  private phase = "";
  private phaseSince = 0;
  private best: { v: number; at: number } | null = null; // best angle this lift, and when
  private bentSince: number | null = null;
  private uprightSince: number | null = null;
  private planeSince: number | null = null;
  private pathSince: number | null = null;
  private oneArmSince: number | null = null;
  private lastSaid: Record<string, number> = {};
  private againForRep = -1;
  private planeCued = false; // "in front of you" was said during this lift
  private pathCued = false;  // "that went out to the side" was said for this lift
  /** v0.149.0: the line just returned is about the lift's path (it won't count however it ends: safe to say over a hold). */
  lastPath = false;
  private reminded = 0;      // v0.149.0: reminders this lift of a wrong movement still held
  private otherUpSince: number | null = null; // v0.149.0: both up on a one-arm exercise, since
  private pathRun = 0;       // v0.120.0: lifts in a row that went out to the side (called out)
  private wrongArmCalls = 0; // wrong-arm calls since the right arm last lifted
  private wrongArmSet = 0; // v0.120.0: wrong-arm calls in this set
  private oppRest: number | null = null;  // where the other arm rests
  private oppResettle: Resettle = null;   // a steady higher reading becoming the new rest (v0.19.1)
  private wrongArmSince: number | null = null;
  /** True while the patient is lifting the wrong arm (for the on-screen highlight). */
  wrongArmNow = false;
  /** True while a side bend leans the other way (v0.55.1). */
  wrongWayNow = false;
  private wrongWaySince: number | null = null;
  private wrongWayEpisode = false;
  private lastSide: string | undefined = undefined;
  private sideChangedAt: number | null = null;
  /** When the patient last moved either arm noticeably (to hold back re-demonstrations). */
  lastActivityMs = -Infinity;
  /** The kind of the line just returned ("wrongArm" is a correction: say it over anything else). */
  lastKind: string | null = null;
  private wrongArmEpisode = false; // this wrong lift has been called out
  private lastOpp: number | null = null;
  private lastMetric: number | null = null;
  private lastNow: number | null = null;
  private seenReps = 0;                    // reps counted so far (to see a new one)
  private countedAt: number | null = null; // when the latest rep counted
  private downCued = false;
  private loweredIn: number | null = null; // ms from counted to down, this rep
  private fastDrops = 0;

  reset(): void {
    this.phase = "";
    this.phaseSince = 0;
    this.best = null;
    this.bentSince = null;
    this.uprightSince = null;
    this.planeSince = null;
    this.pathSince = null;
    this.oneArmSince = null;
    this.lastSaid = {};
    this.againForRep = -1;
    this.wrongArmCalls = 0;
    this.wrongArmSet = 0;
    this.planeCued = false;
    this.pathCued = false;
    this.pathRun = 0;
    this.oppRest = null;
    this.oppResettle = null;
    this.wrongArmSince = null;
    this.wrongArmNow = false;
    this.wrongWayNow = false;
    this.wrongWaySince = null;
    this.wrongWayEpisode = false;
    this.lastSide = undefined;
    this.sideChangedAt = null;
    this.lastActivityMs = -Infinity;
    this.lastKind = null;
    this.wrongArmEpisode = false;
    this.lastOpp = null;
    this.lastMetric = null;
    this.lastNow = null;
    this.seenReps = 0;
    this.countedAt = null;
    this.downCued = false;
    this.loweredIn = null;
    this.fastDrops = 0;
  }

  private can(kind: string, now: number): boolean {
    const last = this.lastSaid[kind];
    return last === undefined || now - last >= (COOLDOWN_MS[kind] ?? 4000);
  }

  // v0.30.0 (the owner: more variety): the standard cues rotate through other wordings (lib/coach/leena.ts VARIANTS),
  // so Leena doesn't say the very same words every time. The first time is always the original line.
  private said: Record<string, number> = {};
  private say(kind: string, now: number, text: string): string {
    this.lastSaid[kind] = now;
    this.lastKind = kind;
    const key = kind as keyof typeof VARIANTS;
    if (VARIANTS[key] && VARIANTS[key][0] === text) {
      const n = this.said[kind] ?? 0;
      this.said[kind] = n + 1;
      return variant(key, n);
    }
    if (kind === "wrongArm" || kind === "wrongWay") {
      const n = this.said[kind] ?? 0;
      this.said[kind] = n + 1;
      return wrongArmLine(text, n);
    }
    return text;
  }

  private standLow: number | null = null;
  /** v0.168.0 (Test 004: dips while standing, never sitting back down): in Sit to Stand, after standing, coming part way
   *  down (the score to STAND_DIP_SCORE or lower) and back up without sitting. Sitting ends the lowering phase, so a
   *  real sit never gets here. */
  private sitCheck(i: RepCoachInput): string | null {
    if (i.movement !== "stand" || i.phase !== "lowering" || i.metric === null) { this.standLow = null; return null; }
    this.standLow = this.standLow === null ? i.metric : Math.min(this.standLow, i.metric);
    if (this.standLow > STAND_DIP_SCORE || i.metric < i.target - STAND_BACK_UP) return null;
    this.standLow = null;
    return this.can("sitDown", i.nowMs) ? this.say("sitDown", i.nowMs, SIT_DOWN_LINE) : null;
  }

  /** v0.149.0: the line just returned wasn't said (the nudge held it back): it may be returned again. */
  retract(kind: string | null): void {
    if (!kind) return;
    delete this.lastSaid[kind];
    if (kind === "held" && this.reminded > 0) this.reminded--;
    if (kind === "plane") { this.pathCued = false; this.planeCued = false; if (this.pathRun > 0) this.pathRun--; }
  }

  update(i: RepCoachInput): string | null {
    const now = i.nowMs;
    const sat = this.sitCheck(i);
    if (sat) return sat;
    // v0.162.1: the side changed (an alternating exercise switching): a moment's grace before wrong-way calls.
    if (i.side !== this.lastSide) { if (this.lastSide !== undefined) this.sideChangedAt = now; this.lastSide = i.side; }
    const graced = this.sideChangedAt !== null && now - this.sideChangedAt < SWITCH_GRACE_MS;
    const dt = this.lastNow === null ? 0 : Math.max(0, Math.min(500, now - this.lastNow));
    this.lastNow = now;
    this.lastKind = null;
    this.lastPath = false;
    // Any noticeable arm movement (either arm) counts as activity.
    const moved = (a: number | null | undefined, b: number | null) => a !== null && a !== undefined && b !== null && Math.abs(a - b) > 1.5;
    if (moved(i.metric, this.lastMetric) || moved(i.oppositeMetric, this.lastOpp)) this.lastActivityMs = now;
    this.lastMetric = i.metric ?? null;
    this.lastOpp = i.oppositeMetric ?? null;
    if (i.phase !== this.phase) {
      this.phase = i.phase;
      this.phaseSince = now;
      if (i.phase === "lifting") { this.best = null; this.wrongArmCalls = 0; }
      if (i.phase === "ready") { this.planeCued = false; this.pathCued = false; this.reminded = 0; }
    }
    const active = i.phase === "lifting" || i.phase === "top" || i.phase === "holding";

    // The wrong arm: the other arm well above where it rests while the
    // exercise arm is still down. (Both up is "keep the other arm still",
    // judged by the rep logic.)
    const opp = i.oppositeMetric ?? null;
    const oneArm = i.side === "right" || i.side === "left";
    const exerciseArmDown = i.metric === null || i.metric < (i.startThreshold ?? 40);
    const leg = i.movement === "knee";
    const rise = leg ? Math.max(this.opt.wrongArmRiseDeg, WRONG_LEG_RISE_DEG) : this.opt.wrongArmRiseDeg;
    const persist = leg ? Math.max(this.opt.wrongArmPersistMs, WRONG_LEG_PERSIST_MS) : this.opt.wrongArmPersistMs;
    if (oneArm && opp !== null) {
      // A leg also has to be past the exercise's start line (a knee straightened, not just shifted).
      const lifted = i.oppositeLiftDeg !== undefined ? opp >= i.oppositeLiftDeg
        : this.oppRest !== null && opp > this.oppRest + rise && (!leg || opp >= (i.startThreshold ?? 0));
      // Learned slowly while waiting between reps (lib/interpreter/restEstimate.ts).
      if (this.oppRest === null) this.oppRest = opp;
      else if (i.phase === "ready") {
        this.oppRest = nextRest(this.oppRest, opp, restShareFor(dt, this.opt.restTauMs));
        const rs = nextResettle(this.oppResettle, this.oppRest, opp, dt);
        this.oppResettle = rs.c;
        if (rs.adopt !== null) this.oppRest = rs.adopt;
      }
      this.wrongArmSince = lifted && exerciseArmDown && !graced ? (this.wrongArmSince ?? now) : null;
      // v0.149.0 (the owner: "in the one arm raise, user lifts both arms … leena keeps waiting"): both up.
      // v0.155.0 (the run on 2026-12-27, Left Leg Straighten side on: "Just your left leg. Rest your right leg down." six
      // times with the right leg down; the hidden right knee read 118-138 whenever the left straightened): not from a
      // hidden far limb.
      this.otherUpSince = lifted && !exerciseArmDown && active && !i.oppositeHidden ? (this.otherUpSince ?? now) : null;
    } else {
      this.wrongArmSince = null;
      this.otherUpSince = null;
    }
    this.wrongArmNow = this.wrongArmSince !== null && now - this.wrongArmSince >= persist;
    if (!this.wrongArmNow) this.wrongArmEpisode = false;
    // Every new wrong lift is called out (at most every WRONG_ARM_MIN_GAP_MS),
    // and while the arm stays up the call repeats on the cooldown. (It used to
    // be said once: the guide's narration kept the voice busy, and each
    // further try fell inside a 5 s cooldown.)
    const last = this.lastSaid["wrongArm"];
    const newEpisode = this.wrongArmNow && !this.wrongArmEpisode && (last === undefined || now - last >= WRONG_ARM_MIN_GAP_MS);
    // After WRONG_ARM_MAX_CALLS calls with no lift of the right arm, back off
    // (the owner's run: it was said every 2-4 s for minutes).
    const backedOff = this.wrongArmCalls >= WRONG_ARM_MAX_CALLS && last !== undefined && now - last < WRONG_ARM_BACKOFF_MS;
    if (this.wrongArmNow && !backedOff && (newEpisode || this.can("wrongArm", now))) {
      this.wrongArmEpisode = true;
      this.wrongArmCalls++;
      this.wrongArmSet++;
      const other = i.side === "right" ? "left" : "right";
      return this.say("wrongArm", now, leg
        ? `That's your ${other} leg. Rest it down and straighten your ${i.side} leg.`
        : i.movement === "cross" ? wrongCrossLine(i.side as "right" | "left")
        : this.wrongArmSet > 1 && i.movement !== "raise" ? wrongArmMirrorLine(i.side as "right" | "left")
        : i.movement === "curl" ? wrongCurlLine(i.side as "right" | "left")
        : i.movement === "raise" ? wrongKneeLine(i.side as "right" | "left")
        : `That's your ${other} arm. Rest it down and lift your ${i.side} arm.`);
    }

    // v0.149.0: both arms (or legs) up on a one-side exercise: name the one that moves, as it is held, and again if
    // it stays up (the rep would only fail at the hold's end, then a generic tip).
    if (this.otherUpSince !== null && now - this.otherUpSince >= FORM_PERSIST_MS && this.can("otherUp", now)) {
      const other = i.side === "right" ? "left" : "right";
      return this.say("otherUp", now, leg ? `Just your ${i.side} leg. Rest your ${other} leg down.` : `Just your ${i.side} arm. Rest your ${other} arm down.`);
    }

    // A side bend leaning the other way (v0.55.1): never counts, so say so, like the wrong arm.
    const bendSide = i.movement === "bend" && (i.side === "right" || i.side === "left") ? i.side : null;
    const wayAt = Math.max(WRONG_WAY_DEG, i.startThreshold ?? 0);
    const wrongWay = bendSide !== null && i.metric !== null && i.metric <= -wayAt && i.phase !== "holding" && !graced;
    this.wrongWaySince = wrongWay ? (this.wrongWaySince ?? now) : null;
    this.wrongWayNow = this.wrongWaySince !== null && now - this.wrongWaySince >= WRONG_WAY_PERSIST_MS;
    if (!this.wrongWayNow) this.wrongWayEpisode = false;
    if (this.wrongWayNow && bendSide && (!this.wrongWayEpisode || this.can("wrongWay", now))) {
      this.wrongWayEpisode = true;
      const other = bendSide === "right" ? "left" : "right";
      return this.say("wrongWay", now, `That's leaning to your ${other}. Come back to the middle, then lean to your ${bendSide}.`);
    }

    // Both-arms exercise lifted with one arm (lasting, not a moment's lag).
    this.oneArmSince = i.oneArmOnly && (active || i.phase === "ready") ? (this.oneArmSince ?? now) : null;
    if (this.oneArmSince !== null && now - this.oneArmSince >= FORM_PERSIST_MS && this.can("both", now)) {
      return this.say("both", now, ruleForCoach(i.movement)?.cues.together ?? "Lift both arms together.");
    }

    // Form first: it matters more than height. A lift that went up out to
    // the side is a side raise: say so once and ask for a fresh one (moving
    // the arm in front at the top no longer rescues it).
    // v0.44.2 (run A-12D1914B): the verdict must last FORM_PERSIST_MS. Early in a lift it can read
    // "sideways" for a moment (the resting arm's plane reads high) and then settle on "forward"; the
    // call came 70 ms into a good lift that went on to count.
    this.pathSince = active && i.wrongPath ? (this.pathSince ?? now) : null;
    if (active && i.wrongPath) {
      // v0.149.0: named, and still held: said again, shorter, every HELD_REMIND_MS (at most HELD_REMINDERS a lift).
      const named = Math.max(this.lastSaid["plane"] ?? -Infinity, this.lastSaid["held"] ?? -Infinity);
      if (this.pathCued && named > -Infinity && now - named >= HELD_REMIND_MS && this.reminded < HELD_REMINDERS) {
        this.reminded++;
        this.lastPath = true;
        return this.say("held", now, heldPathLine(i.movement));
      }
      if (!this.pathCued && now - (this.pathSince ?? now) >= FORM_PERSIST_MS) {
        this.pathCued = true;
        this.planeCued = false;
        // v0.120.0 (run A-635414C9: "That's out to the side. Lower your arm, and lift it forward, in front of you." three
        // lifts running, 6.7 s each): the second lift in a row hears it put another way; after that she stops repeating
        // it until a lift goes the right way (the brain is asked about a repeated fault).
        this.pathRun += 1;
        if (this.pathRun > 2) return null;
        this.lastPath = true;
        if (this.pathRun === 2) return this.say("plane", now, pathAgainLine(i.movement, i.side));
        return this.say("plane", now, cueOf(i.movement, i.side, "pathFirst", "That's out to the side. Lower your arm, and lift it forward, in front of you."));
      }
      return null;
    }
    // A lift held the right way ends the run of side lifts.
    if (i.phase === "holding" && i.wrongPath === false) this.pathRun = 0;
    this.planeSince = active && i.wrongPlane ? (this.planeSince ?? now) : null;
    if (this.planeSince !== null && now - this.planeSince >= FORM_PERSIST_MS && this.can("plane", now)) {
      this.planeCued = true;
      return this.say("plane", now, i.movement === "bend"
        ? cueOf(i.movement, i.side === "left" ? "left" : "right", "plane", armUpLine(i.side === "left" ? "left" : "right"))
        : cueOf(i.movement, i.side, "plane", "Bring your arm in front of you."));
    }
    // v0.135.0 (run A-A80A615E: side bends counted as arm raises): the body leaning or the shoulders tilted, at the
    // height (the hold waits for it). Before the elbow: a bend to the side also bends the arm over.
    this.uprightSince = active && i.notUpright === true && i.phase !== "lifting" ? (this.uprightSince ?? now) : null;
    if (this.uprightSince !== null && now - this.uprightSince >= FORM_PERSIST_MS && this.can("upright", now)) {
      return this.say("upright", now, ruleForCoach(i.movement)?.cues.upright ?? UPRIGHT_LINE);
    }
    // Acknowledge the correction on the way up.
    if (this.planeCued && i.phase === "lifting" && i.wrongPlane === false && this.can("better", now)) {
      this.planeCued = false;
      return this.say("better", now, "That's better.");
    }
    // v0.24.2 (run A-53D1C598): only once the arm is at least half way up. At the start of a lift the camera's
    // 3D elbow briefly reads bent, and "Keep your arm straight" was said under a second into a straight lift.
    const st = i.startThreshold ?? 0;
    const halfUp = i.metric === null || i.target == null ? true : i.metric >= st + 0.5 * (i.target - st);
    this.bentSince = active && i.elbowBent && halfUp ? (this.bentSince ?? now) : null;
    if (this.bentSince !== null && now - this.bentSince >= FORM_PERSIST_MS && this.can("straight", now)) {
      return this.say("straight", now, "Keep your arm straight.");
    }

    // Stalled on the way up.
    // Sit to stand: "lifting" is sitting, ready to rise; nothing to push for there.
    if (i.phase === "lifting" && i.metric !== null && i.movement !== "stand") {
      if (this.best === null || i.metric > this.best.v + STALL_PROGRESS_DEG) this.best = { v: i.metric, at: now };
      const stalled = now - this.best.at >= this.opt.stallMs && now - this.phaseSince >= this.opt.stallMs;
      if (stalled && i.metric < i.target - NEAR_TARGET_DEG && this.can("higher", now)) {
        this.best = { v: i.metric, at: now }; // give them another moment
        return this.say("higher", now, lineOf(i.movement, "higher", i.movement === "knee" ? "Straighten it a little more." : i.movement === "bend" ? "Lean a little further, if it's comfortable." : "A little higher."));
      }
    }

    // After a rep counts: the arm still up -> send it down; dropped very fast
    // twice running -> ask for a slower lowering (the controlled way down is
    // part of the exercise).
    if (i.repCount > this.seenReps) {
      this.seenReps = i.repCount;
      this.countedAt = now;
      this.downCued = false;
      this.loweredIn = null;
    }
    if (this.countedAt !== null && i.metric !== null && i.repCount < i.repTarget) {
      const downAt = i.startThreshold ?? i.target - 40;
      if (this.loweredIn === null && i.metric < downAt) {
        this.loweredIn = now - this.countedAt;
        this.fastDrops = this.loweredIn < FAST_DROP_MS ? this.fastDrops + 1 : 0;
        if (this.fastDrops >= FAST_DROPS && this.can("slower", now)) {
          this.fastDrops = 0;
          return this.say("slower", now, lineOf(i.movement, "slower", i.movement === "stand" ? "Good. Try sitting down a little more slowly." : i.movement === "bend" ? "Good. Try coming back up a little more slowly." : "Good. Try lowering it a little more slowly."));
        }
      }
      if (!this.downCued && this.loweredIn === null && now - this.countedAt >= DOWN_AFTER_MS && i.metric >= i.target - 10) {
        this.downCued = true;
        return this.say("down", now, lineOf(i.movement, "down", i.movement === "stand" ? "And sit down slowly." : i.movement === "knee" ? "And lower it slowly." : i.movement === "bend" ? "And slowly back up." : "And down, slowly."));
      }
    }

    // Back at rest after a rep: invite the next one, once per rep.
    if (
      i.phase === "ready" && i.repCount > 0 && i.repCount < i.repTarget &&
      this.againForRep !== i.repCount && now - this.phaseSince >= AGAIN_AFTER_MS
    ) {
      this.againForRep = i.repCount;
      return this.say("again", now, "And again.");
    }
    return null;
  }
}
