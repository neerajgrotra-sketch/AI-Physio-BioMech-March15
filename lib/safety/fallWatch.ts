// ============================================================
// lib/safety/fallWatch.ts
// ============================================================
// A possible fall (v0.82.0, docs/LEENA.md S4, the owner's decision 4: pause and ask on screen, never a safety device).
// The body points can't tell a fall from a deliberate drop to the floor, so this only says "possibly": the head drops
// fast (`DROP` torso lengths within `DROP_MS`), and then within `SETTLE_MS` either
//   - "down": the head ends at or below where the hips were before the drop, or the trunk lies over (`LYING_DEG` from
//     upright), and stays there still (`STILL` torso lengths) for `STILL_MS`; or
//   - "gone": the person vanishes for `GONE_MS`, last seen low in the picture (`LOW_Y`), not walking off to a side.
// Sitting down, even fast, ends upright with the head above the hips' old place, so it never fires; nor does leaning
// forward or bending to the side (they don't drop the head far, or end upright).
// Geometry in true image proportions (x × width / height, as the features do). Points under `MIN_SCORE` are unseen.
// The size is the torso learned while upright (never under 0.8 of the shoulders' guess). The hips must be in view before a drop.
// Once fired it stays fired until `reset()`. Pure: fallWatch.test.ts, which also runs it over every real recording
// (it must never fire there).
// ============================================================

import type { PoseFrame } from "@/lib/types/pose";

export const MIN_SCORE = 0.35;
export const DROP = 0.9;           // torso lengths the head falls…
export const DROP_MS = 1200;       // …within this long
export const MIN_DROP_Y = 0.2;     // and at least this share of the picture's height (a small, far body is noisy)
export const SETTLE_MS = 4000;     // after the drop, how long to see where they end up
export const LYING_DEG = 60;       // the trunk this far from upright: lying over
export const STILL = 0.25;         // torso lengths the head may move and still be still
export const STILL_MS = 1500;
export const GONE_MS = 1500;
export const LOW_Y = 0.6;          // last seen this low in the picture (0 top, 1 bottom)
export const ROSE = 0.3;           // gone: the head may have come back up no more than this (torso lengths) before vanishing
export const UPRIGHT_DEG = 35;     // the trunk counts as upright for learning its length
export const UPSIDE_DOWN_DEG = 120; // shoulders well below the hips: a tracking error, not a body; the frame is skipped
export const MAX_STEP = 0.4;       // no one frame may carry more than this share of the drop (a jump is tracking, not a fall; a real fall
                                   // takes about 0.5-0.8 s, many frames, each under a fifth of it)
export const MIN_DROP_FRAMES = 3;
export const MAX_GAP_MS = 250;    // the drop must be seen throughout: lost tracking mid-way isn't a drop we saw
const SW_TO_TORSO = 1.4;
/** v0.112.0 (run A-AF4BADA2, a false "Are you all right?" in Both Arms Raise): the patient walked off the right side
 *  close to the camera, the head low as they bent past the lens, and vanished. "Gone" counts only a body last seen away
 *  from the picture's sides: the nose within `SIDE` of a side edge, or a seen shoulder guessed beyond one, is leaving
 *  by the side. */
export const SIDE = 0.1;
export function atSide(f: PoseFrame | null): boolean {
  const lm = f?.landmarks as Record<string, { x: number; y: number; score?: number } | undefined> | undefined;
  if (!lm) return false;
  const n = lm.nose;
  if (n && (n.score ?? 1) >= MIN_SCORE && (n.x <= SIDE || n.x >= 1 - SIDE)) return true;
  return ["left_shoulder", "right_shoulder"].some((k) => { const p = lm[k]; return !!p && (p.score ?? 1) >= MIN_SCORE && (p.x < 0 || p.x > 1); });
}

export type FallKind = "down" | "gone";
export type FallEvent = { kind: FallKind; at: number; dropAt: number; drop: number };

type Sample = { t: number; headY: number; hipY: number | null; tilt: number | null; x: number; side: boolean };
type P = { x: number; y: number };

const seen = (f: PoseFrame | null, n: string): P | null => {
  const p = (f?.landmarks as Record<string, { x: number; y: number; score?: number } | undefined> | undefined)?.[n];
  // Points the model guesses beyond the picture's edge don't count (close to the camera it puts the head above the top).
  return p && (p.score ?? 1) >= MIN_SCORE && p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1 ? { x: p.x, y: p.y } : null;
};
const mid = (a: P | null, b: P | null): P | null => (a && b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : a ?? b);

/** One frame's body, in image heights (x scaled to true proportions). Null: nobody seen. */
export function readFrame(f: PoseFrame | null): { head: P; hips: P | null; torso: number | null; sw: number | null; tilt: number | null } | null {
  if (!f || f.personDetected === false) return null;
  const ar = f.sourceWidth && f.sourceHeight ? f.sourceWidth / f.sourceHeight : 16 / 9;
  const sc = (p: P | null) => (p ? { x: p.x * ar, y: p.y } : null);
  const ls = sc(seen(f, "left_shoulder")), rs = sc(seen(f, "right_shoulder"));
  const lh = sc(seen(f, "left_hip")), rh = sc(seen(f, "right_hip"));
  const sh = mid(ls, rs);
  const head = sc(seen(f, "nose")) ?? sh;
  if (!head) return null;
  const hips = mid(lh, rh);
  const torso = sh && hips ? Math.hypot(sh.x - hips.x, sh.y - hips.y) : null;
  const sw = ls && rs ? Math.hypot(ls.x - rs.x, ls.y - rs.y) : null;
  // The trunk's angle from upright (shoulders straight above the hips = 0, lying = 90).
  const tilt = sh && hips && torso && torso > 1e-3 ? (Math.acos(Math.max(-1, Math.min(1, (hips.y - sh.y) / torso))) * 180) / Math.PI : null;
  return { head, hips, torso, sw, tilt };
}

/** v0.107.0 (run A-84145236 round 5, a false "Are you all right?"): close to the camera the model guessed the hips
 *  ABOVE the shoulders, off the top of the picture (score 0.3-0.8), for half a second, and the head seemed to fall 0.7
 *  of the picture. Guessed hips (any score, inside the picture or not) above the shoulders by `HIPS_ABOVE` picture
 *  heights make the frame a tracking error, skipped like an upside-down body. */
export const HIPS_ABOVE = 0.05;
export function hipsGuessedAbove(f: PoseFrame | null): boolean {
  const lm = f?.landmarks as Record<string, { x: number; y: number; score?: number } | undefined> | undefined;
  if (!lm) return false;
  const ys = (a: string, b: string, minScore: number) => {
    const v = [lm[a], lm[b]].filter((p): p is { x: number; y: number; score?: number } => !!p && (p.score ?? 1) >= minScore).map((p) => p.y);
    return v.length ? v.reduce((x, y) => x + y, 0) / v.length : null;
  };
  const sh = ys("left_shoulder", "right_shoulder", MIN_SCORE);
  const hip = ys("left_hip", "right_hip", 0);
  return sh !== null && hip !== null && hip < sh - HIPS_ABOVE;
}

export class FallWatch {
  private hist: Sample[] = [];
  private size: number | null = null;        // the torso, learned while upright
  private sizes: number[] = [];
  private sws: number[] = [];
  private drop: { at: number; headY: number; hipY: number | null; amount: number; lowest: number; size: number } | null = null;
  private goneSince: number | null = null;
  private lastSeen: Sample | null = null;
  private fired: FallEvent | null = null;

  get event(): FallEvent | null { return this.fired; }

  reset() { this.hist = []; this.drop = null; this.goneSince = null; this.fired = null; this.lastSeen = null; }

  /** One frame (the patient's, or null with nobody seen). Returns the event the frame it fires. */
  update(t: number, frame: PoseFrame | null): FallEvent | null {
    if (this.fired) return null;
    const b = readFrame(frame);
    if (b && b.tilt !== null && b.tilt > UPSIDE_DOWN_DEG) return null; // garbage: neither seen nor gone
    if (b && hipsGuessedAbove(frame)) return null;                    // the same, with the hips guessed off the top
    if (!b) {
      if (this.goneSince === null) this.goneSince = t;
      if (this.drop && t - this.drop.at <= SETTLE_MS + GONE_MS && t - this.goneSince >= GONE_MS && this.lastSeen
          && !this.lastSeen.side && this.lastSeen.headY >= LOW_Y && this.lastSeen.headY >= this.drop.lowest - ROSE * this.drop.size) {
        return this.fire("gone", t);
      }
      if (this.drop && t - this.drop.at > SETTLE_MS + GONE_MS) this.drop = null;
      return null;
    }
    this.goneSince = null;
    // The size: the upright torso (median of the last 30 upright frames), else from the shoulders.
    // The head-to-hips height counts too (a torso read short when the shoulders are guessed low): about 1.25 torsos.
    if (b.torso && b.tilt !== null && b.tilt < UPRIGHT_DEG && !this.drop && b.hips) {
      this.sizes.push(Math.max(b.torso, (b.hips.y - b.head.y) / 1.25));
      if (this.sizes.length > 30) this.sizes.shift();
      const s = [...this.sizes].sort((a, c) => a - c);
      this.size = s[Math.floor(s.length / 2)];
    }
    // Leaning toward the camera shortens the torso in the picture but not the shoulders: never under 0.8 of their guess.
    if (b.sw) { this.sws.push(b.sw); if (this.sws.length > 30) this.sws.shift(); }
    const swM = this.sws.length ? [...this.sws].sort((a, c) => a - c)[Math.floor(this.sws.length / 2)] : null;
    const fromSw = swM ? swM * SW_TO_TORSO : null;
    const size = this.size !== null ? Math.max(this.size, (fromSw ?? 0) * 0.8) : fromSw;
    const smp: Sample = { t, headY: b.head.y, hipY: b.hips?.y ?? null, tilt: b.tilt, x: b.head.x, side: atSide(frame) };
    this.lastSeen = smp;
    this.hist.push(smp);
    while (this.hist.length && t - this.hist[0].t > DROP_MS + STILL_MS + SETTLE_MS) this.hist.shift();
    if (!size) return null;

    // A drop: the head now at least DROP torso lengths below its highest point in the last DROP_MS.
    if (!this.drop) {
      let top: Sample | null = null;
      for (const h of this.hist) if (t - h.t <= DROP_MS && (!top || h.headY < top.headY)) top = h;
      if (top && b.head.y - top.headY >= Math.max(DROP * size, MIN_DROP_Y) && this.smooth(top, b.head.y)) {
        // Where the hips were before it (the latest seen at or before the top), else a guess below the head.
        // Only with the hips in view just before it: framed close (head and shoulders), a drop can't be judged.
        let hipY: number | null = null;
        for (const h of this.hist) if (h.t <= top.t && h.t >= top.t - 500 && h.hipY !== null) hipY = h.hipY;
        if (hipY === null) return null;
        this.drop = { at: t, headY: top.headY, hipY, amount: (b.head.y - top.headY) / size, lowest: b.head.y, size };
      }
      return null;
    }
    if (t - this.drop.at > SETTLE_MS + STILL_MS) { this.drop = null; return null; }
    this.drop.lowest = Math.max(this.drop.lowest, b.head.y);
    // Down: low (the head at or below the hips' old place) or lying over, and still for STILL_MS.
    const low = (y: number, tilt: number | null) => y >= (this.drop!.hipY as number) - 0.1 * size || (tilt !== null && tilt >= LYING_DEG);
    if (!low(b.head.y, b.tilt)) return null;
    const recent = this.hist.filter((h) => t - h.t <= STILL_MS && h.t >= this.drop!.at);
    if (!recent.length || t - recent[0].t < STILL_MS * 0.9) return null;
    if (!recent.every((h) => low(h.headY, h.tilt))) return null;
    const ys = recent.map((h) => h.headY);
    if (Math.max(...ys) - Math.min(...ys) > STILL * size) return null;
    return this.fire("down", t);
  }

  /** The drop went through the frames between (a body moving), not in one jump (the tracking swapping to something else). */
  private smooth(top: Sample, y: number): boolean {
    const path = this.hist.filter((h) => h.t >= top.t);
    if (path.length < MIN_DROP_FRAMES) return false;
    const total = y - top.headY;
    for (let i = 1; i < path.length; i++) {
      if (path[i].headY - path[i - 1].headY > MAX_STEP * total || path[i].t - path[i - 1].t > MAX_GAP_MS) return false;
    }
    return true;
  }

  private fire(kind: FallKind, t: number): FallEvent {
    this.fired = { kind, at: t, dropAt: this.drop?.at ?? t, drop: this.drop?.amount ?? 0 };
    this.drop = null;
    return this.fired;
  }
}

/** For the log. */
export const fallLine = (e: FallEvent) =>
  `possible fall (${e.kind === "down" ? "low and still" : "dropped out of view"}): head fell ${e.drop.toFixed(1)} torso lengths`;
