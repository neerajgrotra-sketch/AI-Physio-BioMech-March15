// ============================================================
// lib/session/trackCheck.ts — are the body points stuck to the body while it moves? (v0.139.0)
// ============================================================
// The owner: "once all the calibration is done, then we know that the body, like the measurement points are fully
// attached to the body properly". Seeing a point is not enough: a tracker that has slipped onto the chair or the wall
// still reports one, confidently. While the patient sweeps their arms (or lifts their feet) in the set-up check
// (lib/conductor/goals/setupCheck.ts), every frame goes in here, and three things that a real body can't do are counted:
//   - a bone that stretches: the upper arm, forearm, thigh or shin longer than it can be against the trunk (MAX_BONE);
//     a point that has jumped to the background stretches it. Shrinking is normal in a flat picture (a forearm pointing
//     at the camera), so it doesn't count;
//   - left and right swapped: facing the camera, the left wrist (or ankle) on the right shoulder's side by a clear margin;
//   - a jump: a point moving further between two frames than a hand can.
// Pure; tested by trackCheck.test.ts, and tuned on the recorded sessions (no false alarm on the side raises, side bends
// and knee extensions there, see the test).
// ============================================================

export type Pt = { x: number; y: number; score?: number };
export type Lms = Partial<Record<string, Pt>>;
export type Limb = "arms" | "legs";

export const SEEN = 0.5;
// A bone pointing at the camera looks shorter (a flat picture), so only a STRETCH counts: longer than a real body's
// bone can be against its own trunk (shoulders to hips). An adult's upper arm or forearm is about 0.5-0.6 of the trunk,
// a thigh or shin about 0.8-0.9: MAX_BONE allows nearly double. (Against the bone's own median, or counting shrinking,
// it fired in 15-30% of good recordings' windows: forearms resting on the lap set a short median.)
export const MAX_BONE: Record<Limb, number> = { arms: 1.0, legs: 1.5 };
export const OFF_SHARE = 0.15;      // the share of a bone's frames stretched before it counts
export const SWAP_SHARE = 0.15;
export const JUMP_SPEED = 4;        // picture-widths a second: no hand moves that fast (frames under 100 ms apart)
export const JUMP_MIN = 0.15;       // and at least this far (of the picture): smaller flicker is the tracker's usual noise
export const JUMPS = 5;           // in one sweep: persistent flicker, not one bad frame
export const MIN_FRAMES = 10;

const BONES: Record<Limb, [string, string][]> = {
  arms: [["left_shoulder", "left_elbow"], ["left_elbow", "left_wrist"], ["right_shoulder", "right_elbow"], ["right_elbow", "right_wrist"]],
  legs: [["left_hip", "left_knee"], ["left_knee", "left_ankle"], ["right_hip", "right_knee"], ["right_knee", "right_ankle"]],
};
const ENDS: Record<Limb, [string, string]> = { arms: ["left_wrist", "right_wrist"], legs: ["left_ankle", "right_ankle"] };
const MOVERS: Record<Limb, string[]> = { arms: ["left_elbow", "left_wrist", "right_elbow", "right_wrist"], legs: ["left_knee", "left_ankle", "right_knee", "right_ankle"] };

const seen = (p: Pt | undefined): p is Pt => !!p && (p.score ?? 1) >= SEEN;
const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);

export type TrackVerdict = {
  ok: boolean;
  frames: number;
  /** The worst bone's share of frames off its length. */
  offShare: number;
  offBone: string | null;
  swapShare: number;
  jumps: number;
  why: string | null;
};

export class TrackCheck {
  private lens = new Map<string, number[]>();
  private n = 0;
  private swapN = 0;
  private swapOf = 0;
  private jumpN = 0;
  private last: { t: number; lm: Lms } | null = null;

  constructor(readonly limb: Limb) {}

  /** The body's own scale: the trunk (mid-shoulders to mid-hips), else the shoulder width. */
  private scale(lm: Lms): number | null {
    const ls = lm.left_shoulder, rs = lm.right_shoulder, lh = lm.left_hip, rh = lm.right_hip;
    if (seen(ls) && seen(rs) && seen(lh) && seen(rh)) {
      return Math.hypot((ls.x + rs.x - lh.x - rh.x) / 2, (ls.y + rs.y - lh.y - rh.y) / 2) || null;
    }
    if (seen(ls) && seen(rs)) return dist(ls, rs) * 1.6 || null;
    return null;
  }

  add(t: number, lm: Lms | null) {
    if (!lm) { this.last = null; return; }
    const sc = this.scale(lm);
    if (!sc) return;
    this.n++;
    for (const [a, b] of BONES[this.limb]) {
      const pa = lm[a], pb = lm[b];
      if (!seen(pa) || !seen(pb)) continue;
      const k = `${a}-${b}`;
      const arr = this.lens.get(k) ?? [];
      arr.push(dist(pa, pb) / sc);
      this.lens.set(k, arr);
    }
    // Left and right: only when clearly facing the camera (the shoulders wide apart, the left on the picture's right).
    const ls = lm.left_shoulder, rs = lm.right_shoulder;
    const [le, re] = ENDS[this.limb];
    const pl = lm[le], pr = lm[re];
    if (seen(ls) && seen(rs) && seen(pl) && seen(pr) && ls.x - rs.x > sc * 0.45) {
      this.swapOf++;
      if (pr.x - pl.x > (ls.x - rs.x) * 0.5) this.swapN++;
    }
    if (this.last && t - this.last.t <= 100) {
      for (const k of MOVERS[this.limb]) {
        const a = this.last.lm[k], b = lm[k];
        const d = seen(a) && seen(b) ? dist(a, b) : 0;
        if (d >= JUMP_MIN && d / Math.max(t - this.last.t, 16) * 1000 > JUMP_SPEED) this.jumpN++;
      }
    }
    this.last = { t, lm };
  }

  verdict(): TrackVerdict {
    let offShare = 0, offBone: string | null = null;
    for (const [k, arr] of this.lens) {
      if (arr.length < MIN_FRAMES) continue;
      const share = arr.filter((v) => v > MAX_BONE[this.limb]).length / arr.length;
      if (share > offShare) { offShare = share; offBone = k; }
    }
    const swapShare = this.swapOf >= MIN_FRAMES ? this.swapN / this.swapOf : 0;
    const r = (x: number) => Math.round(x * 100) / 100;
    const why = this.n < MIN_FRAMES ? null
      : offShare > OFF_SHARE ? `${offBone!.replace(/_/g, " ")} stretched in ${Math.round(offShare * 100)}% of frames`
      : swapShare > SWAP_SHARE ? `left and right swapped in ${Math.round(swapShare * 100)}% of frames`
      : this.jumpN >= JUMPS ? `${this.jumpN} points jumped` : null;
    return { ok: why === null, frames: this.n, offShare: r(offShare), offBone, swapShare: r(swapShare), jumps: this.jumpN, why };
  }
}
