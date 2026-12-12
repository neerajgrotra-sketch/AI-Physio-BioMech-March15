// ============================================================
// lib/people/bodySignature.ts
// ============================================================
// The patient's build, to tell them from someone else (v0.79.0, the owner: "does Leena know the user … if somebody sits
// in their chair?"). From BlazePose's 3D estimate (keypoints3D, metres, hip-centred), the body's PROPORTIONS: shoulder
// width, upper arm, forearm, thigh and hip width, each against the torso (forearm against the upper arm). Ratios of 3D
// lengths don't change as the person turns, moves nearer or stands up, and no face or picture is used.
//
// The pose model's 3D is partly a guess from its prior, so people differ less in it than in life, and one frame is noisy:
// a signature is the median of many frames, and it is used only as a check ("clearly someone else?"), never to pick the
// patient on its own. A raised hand settles it (personLock.ts). The tolerances are first guesses: every decision logs
// the difference (PEOPLE lines) so real runs can tune them.
// Pure: bodySignature.test.ts.
// ============================================================

import type { V3 } from "@/lib/biomechanics/world3d";

/** BlazePose's 33-point indices used here. */
const I = { ls: 11, rs: 12, le: 13, re: 14, lw: 15, rw: 16, lh: 23, rh: 24, lk: 25, rk: 26 };
const MIN_SCORE = 0.5;

export const FEATURES = ["shoulders", "upperArm", "forearm", "thigh", "hips"] as const;
export type Feature = typeof FEATURES[number];
export type SigSample = Partial<Record<Feature, number>>;

/** Samples needed before a signature is trusted (the patient's: a few seconds; a newcomer's: a third of a second). */
export const LEARN_MIN = 30;
export const CHECK_MIN = 10;
/** At least this many features in common to compare. */
export const MIN_COMMON = 3;
/** The mean difference (as a log ratio) above which it is clearly someone else (~15%), and below which the same (~8%). */
export const SIG_DIFF = 0.14;
export const SIG_SAME = 0.08;
const KEEP = 240; // samples kept per feature (the most recent)

const len = (a: V3, b: V3) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const ok = (p: V3 | undefined): p is V3 => !!p && (p.score ?? 1) >= MIN_SCORE;
const mid = (a: V3, b: V3): V3 => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2 });

/** One frame's proportions, or null without both shoulders and both hips. */
export function sampleOf(kp: V3[] | undefined | null): SigSample | null {
  if (!kp || kp.length < 27) return null;
  const ls = kp[I.ls], rs = kp[I.rs], lh = kp[I.lh], rh = kp[I.rh];
  if (!ok(ls) || !ok(rs) || !ok(lh) || !ok(rh)) return null;
  const torso = len(mid(ls, rs), mid(lh, rh));
  if (torso < 0.05) return null;
  const s: SigSample = { shoulders: len(ls, rs) / torso, hips: len(lh, rh) / torso };
  const both = (pairs: [V3 | undefined, V3 | undefined][]) => {
    const v = pairs.filter(([a, b]) => ok(a) && ok(b)).map(([a, b]) => len(a!, b!));
    return v.length ? v.reduce((x, y) => x + y, 0) / v.length : null;
  };
  const upper = both([[ls, kp[I.le]], [rs, kp[I.re]]]);
  const fore = both([[kp[I.le], kp[I.lw]], [kp[I.re], kp[I.rw]]]);
  const thigh = both([[lh, kp[I.lk]], [rh, kp[I.rk]]]);
  if (upper) s.upperArm = upper / torso;
  if (upper && fore) s.forearm = fore / upper;
  if (thigh) s.thigh = thigh / torso;
  return s;
}

const median = (v: number[]) => { const s = v.slice().sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

/** A running signature: the recent samples of each feature, and their medians. */
export class BodySignature {
  private v: Record<Feature, number[]> = { shoulders: [], upperArm: [], forearm: [], thigh: [], hips: [] };
  private n = 0;
  add(s: SigSample | null) {
    if (!s) return;
    this.n++;
    for (const f of FEATURES) {
      const x = s[f];
      if (x === undefined || !Number.isFinite(x) || x <= 0) continue;
      this.v[f].push(x);
      if (this.v[f].length > KEEP) this.v[f].shift();
    }
  }
  /** Frames added (with shoulders and hips). */
  get count() { return this.n; }
  clear() { for (const f of FEATURES) this.v[f] = []; this.n = 0; }
  /** The medians of features with at least `min` samples. */
  medians(min = 1): SigSample {
    const out: SigSample = {};
    for (const f of FEATURES) if (this.v[f].length >= min) out[f] = median(this.v[f]);
    return out;
  }
}

/** How different two signatures are: the mean |log ratio| over the features both have, or null with too few. */
export function sigDiff(a: SigSample, b: SigSample): number | null {
  const d = FEATURES.filter((f) => a[f] !== undefined && b[f] !== undefined).map((f) => Math.abs(Math.log(a[f]! / b[f]!)));
  return d.length >= MIN_COMMON ? d.reduce((x, y) => x + y, 0) / d.length : null;
}

/** Same / different / can't tell, for a learned signature and a newcomer's. */
export function compare(learned: BodySignature, other: BodySignature): { verdict: "same" | "different" | "unknown"; diff: number | null } {
  if (learned.count < LEARN_MIN || other.count < CHECK_MIN) return { verdict: "unknown", diff: null };
  const diff = sigDiff(learned.medians(10), other.medians(Math.min(5, CHECK_MIN)));
  if (diff === null) return { verdict: "unknown", diff };
  return { verdict: diff > SIG_DIFF ? "different" : diff < SIG_SAME ? "same" : "unknown", diff };
}
