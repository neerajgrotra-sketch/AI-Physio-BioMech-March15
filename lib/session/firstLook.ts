// ============================================================
// lib/session/firstLook.ts
// ============================================================
// Leena looks first (v0.32.0, the owner's run A-5EB18B58: she told the patient to fit their upper body in the outline
// before the camera was even on, a standing outline appeared while she said "one moment", and the stand question
// came out of nowhere). Once the camera starts, nothing is asked and no outline is shown until she has SEEN the
// patient and knows whether they are seated or standing:
//   looking  -> nobody in view yet: after NOBODY_MS, "I can't see you yet…" (again every NAG_MS);
//   seeing   -> someone in view: wait LOOK_MS for the posture to settle (at most LOOK_MAX_MS with no reading);
//   done     -> `posture` is what she saw (or null). The caller then decides: ask to stand (the profile and the
//               exercises allow it), or say what she sees and guide them into the outline for THAT posture.
// Runs once per session (the first placement). Pure. Tested by firstLook.test.ts.
// ============================================================

import { PostureWatch, type Posture, type PostureFrame } from "@/lib/session/standInvite";

export const NOBODY_MS = 3000;
export const NAG_MS = 9000;
export const LOOK_MS = 1800;
export const LOOK_MAX_MS = 4500;

/** Too close (the head near the top, or very wide shoulders) this long: she asks them to move back first. */
export const CLOSE_MS = 1500;

export const LOOK_LINES = {
  close: "You're a little close to the camera. Please move back a bit, so I can see you properly.",
  closePanel: "Please move back a little, so I can see you properly.",
  nobody: "I can't see you yet. Come in front of the camera, so I can see you.",
  /** On the panel while she looks (not spoken). */
  looking: "Let me have a look at you…",
  findingYou: "Looking for you…",
};

/** What she says once she has seen the patient, when she isn't about to ask them to stand. */
/**
 * Too close to the camera to see the patient properly: the nose in the top 16% of the picture, or no room above the
 * head for a raised hand (the shoulders less than 1.3 shoulder widths below the top).
 */
export function tooCloseIn(frame: { landmarks: Record<string, { x: number; y: number; score?: number } | undefined>; sourceWidth?: number; sourceHeight?: number } | null): boolean {
  if (!frame) return false;
  const ok = (p?: { score?: number }) => !!p && (p.score ?? 1) >= 0.4;
  const n = frame.landmarks.nose, l = frame.landmarks.left_shoulder, r = frame.landmarks.right_shoulder;
  if (ok(n) && n!.y < 0.16) return true;
  // No room above the head for a raised hand: a raised arm reaches about 1.3 shoulder widths above the shoulders.
  if (ok(l) && ok(r)) {
    const aspect = (frame.sourceWidth ?? 16) / (frame.sourceHeight ?? 9);
    const swH = Math.hypot((l!.x - r!.x) * aspect, l!.y - r!.y); // shoulder width, in picture heights
    if ((l!.y + r!.y) / 2 - 1.3 * swH < 0.02) return true;
  }
  return false;
}

export function seenLine(posture: Posture | null, wantPosture: "seated" | "standing" | "either"): string {
  if (posture === "seated" && wantPosture === "standing") return "There you are. I can see you're sitting: for these, please stand up if it's safe.";
  if (posture === "standing" && wantPosture === "seated") return "There you are. For these, please sit down on a chair.";
  // v0.34.0: she sits with a seated patient (LeenaCanvas pulls up a chair).
  if (posture === "seated") return "There you are, I can see you're sitting. I'll grab a chair and sit with you. Now let's get you in the right spot.";
  if (posture === "standing") return "There you are, I can see you standing. Now let's get you in the right spot.";
  return "There you are. Now let's get you in the right spot.";
}

export type LookStep = { pending: boolean; say?: { text: string; key: string }; event?: string };

export class FirstLook {
  state: "looking" | "seeing" | "done" = "looking";
  posture: Posture | null = null;
  watch = new PostureWatch(1200);
  private startMs: number | null = null;
  private seenSince: number | null = null;
  private lastNag = -Infinity;

  /** Seen but too close to the camera right now (the panel shows the "move back" words). */
  close = false;
  private closeSince: number | null = null;
  private lastClose = -Infinity;

  /**
   * Every frame from the camera's start. `seen`: someone is clearly in view. `tooClose` (v0.36.0, the owner's run
   * A-039231F2: only the head and shoulders were in the picture, so she could neither tell sitting from standing nor see a
   * raised hand): nothing is asked until they have moved back.
   */
  update(nowMs: number, f: PostureFrame, seen: boolean, tooClose = false): LookStep {
    if (this.state === "done") return { pending: false };
    this.startMs ??= nowMs;
    this.watch.update(nowMs, seen ? f : { legs: "unknown", hipY: null, torso: null });
    if (!seen) {
      this.seenSince = null;
      this.state = "looking";
      if (nowMs - this.startMs >= NOBODY_MS && nowMs - this.lastNag >= NAG_MS) {
        this.lastNag = nowMs;
        return { pending: true, say: { text: LOOK_LINES.nobody, key: "look_nobody" }, event: "nobody in view" };
      }
      return { pending: true };
    }
    if (this.state === "looking") { this.state = "seeing"; this.seenSince = nowMs; return { pending: true, event: "seen" }; }
    if (tooClose) {
      this.closeSince ??= nowMs;
      this.seenSince = nowMs; // the posture wait starts once they're back
      this.close = nowMs - this.closeSince >= CLOSE_MS;
      if (this.close && nowMs - this.lastClose >= NAG_MS) {
        this.lastClose = nowMs;
        return { pending: true, say: { text: LOOK_LINES.close, key: "look_close" }, event: "too close" };
      }
      return { pending: true };
    }
    this.closeSince = null;
    this.close = false;
    const t = nowMs - (this.seenSince ?? nowMs);
    const p = this.watch.get();
    if (t < LOOK_MS || (p === null && t < LOOK_MAX_MS)) return { pending: true };
    this.state = "done";
    this.posture = p;
    return { pending: false, event: `saw the patient ${p ?? "(posture unknown)"}` };
  }

  /** Start again (a fresh session). */
  reset() {
    this.state = "looking"; this.posture = null; this.startMs = null; this.seenSince = null; this.lastNag = -Infinity;
    this.close = false; this.closeSince = null; this.lastClose = -Infinity;
    this.watch = new PostureWatch(1200);
  }
}
