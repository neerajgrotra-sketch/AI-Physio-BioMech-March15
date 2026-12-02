// ============================================================
// lib/session/handRaise.ts
// ============================================================
// Answering with a raised hand (v0.35.0, the owner: the on-screen hand buttons tested poorly, and voice raises privacy
// and noise problems, so "restrict to hand gestures"). Only whole-arm gestures the body tracker reads reliably from a few
// metres away: a hand held up above the head. Used only at question moments, never during exercises (where lifting an
// arm is the exercise itself):
//   - the stand question: stand up, or raise a hand to stay seated;
//   - the end-of-session question: raise a hand if it felt good, keep both hands down if it felt hard (two choices,
//     the owner's decision).
// A hand counts as up when its wrist is clearly above the nose (or, with no nose seen, a shoulder width above the
// shoulders) AND its elbow is above the shoulder (a hand at the face or scratching the head doesn't count). It must stay
// up RAISE_MS (a ring fills meanwhile; a tracking blip under GAP_MS doesn't restart it). Pure. Tested by handRaise.test.ts.
// ============================================================

import type { PoseFrame, PoseLandmark } from "@/lib/types/pose";

export const RAISE_MS = 1500;
export const GAP_MS = 300;
export const MIN_SCORE = 0.4;
/** Hands down this long (the patient in view) answers "hard" to the end-of-session question. */
export const DOWN_MS = 10000;

const seen = (p: PoseLandmark | undefined) => (p && (p.score ?? 1) >= MIN_SCORE ? p : null);

/** How many hands are up in this frame (0, 1 or 2). */
export function handsUp(frame: PoseFrame | null): number {
  if (!frame?.personDetected) return 0;
  const L = frame.landmarks;
  const ls = seen(L.left_shoulder), rs = seen(L.right_shoulder);
  if (!ls || !rs) return 0;
  const aspect = (frame.sourceWidth ?? 16) / (frame.sourceHeight ?? 9);
  const sw = Math.hypot((ls.x - rs.x) * aspect, ls.y - rs.y);
  if (sw < 0.03) return 0;
  const nose = seen(L.nose);
  const shoulderY = (ls.y + rs.y) / 2;
  const top = nose ? nose.y - 0.15 * sw : shoulderY - 1.0 * sw;
  let n = 0;
  for (const s of ["left", "right"] as const) {
    const w = seen(L[`${s}_wrist`]), e = seen(L[`${s}_elbow`]), sh = s === "left" ? ls : rs;
    if (w && e && w.y < top && e.y < sh.y) n++;
    // v0.35.1 (run A-039231F2: sitting close to the camera, a raised hand goes off the top of the picture): the elbow
    // well above the shoulder counts too when the wrist isn't seen or is above the elbow.
    else if (e && e.y < sh.y - 0.45 * sw && (!w || w.y < e.y)) n++;
  }
  return n;
}

/** Whether someone is clearly in view (both shoulders). */
export function inView(frame: PoseFrame | null): boolean {
  if (!frame?.personDetected) return false;
  return !!seen(frame.landmarks.left_shoulder) && !!seen(frame.landmarks.right_shoulder);
}

export type RaiseStep = { up: number; progress: number; raised: boolean };

/** A hand held up for RAISE_MS. `raised` is true once, on the frame it completes. */
export class HandRaise {
  private since: number | null = null;
  private lastUp = -Infinity;
  private fired = false;

  update(nowMs: number, frame: PoseFrame | null): RaiseStep {
    const up = handsUp(frame);
    if (up > 0) { this.since ??= nowMs; this.lastUp = nowMs; }
    else if (this.since !== null && nowMs - this.lastUp > GAP_MS) this.since = null;
    const progress = this.since === null ? 0 : Math.min(1, (nowMs - this.since) / RAISE_MS);
    const raised = !this.fired && progress >= 1;
    if (raised) this.fired = true;
    return { up, progress, raised };
  }

  reset() { this.since = null; this.lastUp = -Infinity; this.fired = false; }
}

export type TwoChoice = "good" | "hard";
export type ChoiceStep = { good: number; hard: number; picked: TwoChoice | null };

/**
 * The end-of-session question with two answers: a hand raised (RAISE_MS) = good; both hands kept down while in view
 * for DOWN_MS = hard. Nothing counts until `listen` is on (the question has been asked), and a hand going up starts the
 * "hard" wait again. Leaving the view pauses it.
 */
export class TwoChoiceRaise {
  private raise = new HandRaise();
  private downMs = 0;
  private last: number | null = null;
  private picked: TwoChoice | null = null;

  update(nowMs: number, frame: PoseFrame | null, listen: boolean): ChoiceStep {
    const dt = this.last === null ? 0 : Math.min(200, nowMs - this.last);
    this.last = nowMs;
    if (this.picked || !listen) return { good: this.picked === "good" ? 1 : 0, hard: this.picked === "hard" ? 1 : 0, picked: null };
    const r = this.raise.update(nowMs, frame);
    if (r.up > 0) this.downMs = 0;
    else if (inView(frame)) this.downMs += dt;
    if (r.raised) this.picked = "good";
    else if (this.downMs >= DOWN_MS) this.picked = "hard";
    return { good: r.progress, hard: Math.min(1, this.downMs / DOWN_MS), picked: this.picked };
  }
}
