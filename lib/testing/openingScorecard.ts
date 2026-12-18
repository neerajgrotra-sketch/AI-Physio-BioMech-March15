// ============================================================
// lib/testing/openingScorecard.ts
// ============================================================
// v0.98.0 (docs/LEENA.md Part 7, "intelligence advises, never blocks"): the opening scored on a real recording.
// For each one: when the camera could first measure the exercise (measurable.ts, steady for `STEADY_MS`), when the
// opening placed the patient (openingReplay), when the live session did, and how many lines Leena said before it.
// openingScorecard.test.ts holds every saved recording to it.
// ============================================================

import { decodeFrames, type Recording } from "./recording";
import { replayOpening } from "./openingReplay";
import { measurable, judges } from "@/lib/positioning/measurable";
import { positionSetupFor } from "@/lib/positioning/positionCoach";
import type { PositioningSpec } from "@/lib/positioning/positioningSpec";

/** The camera must be able to measure this long in a row to count as "measurable from". */
export const STEADY_MS = 1500;

export type OpeningScore = {
  /** When the exercise could first be measured, steadily (ms from the recording's start); null: never, or not judged. */
  measurableAt: number | null;
  /** When the opening placed the patient; null: never. */
  placedAt: number | null;
  /** When the live session first had them placed; null: never. */
  liveAt: number | null;
  /** Lines said before placement. */
  linesBefore: number;
  /** Placement after the camera could measure (ms); null when either is missing. */
  lagMs: number | null;
};

export function scoreOpening(rec: Recording): OpeningScore {
  const frames = decodeFrames(rec);
  const setup = positionSetupFor(rec.prescription);
  const t0 = frames[0]?.frame.timestamp ?? 0;
  let measurableAt: number | null = null;
  if (judges(setup)) {
    let since: number | null = null;
    for (const d of frames) {
      const t = d.frame.timestamp - t0;
      // v0.118.0: the placing rule, room where the hand rests included.
      if (measurable(d.frame.personDetected ? d.frame : null, setup, undefined, { rest: true })?.ok) since ??= t; else since = null;
      if (since !== null && t - since >= STEADY_MS) { measurableAt = since; break; }
    }
  }
  const live = frames.find((d) => d.positioned);
  const r = replayOpening(rec, { invite: null });
  const placed = r.logs.find((l) => l.text.startsWith("placed:"));
  const placedAt = placed ? placed.t : null;
  return {
    measurableAt, placedAt, liveAt: live ? live.frame.timestamp - t0 : null,
    linesBefore: r.lines.filter((l) => placedAt === null || l.t < placedAt).length,
    lagMs: measurableAt !== null && placedAt !== null ? placedAt - measurableAt : null,
  };
}

/** v0.100.0: the same recording replayed under a different positioning spec (tuning one before saving it). */
export function withPositioning(rec: Recording, spec: PositioningSpec | null): Recording {
  return { ...rec, prescription: { ...rec.prescription, positioning: spec } };
}
