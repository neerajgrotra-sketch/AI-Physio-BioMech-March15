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
// A hand counts as up in either of two ways. It must stay up RAISE_MS (a ring fills meanwhile; a tracking blip under
// GAP_MS doesn't restart it). Pure. Tested by handRaise.test.ts.
//   - High: the wrist clearly above the nose (or, with no nose seen, a shoulder width above the shoulders) AND the
//     elbow above the shoulder.
//   - Natural (v0.44.5, the owner: patients raise a hand in front of the chest or a little higher, like answering in
//     class, and nothing happened): the wrist at upper-chest height or above (`CHEST_DROP`), the forearm pointing up
//     (`FOREARM_UP`), and the hand on its own side of the body. It doesn't count when the hand is at the face
//     (`FACE_NEAR`), the hands are clasped together in front of the chest (`CLASP_NEAR`), or the hand is across the
//     chest (a hand on the heart).
// ============================================================

import type { PoseFrame, PoseLandmark } from "@/lib/types/pose";

export const RAISE_MS = 1500;
export const GAP_MS = 300;
export const MIN_SCORE = 0.4;
/** Hands down this long (the patient in view) answers "hard" to the end-of-session question. */
export const DOWN_MS = 10000;
/** Natural raise: the wrist no lower than this many shoulder widths below the shoulder line (upper chest). */
export const CHEST_DROP = 0.35;
/** Natural raise: the wrist at least this many shoulder widths above its elbow (the forearm pointing up). */
export const FOREARM_UP = 0.3;
/** A wrist this close to the nose (shoulder widths) is a hand at the face, not a raise. v0.45.1 (run A-F5D18BAB: a chin
 *  resting on a hand answered the stand question): was 0.35; a hand under the chin sits about 0.4 from the nose. */
export const FACE_NEAR = 0.5;
/** Natural raise: the wrist at least this far out on its own side of the body's middle (shoulder widths); a hand in
 *  the middle, under the chin or at the throat, isn't a raise. */
export const OWN_SIDE = 0.2;
/** A hand that was already up must be seen down this long before a raise can count (a hand resting at the face from
 *  before the question was asked never answers it). */
export const DOWN_ARM_MS = 300;
/** Both wrists this close together, below the shoulders, are hands clasped in front of the chest. */
export const CLASP_NEAR = 0.45;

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
  const midX = (ls.x + rs.x) / 2;
  const dist = (a: PoseLandmark, b: PoseLandmark) => Math.hypot((a.x - b.x) * aspect, a.y - b.y);
  const lw = seen(L.left_wrist), rw = seen(L.right_wrist);
  const clasped = !!lw && !!rw && dist(lw, rw) < CLASP_NEAR * sw && lw.y > shoulderY && rw.y > shoulderY;
  let n = 0;
  for (const s of ["left", "right"] as const) {
    const w = s === "left" ? lw : rw, e = seen(L[`${s}_elbow`]), sh = s === "left" ? ls : rs;
    if (w && e && w.y < top && e.y < sh.y) { n++; continue; }
    // v0.35.1 (run A-039231F2: sitting close to the camera, a raised hand goes off the top of the picture): the elbow
    // well above the shoulder counts too when the wrist isn't seen or is above the elbow.
    if (e && e.y < sh.y - 0.45 * sw && (!w || w.y < e.y)) { n++; continue; }
    if (!w || !e || clasped) continue;
    const ownSide = (sh.x < midX ? midX - w.x : w.x - midX) * aspect;  // > 0 on the hand's own side of the body
    const atFace = !!nose && dist(w, nose) < FACE_NEAR * sw;
    if (w.y < shoulderY + CHEST_DROP * sw && w.y < e.y - FOREARM_UP * sw && ownSide >= OWN_SIDE * sw && !atFace) n++;
  }
  return n;
}

/** Whether someone is clearly in view (both shoulders). */
export function inView(frame: PoseFrame | null): boolean {
  if (!frame?.personDetected) return false;
  return !!seen(frame.landmarks.left_shoulder) && !!seen(frame.landmarks.right_shoulder);
}

export type RaiseStep = { up: number; progress: number; raised: boolean };

/**
 * A hand held up for RAISE_MS. `raised` is true once, on the frame it completes.
 * v0.45.1 (run A-F5D18BAB: a hand resting under the chin answered the stand question 1.5 s after it began):
 * - `listen` false (the question hasn't been heard yet) fills nothing;
 * - with `needDown`, a hand counts only after the hands were seen down DOWN_ARM_MS since the last reset, so a hand
 *   already up (resting at the face) when the question starts must go down and up again.
 */
export class HandRaise {
  private since: number | null = null;
  private lastUp = -Infinity;
  private fired = false;
  private downSince: number | null = null;
  private armed: boolean;

  constructor(private readonly needDown = false) { this.armed = !needDown; }

  update(nowMs: number, frame: PoseFrame | null, listen = true): RaiseStep {
    const up = handsUp(frame);
    if (up === 0 && inView(frame)) {
      this.downSince ??= nowMs;
      if (nowMs - this.downSince >= DOWN_ARM_MS) this.armed = true;
    } else this.downSince = null;
    if (up > 0 && listen && this.armed) { this.since ??= nowMs; this.lastUp = nowMs; }
    else if (this.since !== null && (!listen || !this.armed || nowMs - this.lastUp > GAP_MS)) this.since = null;
    const progress = this.since === null ? 0 : Math.min(1, (nowMs - this.since) / RAISE_MS);
    const raised = !this.fired && progress >= 1;
    if (raised) this.fired = true;
    return { up, progress, raised };
  }

  reset() { this.since = null; this.lastUp = -Infinity; this.fired = false; this.downSince = null; this.armed = !this.needDown; }
}

export type TwoChoice = "good" | "hard";
export type ChoiceStep = { good: number; hard: number; picked: TwoChoice | null };

/**
 * The end-of-session question with two answers: a hand raised (RAISE_MS) = good; both hands kept down while in view
 * for DOWN_MS = hard. Nothing counts until `listen` is on (the question has been asked), and a hand going up starts the
 * "hard" wait again. Leaving the view pauses it.
 */
export class TwoChoiceRaise {
  private raise = new HandRaise(true);
  private downMs = 0;
  private last: number | null = null;
  private picked: TwoChoice | null = null;

  update(nowMs: number, frame: PoseFrame | null, listen: boolean): ChoiceStep {
    const dt = this.last === null ? 0 : Math.min(200, nowMs - this.last);
    this.last = nowMs;
    // The raise watches from before the question (so a hand already resting at the face must come down first).
    const r = this.raise.update(nowMs, frame, listen && !this.picked);
    if (this.picked || !listen) return { good: this.picked === "good" ? 1 : 0, hard: this.picked === "hard" ? 1 : 0, picked: null };
    if (r.up > 0) this.downMs = 0;
    else if (inView(frame)) this.downMs += dt;
    if (r.raised) this.picked = "good";
    else if (this.downMs >= DOWN_MS) this.picked = "hard";
    return { good: r.progress, hard: Math.min(1, this.downMs / DOWN_MS), picked: this.picked };
  }
}
