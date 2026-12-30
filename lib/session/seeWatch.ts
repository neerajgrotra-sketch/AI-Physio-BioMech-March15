// ============================================================
// lib/session/seeWatch.ts — when Leena can't see the patient well enough (v0.136.0)
// ============================================================
// Run A-A80A615E (the owner: "as the user moved back and they tried to do side bends, pose tracker seems to leave the
// user body.. failed session"; then: "when Leena is not able to guide the person, we have no guidance to user for
// lighting, repositioning or even skipping the exercise"). In Side Bend Right, leaning toward a dark table in a dark
// top, the tracker put the lower arm and the hip on the table's edge. The person check took the bent skeleton for
// someone else and asked a "stranger" to raise a hand, again and again; nothing was counted in 100 s, and nobody told
// the patient what to change. Her picture check had blamed "a dim room", but the brightness measured at set-up was good
// (88-90): what failed was a dark top against dark furniture.
//
// This watch measures, each frame of an exercise under way, whether the camera can follow the patient:
//   - the body points jumped in a way a body can't (the torso suddenly much shorter or longer than this patient's), or
//   - the points the arms and hips need are hardly seen (`LOW_SCORE`), or
//   - the person check lost the patient with nobody else in view (a slip: lib/people/personLock.ts).
// Over `WINDOW_MS`, when at least `TROUBLE_SHARE` of the frames are like that, she is in trouble seeing them. Then:
//   1. after `tipAfterMs` of trouble, ONE instruction for the likeliest cause, measured, not guessed: the points slipping
//      off to one side ("step away from the furniture"), a dark picture ("turn on a light"), the patient small in the
//      picture ("step closer"), else more light and a plain background. At most `maxTips` an exercise, `TIP_GAP_MS`
//      apart, each a different cause where there is one.
//   2. once it clears after a tip, "That's better…" once.
//   3. after `skipAfterMs` of trouble in the exercise (time she couldn't see them), the exercise is skipped, with an
//      apology; the screen may try it once more at the end of the session.
// Pure: no DOM. Body points are picture fractions (x across, y down) with scores 0..1, as the loop's frames.
// ============================================================

import { ruleFor, sideOf } from "@/lib/exercises/rulebook";
import { isSideBend } from "@/lib/exercises/sideBendFlow";
import { REGISTRY } from "@/lib/exercises/movements";

export const WINDOW_MS = 10000;
export const TROUBLE_SHARE = 0.25;    // this share of the window's frames bad: trouble (slips come in bursts)
export const CLEAR_SHARE = 0.1;       // under this over `CLEAR_MS`: clear again
export const CLEAR_MS = 10000;         // trouble ends once this long has had almost no bad frames (slips come and go in bursts)
export const TIP_GAP_MS = 15000;
export const PAUSE_MS = 2000;        // not watching for longer than this (placement, a rest): start the look afresh
export const NOW_MS = 3000;          // a tip needs the trouble in the last this long too
export const LOW_SCORE = 0.5;
export const LOW_POINTS = 2;          // this many of the arms' and hips' points hardly seen: a bad frame
export const TORSO_LOW = 0.7;         // the torso this share of the patient's, or less, or
export const TORSO_HIGH = 1.4;        // this share or more: the points jumped
export const SQUASH = 0.55;           // the shoulders this share of their usual width against the torso, or less: squashed
export const BASE_FRAMES = 30;        // good frames before the patient's torso is known
export const DARK = 55;               // the picture's brightness under this: dark (as the set-up scan)
export const SMALL_TORSO = 0.18;      // the torso under this share of the picture's height: small in the picture
export const SIDE_SHARE = 0.7;        // the bad points off to one side this often: that side
export const SIDE_MIN = 8;

export type SeeTune = { tipAfterMs: number; maxTips: number; skipAfterMs: number };
export const SEE_DEFAULTS: SeeTune = { tipAfterMs: 8000, maxTips: 2, skipAfterMs: 45000 };

export type Pt = { x: number; y: number; score?: number };
export type SeeFrame = {
  t: number;
  /** An exercise under way, the reps open and the patient placed (other holds, a breather or a safety check: false). */
  active: boolean;
  lm: Partial<Record<string, Pt>> | null;
  /** The person check lost the patient with nobody else in view (lib/people/personLock.ts `slipping`). */
  slip?: boolean;
  /** The body points this exercise needs (`neededFor`); default the arms', shoulders' and hips'. */
  needed?: readonly string[];
  /** v0.165.1: facing the camera (default: the points name a left shoulder); side on, the better-seen side is enough. */
  facing?: boolean;
  /** v0.165.1: facing, the better-seen of the two arms is enough (an alternating side bend: one arm reaches at a time,
   *  the other hangs by the side and reads faintly). */
  eitherArm?: boolean;
  /** The picture's brightness (0-255), when sampled. */
  brightness?: number | null;
};

export type SeeCause = "side_right" | "side_left" | "dark" | "closer" | "light";
export type SeeEvent =
  | { kind: "tip"; cause: SeeCause; line: string; n: number }
  | { kind: "better"; line: string }
  | { kind: "skip"; lostMs: number; tips: number };

const NEEDED = ["left_shoulder", "right_shoulder", "left_elbow", "right_elbow", "left_wrist", "right_wrist", "left_hip", "right_hip"];

/** The points an exercise needs. Facing the camera (arms, side bends): the shoulders, the hips and the working arm's
 *  elbow and wrist (`arms`: the raised arm, both, or a side bend's reaching arm); a resting arm against a dark top
 *  often reads faintly and doesn't matter. Side on (knees, sit to stand): the measured side's hip, knee and ankle (the
 *  far limb is hidden by the body). */
export function neededFor(group: "upper" | "lower", arms: ReadonlyArray<"left" | "right">): string[] {
  if (group === "upper") return ["left_shoulder", "right_shoulder", "left_hip", "right_hip", ...arms.flatMap((a) => [`${a}_elbow`, `${a}_wrist`])];
  return arms.flatMap((x) => [`${x}_hip`, `${x}_knee`, `${x}_ankle`]);
}
/** The points for an exercise by its name: the rulebook's group, and the working arm (a side bend reaches with the
 *  arm opposite the lean) or the measured leg. */
export function neededForSlug(slug: string | null | undefined): string[] {
  const rule = ruleFor(slug), side = slug ? sideOf(slug) : null;
  const both: ("left" | "right")[] = ["left", "right"];
  if (!rule) return NEEDED;
  if (rule.group === "lower") return neededFor("lower", side === "left" || side === "right" ? [side] : both);
  if (isSideBend(slug)) return neededFor("upper", side === "right" ? ["left"] : side === "left" ? ["right"] : both);
  return neededFor("upper", side === "left" || side === "right" ? [side] : both);
}
/** v0.165.1 (run A-38ECBED2 on 29 Dec, the owner: "Leena could not finish the alternating side bends. It skipped it"):
 *  what the watch looks at for an exercise. The alternating side bend listed both arms, so the hanging arm, faint
 *  against the body, made 300-700 frames "bad" and skipped it twice while the tracking was 96% sure and reps counted
 *  (watching only the raised arm: none bad). Now either arm is enough there. And an upper-body exercise filmed side on
 *  (the curls) is watched side on: the near side's points, the better-seen side enough, no "the shoulders squashed"
 *  (side on they always overlap), which gave false "more light" tips through curls whose every rep counted. */
export function seeSpecFor(slug: string | null | undefined): { needed: string[]; facing: boolean; eitherArm: boolean } {
  const rule = ruleFor(slug), side = slug ? sideOf(slug) : null;
  const def = slug ? REGISTRY.find((m) => Object.values(m.slugs).includes(slug)) : undefined;
  const arms: ("left" | "right")[] = side === "left" || side === "right" ? [side] : ["left", "right"];
  if (rule?.group === "upper" && def?.camera.view === "side")
    return { needed: arms.flatMap((a) => [`${a}_shoulder`, `${a}_hip`, `${a}_elbow`, `${a}_wrist`]), facing: false, eitherArm: false };
  const needed = neededForSlug(slug);
  return { needed, facing: needed.includes("left_shoulder") && needed.includes("right_shoulder") || rule?.group !== "lower" && !!rule,
    eitherArm: isSideBend(slug) && side !== "left" && side !== "right" };
}

/** In the picture (a point past its edge is a framing matter: the placement check says so itself). */
const inside = (p?: Pt) => !!p && p.x >= 0.01 && p.x <= 0.99 && p.y >= 0.01 && p.y <= 0.99;
const seen = (p?: Pt) => !!p && (p.score ?? 1) >= LOW_SCORE;
const mid = (a?: Pt, b?: Pt) => (a && b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : null);

/** The patient's side for a slip on the picture's side: facing the camera (not mirrored), their right is the picture's left. */
export const TIP_LINES: Record<SeeCause, string> = {
  side_right: "I keep losing you against what's on your right. Could you take a step to your left, into open space?",
  side_left: "I keep losing you against what's on your left. Could you take a step to your right, into open space?",
  dark: "It's a bit dark for me to see you. Could you turn on a light in front of you, or open the curtains?",
  closer: "You're quite small in the picture. Could you take a step closer to the camera?",
  light: "I'm having trouble seeing you clearly. More light in front of you would help, and a plain wall behind you if you can.",
};
/** Before the first side bend: room to lean, away from furniture the tracker can mistake for an arm or a hip. */
export const SPACE_LINE = "For the side bends, give yourself an arm's length of clear space on each side, away from tables and chairs, so I can see your arms against the wall.";
export const BETTER_LINE = "That's better, I can see you again. Let's carry on.";
export const skipLine = (name: string, retry: boolean) =>
  `I'm sorry, I can't see you well enough to count ${name} properly. ` +
  (retry ? "Let's leave it for now, and try it once more at the end." : "Let's leave it for now and move on. I'll let your physio know.");
export const retryLine = (name: string) => `Before we finish, let's try ${name} once more. If I still can't see you, we'll leave it there.`;

type Sample = { t: number; bad: boolean; side: -1 | 0 | 1; brightness: number | null };

export class SeeWatch {
  private tune: SeeTune;
  private samples: Sample[] = [];
  private torsos: number[] = [];
  private torso: number | null = null;
  private ratios: number[] = [];
  private ratio: number | null = null;
  private troubleSince: number | null = null;
  private pausedAt: number | null = null;
  private lostMs = 0;
  private lastT: number | null = null;
  private tips: SeeCause[] = [];
  private tipAt = -Infinity;
  private betterSaid = true;
  private skipped = false;

  constructor(tune: Partial<SeeTune> = {}) { this.tune = { ...SEE_DEFAULTS, ...tune }; }

  /** Start again for a new exercise (the patient's torso is kept: the same person, the same camera). */
  reset(tune?: Partial<SeeTune>) {
    if (tune) this.tune = { ...SEE_DEFAULTS, ...tune };
    this.samples = []; this.troubleSince = null; this.pausedAt = null; this.lostMs = 0; this.lastT = null;
    this.tips = []; this.tipAt = -Infinity; this.betterSaid = true; this.skipped = false;
  }
  /** Forget the patient's torso (a change of position: seated, side on). */
  newPosition() { this.torsos = []; this.torso = null; this.ratios = []; this.ratio = null; }

  get troubled() { return this.troubleSince !== null; }
  get lost() { return this.lostMs; }
  get tipsGiven() { return this.tips.length; }

  /** One frame's verdict: bad (and which side its stray points are on), or good. */
  judge(f: SeeFrame): { bad: boolean; side: -1 | 0 | 1; torso: number | null; ratio: number | null } {
    const lm = f.lm;
    if (!lm) return { bad: false, side: 0, torso: null, ratio: null };
    const sh = mid(lm.left_shoulder, lm.right_shoulder), hp = mid(lm.left_hip, lm.right_hip);
    const torso = sh && hp && seen(lm.left_shoulder) && seen(lm.right_shoulder) && seen(lm.left_hip) && seen(lm.right_hip)
      ? Math.hypot(sh.x - hp.x, sh.y - hp.y) : null;
    const need = f.needed ?? NEEDED;
    const facing = f.facing ?? need.includes("left_shoulder");
    const lowIn = (ks: readonly string[]) => ks.filter((k) => !seen(lm[k]) && (!lm[k] || inside(lm[k]))).length;
    const sides = (ks: readonly string[]) => ["left", "right"].map((x) => ks.filter((k) => k.startsWith(x))).filter((g) => g.length);
    const armPt = (k: string) => /_(elbow|wrist)$/.test(k);
    // Side on with both legs (or arms) to watch, the far one hides behind the near one: the better-seen side is enough.
    // Facing with `eitherArm`: the trunk's points, and the better-seen arm.
    const low = !facing ? Math.min(...sides(need).map(lowIn))
      : f.eitherArm ? lowIn(need.filter((k) => !armPt(k))) + Math.min(...sides(need.filter(armPt)).map(lowIn), Infinity)
      : lowIn(need);
    // The shoulders' span (not just across: in a side bend the shoulder line tilts, and that is no squash).
    const shW = seen(lm.left_shoulder) && seen(lm.right_shoulder) ? Math.hypot(lm.left_shoulder!.x - lm.right_shoulder!.x, lm.left_shoulder!.y - lm.right_shoulder!.y) : null;
    const ratio = shW !== null && torso ? shW / torso : null;
    // The torso suddenly shorter or longer, unless the shoulders changed with it (the whole body smaller or bigger:
    // they stepped back or forward, which is no slip).
    const scaled = ratio !== null && this.ratio !== null && ratio > TORSO_LOW * this.ratio && ratio < TORSO_HIGH * this.ratio;
    const jumped = torso !== null && this.torso !== null && (torso < TORSO_LOW * this.torso || torso > TORSO_HIGH * this.torso) && !scaled
      // Facing the camera, the shoulders suddenly narrow against the torso: the skeleton squashed (or they turned,
      // which the placement check says itself).
      || facing && ratio !== null && this.ratio !== null && ratio < SQUASH * this.ratio;
    const bad = !!f.slip || low >= LOW_POINTS || jumped;
    // Which side the stray points are on: the hardly-seen or far-flung arm and hip points, against the shoulders' middle.
    let side: -1 | 0 | 1 = 0;
    if (bad && sh) {
      const ref = this.torso ?? torso ?? 0.25;
      const stray = need.map((k) => lm[k]).filter((p): p is Pt => !!p && (!seen(p) || Math.abs(p.x - sh.x) > 0.9 * ref));
      const dx = stray.reduce((s, p) => s + (p.x - sh.x), 0);
      if (stray.length && Math.abs(dx) > 0.2 * ref) side = dx < 0 ? -1 : 1;
    }
    return { bad, side, torso, ratio };
  }

  update(f: SeeFrame): SeeEvent[] {
    const out: SeeEvent[] = [];
    const dt = this.lastT === null ? 0 : Math.max(0, Math.min(500, f.t - this.lastT));
    this.lastT = f.t;
    if (!f.active || this.skipped) { if (this.pausedAt === null) this.pausedAt = f.t; return out; }
    // Back from a pause of more than a moment (the placement check, a rest): that is a fresh look, not old trouble.
    if (this.pausedAt !== null && f.t - this.pausedAt > PAUSE_MS) { this.samples = []; this.troubleSince = null; }
    this.pausedAt = null;
    const j = this.judge(f);
    if (!j.bad && j.torso !== null) {
      // The patient's torso: learned from good frames, then followed slowly.
      if (this.torso === null) { this.torsos.push(j.torso); if (this.torsos.length >= BASE_FRAMES) this.torso = [...this.torsos].sort((a, b) => a - b)[Math.floor(this.torsos.length / 2)]; }
      else this.torso += (j.torso - this.torso) * 0.01;
      if (j.ratio !== null) {
        if (this.ratio === null) { this.ratios.push(j.ratio); if (this.ratios.length >= BASE_FRAMES) this.ratio = [...this.ratios].sort((a, b) => a - b)[Math.floor(this.ratios.length / 2)]; }
        else this.ratio += (j.ratio - this.ratio) * 0.01;
      }
    }
    this.samples.push({ t: f.t, bad: j.bad, side: j.side, brightness: f.brightness ?? null });
    while (this.samples.length && this.samples[0].t < f.t - WINDOW_MS) this.samples.shift();

    const share = (ms: number) => { const s = this.samples.filter((x) => x.t >= f.t - ms); return s.length ? s.filter((x) => x.bad).length / s.length : 0; };
    if (this.troubleSince === null) {
      if (this.samples.length >= 10 && f.t - this.samples[0].t >= WINDOW_MS / 2 && share(WINDOW_MS) >= TROUBLE_SHARE) this.troubleSince = f.t;
    } else if (share(CLEAR_MS) < CLEAR_SHARE && f.t - this.tipAt >= CLEAR_MS) {
      this.troubleSince = null;
      if (this.tips.length && !this.betterSaid) { this.betterSaid = true; out.push({ kind: "better", line: BETTER_LINE }); }
      return out;
    }
    if (this.troubleSince === null) return out;
    this.lostMs += dt;

    if (this.lostMs >= this.tune.skipAfterMs) {
      this.skipped = true;
      out.push({ kind: "skip", lostMs: Math.round(this.lostMs), tips: this.tips.length });
      return out;
    }
    // A tip only while it is still happening (the last few seconds), not as it eases off.
    if (this.tips.length < this.tune.maxTips && f.t - this.troubleSince >= this.tune.tipAfterMs && f.t - this.tipAt >= TIP_GAP_MS && share(NOW_MS) >= TROUBLE_SHARE && this.samples.filter((x) => x.t >= f.t - NOW_MS).length >= 10) {
      const cause = this.causes().find((c) => !this.tips.includes(c)) ?? "light";
      this.tips.push(cause); this.tipAt = f.t; this.betterSaid = false;
      out.push({ kind: "tip", cause, line: TIP_LINES[cause], n: this.tips.length });
    }
    return out;
  }

  /** The likely causes, most likely first, from what was measured over the window. */
  causes(): SeeCause[] {
    const bad = this.samples.filter((s) => s.bad);
    const out: SeeCause[] = [];
    const sides = bad.filter((s) => s.side !== 0);
    const left = sides.filter((s) => s.side < 0).length, right = sides.length - left;
    // The picture's left is the patient's right (facing the camera, not mirrored).
    if (sides.length >= SIDE_MIN && Math.max(left, right) >= SIDE_SHARE * sides.length) out.push(left > right ? "side_right" : "side_left");
    const b = this.samples.map((s) => s.brightness).filter((x): x is number => x !== null).sort((a, c) => a - c);
    if (b.length && b[Math.floor(b.length / 2)] < DARK) out.push("dark");
    if (this.torso !== null && this.torso < SMALL_TORSO) out.push("closer");
    out.push("light");
    return out;
  }
}
