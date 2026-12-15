// ============================================================
// lib/setup/fitCoach.ts — getting the patient into the outline, by voice (v0.96.0)
// ============================================================
// Run A-F7435B4F (the owner: "camera opened, user was close, user got up and moved slowly back…"): Leena said "too
// close" five times and "I can't see you" twice while the patient was doing exactly what she asked, slowly. A person
// who is moving the right way needs to hear that it's working, not the opening line again; a person who drops out of
// the picture because they're too close is still too close, not gone.
//
// FitCoach turns the positioning tracker's steady instruction (positionCoach.ts) into what she says, frame by frame:
//   - a new instruction: said once, in full;
//   - the same instruction while they move the right way (the body getting smaller for "back", bigger for "closer",
//     nearer the middle for a step to the side): "That's it, keep going." at most every KEEP_GOING_MS, KEEP_GOING_MAX times;
//   - the same instruction and no progress for RETRY_MS: its short repeat;
//   - holding still: "That's it. Hold still." once;
//   - nobody in view: "I can't see you yet…" only after NOBODY_MS, and never within LOST_CLOSE_MS of being too close
//     (then "Keep stepping back…": they are still too close, their head just left the picture).
// The voice decides when a line can start; FitCoach only says when one is due. Pure. Tested by fitCoach.test.ts.
// ============================================================

import type { PositionIssue, PositionState } from "@/lib/positioning/positionCoach";

export const NOBODY_MS = 2500;
export const NOBODY_AGAIN_MS = 9000;
export const LOST_CLOSE_MS = 6000;
export const KEEP_GOING_MS = 3500;
export const KEEP_GOING_MAX = 3;
export const RETRY_MS = 8000;
export const HOLD_AGAIN_MS = 20000;
/** The body must change this much (share of its size, or of the picture's width to the side) to count as progress. */
export const SIZE_STEP = 0.06;
export const SIDE_STEP = 0.03;
/** v0.115.0 (run A-880C2AA6): the body's size and place are the median of this long (a single frame's wobble isn't a step). */
export const GAUGE_MS = 1000;
/** v0.115.0: after this many repeats of "further back" with no progress, the camera can move instead (once). */
export const STUCK_RETRIES = 2;

export const FIT_LINES = {
  nobody: "I can't see you yet. Come in front of the camera, so I can see you.",
  lostClose: "Keep stepping back slowly, until I can see you from your head to your hips.",
  keepGoing: "That's it, keep going.",
  keepGoingBack: "That's it, keep going back.",
  hold: "That's it. Hold still for a moment.",
  backStuck: "If you can't move back any further, move the camera further away from you instead, or tilt it down a little.",
};

/** Instructions that mean "further from the camera" (the body should get smaller). */
const BACK = new Set(["too_close", "too_close_wide", "tilt_up", "tilt_down", "look_close", "setup_close"]);
const CLOSER = new Set(["too_far"]);
const SIDEWAYS = /^(move|shift)_/;

/** How big and where the body is in this frame: shoulder width in picture heights, the shoulders' middle (0..1). */
export type BodyGauge = { size: number; cx: number } | null;

type Lm = { x: number; y: number; score?: number } | undefined;
export function gaugeOf(frame: { landmarks: Record<string, Lm>; sourceWidth?: number; sourceHeight?: number } | null): BodyGauge {
  if (!frame) return null;
  const l = frame.landmarks.left_shoulder, r = frame.landmarks.right_shoulder;
  if (!l || !r || (l.score ?? 1) < 0.4 || (r.score ?? 1) < 0.4) return null;
  const aspect = (frame.sourceWidth ?? 16) / (frame.sourceHeight ?? 9);
  return { size: Math.hypot((l.x - r.x) * aspect, l.y - r.y), cx: (l.x + r.x) / 2 };
}

export type FitLine = { text: string; key: string; kind: "issue" | "retry" | "keep_going" | "hold" | "nobody" | "lost_close" };

export class FitCoach {
  private issueId: string | null = null;
  private saidAt = -Infinity;
  private ref: BodyGauge = null;       // the body when the current instruction was last said
  private keepN = 0;
  private holdAt = -Infinity;
  private unseenSince: number | null = null;
  private nobodyAt = -Infinity;
  private closeAt = -Infinity;          // the last moment a "further back" instruction was in force
  private gauges: Array<{ t: number; g: NonNullable<BodyGauge> }> = [];
  private stuckN = 0;                   // repeats of the instruction with no progress (v0.115.0)
  private stuckSaid = false;

  /** Start over (a new placement). */
  reset() {
    this.issueId = null; this.saidAt = -Infinity; this.ref = null; this.keepN = 0; this.holdAt = -Infinity;
    this.unseenSince = null; this.nobodyAt = -Infinity;
    this.gauges = []; this.stuckN = 0; this.stuckSaid = false;
  }

  /**
   * One frame. `issue`: the instruction in force (the tracker's, or the set-up's own "too close"); `state`: the
   * tracker's; `seen`: someone in view; `quiet`: the voice can take a line now. Returns a line to say, or null.
   */
  update(t: number, issue: PositionIssue | null, state: PositionState, seen: boolean, raw: BodyGauge, quiet: boolean): FitLine | null {
    // v0.115.0 (run A-880C2AA6): the gauge is the median of the last GAUGE_MS. Sitting still too close, the shoulders'
    // width wobbled 6% now and then, and each wobble was "That's it, keep going back" (five times in 50 s, no step taken).
    if (raw) this.gauges = [...this.gauges, { t, g: raw }].filter((x) => t - x.t <= GAUGE_MS); else this.gauges = [];
    const gauge = this.smooth();
    if (!seen || issue?.id === "no_person") {
      this.unseenSince ??= t;
      if (!quiet || t - this.unseenSince < NOBODY_MS) return null;
      if (t - this.closeAt < LOST_CLOSE_MS) {
        // Too close a moment ago: their head (or shoulders) left the picture. Still "back", never "I can't see you".
        if (t - this.nobodyAt < RETRY_MS) return null;
        this.nobodyAt = t;
        return { text: FIT_LINES.lostClose, key: "setup_close", kind: "lost_close" };
      }
      if (t - this.nobodyAt < NOBODY_AGAIN_MS) return null;
      this.nobodyAt = t;
      this.issueId = null;
      return { text: FIT_LINES.nobody, key: "setup_nobody", kind: "nobody" };
    }
    this.unseenSince = null;
    if (issue && BACK.has(issue.id)) this.closeAt = t;

    if (state === "hold_still" || state === "locked") {
      this.issueId = null; this.keepN = 0;
      // v0.97.0: "hold still" at most every HOLD_AGAIN_MS (run A-635414C9 heard it 9 times as the lock flickered).
      if (state === "hold_still" && quiet && t - this.holdAt >= HOLD_AGAIN_MS) { this.holdAt = t; return { text: FIT_LINES.hold, key: "hold_still", kind: "hold" }; }
      return null;
    }
    if (!issue) return null;

    if (issue.id !== this.issueId) {
      // A new instruction: said in full once the voice is free (the tracker has already steadied it).
      if (!quiet) return null;
      this.issueId = issue.id; this.saidAt = t; this.ref = gauge; this.keepN = 0; this.stuckN = 0; this.stuckSaid = false;
      return { text: issue.say, key: issue.id, kind: "issue" };
    }
    if (!quiet) return null;
    const better = this.progress(issue.id, gauge);
    if (better && this.keepN < KEEP_GOING_MAX && t - this.saidAt >= KEEP_GOING_MS) {
      this.keepN += 1; this.saidAt = t; this.ref = gauge; this.stuckN = 0;
      return { text: BACK.has(issue.id) ? FIT_LINES.keepGoingBack : FIT_LINES.keepGoing, key: `${issue.id}_progress`, kind: "keep_going" };
    }
    if (!better && t - this.saidAt >= RETRY_MS) {
      this.saidAt = t; this.ref = gauge; this.stuckN += 1;
      // v0.115.0 (run A-880C2AA6): "a little further back" five times while the patient couldn't (a desk, a wall); the
      // camera moved, and they were placed at once. Once stuck, the camera is offered.
      if (BACK.has(issue.id) && !this.stuckSaid && this.stuckN >= STUCK_RETRIES) {
        this.stuckSaid = true;
        return { text: FIT_LINES.backStuck, key: "setup_back_stuck", kind: "retry" };
      }
      return { text: issue.retry || issue.say, key: issue.id, kind: "retry" };
    }
    return null;
  }

  private smooth(): BodyGauge {
    if (!this.gauges.length) return null;
    const med = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
    return { size: med(this.gauges.map((x) => x.g.size)), cx: med(this.gauges.map((x) => x.g.cx)) };
  }

  /** Moving the right way since the instruction was last said. */
  private progress(id: string, g: BodyGauge): boolean {
    const r = this.ref;
    if (!r || !g) return false;
    if (BACK.has(id)) return g.size <= r.size * (1 - SIZE_STEP);
    if (CLOSER.has(id)) return g.size >= r.size * (1 + SIZE_STEP);
    if (SIDEWAYS.test(id)) return Math.abs(g.cx - 0.5) <= Math.abs(r.cx - 0.5) - SIDE_STEP;
    return false;
  }
}
