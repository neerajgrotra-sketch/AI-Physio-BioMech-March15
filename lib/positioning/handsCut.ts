// v0.45.1 (run A-F5D18BAB): the patient stood up mid-set, raised their arms, and their hands went out of the top of the
// picture; Leena carried on counting. Once placed, room above the head is no longer enforced for arm exercises
// (v0.36.2, positionCoach.ts softTop), so nothing noticed. This watches the exercising arm while a rep is under way:
// a raised arm whose wrist is not seen, or is at the top edge, for CUT_MS means the hands are cut off. Placement is
// then dropped and must be found again WITH room above the head (assessPosition's `handsCut`). Pure.
import type { PoseFrame } from "@/lib/types/pose";

export const CUT_MS = 500;          // cut off this long, in one rep, counts
// v0.104.2 (run A-84145236): the wrist at y 0.01 with score 1.0 was "cut" at 0.02 and the rep stopped, though the camera
// measured it fine (the counted angle reads the elbow facing the camera). Now only a wrist past the top edge.
export const TOP_EDGE = 0;          // a wrist above the top of the picture is out of it
export const MIN_SCORE = 0.35;      // MIN_LANDMARK_SCORE: below this a point is not seen
export const GAP_MS = 150;          // a blip of the wrist reappearing doesn't restart the count

type Side = "left" | "right";
type Pt = { x: number; y: number; score?: number } | undefined;
const seen = (p: Pt): p is { x: number; y: number; score?: number } =>
  !!p && typeof p.y === "number" && (p.score ?? 1) >= MIN_SCORE;

/** Is this arm raised with its hand out of (or leaving) the top of the picture? */
export function armCut(frame: PoseFrame | null, side: Side): boolean {
  const lm = frame?.landmarks as Record<string, Pt> | undefined;
  if (!frame?.personDetected || !lm) return false;
  const sh = lm[`${side}_shoulder`], el = lm[`${side}_elbow`], wr = lm[`${side}_wrist`];
  if (!seen(sh)) return false;
  // Raised: the elbow above the shoulder (seen, or where the model guesses it when it is off the picture).
  const elbowUp = !!el && typeof el.y === "number" && el.y < sh.y;
  if (!elbowUp) return false;
  return !seen(wr) || wr.y < TOP_EDGE;
}

export class HandsCutWatch {
  private since: number | null = null;
  private last = 0;
  /** Feed every frame. `active`: a rep is under way (lifting, top, holding). True once, when it trips. */
  update(nowMs: number, frame: PoseFrame | null, sides: Side[], active: boolean): boolean {
    const cut = active && sides.some((s) => armCut(frame, s));
    if (cut) {
      this.since ??= nowMs;
      this.last = nowMs;
      if (nowMs - this.since >= CUT_MS) { this.since = null; return true; }
    } else if (this.since !== null && (!active || nowMs - this.last > GAP_MS)) this.since = null;
    return false;
  }
  reset(): void { this.since = null; }
}
