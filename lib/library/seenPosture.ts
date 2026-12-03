// ============================================================
// lib/library/seenPosture.ts
// ============================================================
// The posture the camera actually SAW in a recording (v0.41.0, the owner: a recording asked for "either" in which the
// person was clearly seated was labelled "either"). The recording's own body points are run through the same posture
// reading the session uses (extractMovementFeatures -> inferPosture), and the Library labels the recording with what
// was seen: seated, standing, or mixed when the person changed posture part way.
// Pure. Tested by seenPosture.test.ts.
// ============================================================

import { decodeFrames, type Recording } from "@/lib/testing/recording";
import { extractMovementFeatures } from "@/lib/biomechanics/extractMovementFeatures";

export type SeenPosture = "seated" | "standing" | "mixed";

export type PostureSeen = {
  /** What was seen, or null when the legs were too rarely readable to tell. */
  posture: SeenPosture | null;
  /** Share of the frames read (every `STEP`th, while placed if ever placed) seen seated, standing, or not readable. */
  seated: number;
  standing: number;
  unknown: number;
  /** Frames read. */
  read: number;
};

/** Read every few frames: posture changes over seconds, and a recording can hold 40,000 frames. */
export const STEP = 3;
/** One posture on at least this share of the readable frames is that posture; below it, mixed. */
export const ONE_POSTURE = 0.8;
/** At least this many readable frames (about 2 s at 30 fps, read every third) are needed to say anything. */
export const MIN_KNOWN = 20;
/** And the legs readable in at least this share of the frames read: framed to the hips, a posture read off the odd frame
 *  where a knee showed is a guess (the owner's older recordings: 3-8% readable). */
export const MIN_KNOWN_SHARE = 0.25;

export function postureSeen(rec: Pick<Recording, "frames">): PostureSeen {
  const frames = Array.isArray(rec.frames) ? rec.frames : [];
  if (!frames.length) return { posture: null, seated: 0, standing: 0, unknown: 0, read: 0 };
  const decoded = decodeFrames(rec as Recording);
  // While the person was placed, if they ever were (walking in and sitting down isn't the exercise); else every frame
  // with a person.
  const placed = decoded.some((d) => d.positioned && d.frame.personDetected);
  let seated = 0, standing = 0, unknown = 0;
  for (let i = 0; i < decoded.length; i += STEP) {
    const d = decoded[i];
    if (!d.frame.personDetected || (placed && !d.positioned)) continue;
    const p = extractMovementFeatures(d.frame).posture;
    if (p === "seated") seated++;
    else if (p === "standing") standing++;
    else unknown++;
  }
  const read = seated + standing + unknown;
  const known = seated + standing;
  const share = (n: number) => (read ? Math.round((n / read) * 100) / 100 : 0);
  let posture: SeenPosture | null = null;
  if (known >= MIN_KNOWN && known / read >= MIN_KNOWN_SHARE) posture = seated / known >= ONE_POSTURE ? "seated" : standing / known >= ONE_POSTURE ? "standing" : "mixed";
  return { posture, seated: share(seated), standing: share(standing), unknown: share(unknown), read };
}

type Ctx = { posture?: string; seenPosture?: string | null } | null | undefined;

/**
 * The posture the Library files a recording under: what the camera saw when it could tell, else what was asked for
 * (when that was seated or standing). "either", or nothing readable and nothing asked, is unknown.
 */
export function postureOf(ctx: Ctx): "seated" | "standing" | "mixed" | "unknown" {
  const seen = ctx?.seenPosture;
  if (seen === "seated" || seen === "standing" || seen === "mixed") return seen;
  const asked = ctx?.posture;
  return asked === "seated" || asked === "standing" ? asked : "unknown";
}

/** Asked for one posture and seen in the other (or changing): such a recording needs a look before it is trusted. */
export function postureConflict(ctx: Ctx): boolean {
  const asked = ctx?.posture, seen = ctx?.seenPosture;
  return (asked === "seated" || asked === "standing") && !!seen && seen !== asked;
}
