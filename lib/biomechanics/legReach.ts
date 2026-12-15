// ============================================================
// lib/biomechanics/legReach.ts
// ============================================================
// v0.55.1 (run A-80B599BE, the owner: "knee raises was accepting the wrong knee"). In Both Legs Straight, the far leg
// was down under the chair while the near leg was straight, and BlazePose put its knee almost on the line from the
// hip to the ankle: hip, knee and ankle lined up, pointing down, and the interior angle read 140-165° ("straight").
// Two reps counted with one leg (and a third with that leg dropped half way through the hold).
// A leg straightened from a chair points forward: from the hip to the ankle it slopes 0-40° below the horizontal in
// every knee recording; the false "straight" far leg sloped 60-80°, and a leg hanging down (standing) 80-90°.
// `legDropDeg` is that slope (true proportions). A knee reading of `CHECK_ABOVE_DEG` or more with a slope of
// `STEEP_DEG` or more is not believed: the leg is read as down, `DOWN_DEG` (resting, seated). (A real 130° knee
// slopes that steeply only with the thigh itself 35° or more downhill, which a seated patient doesn't do.)
// Not null: a null reading leaves the rep where it is and the hold's clock runs on, so the false leg still finished
// the hold; read as down, a hold with one leg dropped ends, and fails.
// Both-legs extensions only, and only while the other leg points forward (clearly seated): with both legs pointing
// down the patient is standing, which the seated guard (seatedGuard.ts) handles; tried on one-leg extensions too, it
// turned standing frames into false "too low" attempts. Pure. Tested by legReach.test.ts.
// ============================================================

export const CHECK_ABOVE_DEG = 130;
export const STEEP_DEG = 60;
export const DOWN_DEG = 90;

type P = { x: number; y: number };

/** How steeply the leg slopes from the hip to the ankle, degrees below the horizontal (true proportions), or null. */
export function legDropDeg(hip: P | null, ankle: P | null): number | null {
  if (!hip || !ankle) return null;
  const dx = Math.abs(ankle.x - hip.x), dy = ankle.y - hip.y;
  if (dx < 1e-4 && Math.abs(dy) < 1e-4) return null;
  return Math.round((Math.atan2(dy, dx) * 180) / Math.PI * 10) / 10;
}

/** A seated knee's extension: the interior angle, unless it reads straight with the leg pointing down while the
 *  other leg points forward (then down). */
export function seatedKneeDeg(angle: number | null, drop: number | null, otherDrop: number | null): number | null {
  if (angle === null) return null;
  if (angle >= CHECK_ABOVE_DEG && drop !== null && drop >= STEEP_DEG && otherDrop !== null && otherDrop < STEEP_DEG) return DOWN_DEG;
  return angle;
}
/** How clearly a leg is seen: the lower of its knee's and ankle's scores (null when either is missing). */
export function legSeen(knee?: { score?: number } | null, ankle?: { score?: number } | null): number | null {
  if (!knee || !ankle) return null;
  return Math.round(Math.min(knee.score ?? 1, ankle.score ?? 1) * 1000) / 1000;
}

/** v0.112.0 (run A-AF4BADA2, the owner: both-legs extensions "very hard for Leena to detect and count"). Side on, the
 *  far leg is behind the near one: the model guessed its knee and ankle (scores 0.3-0.6) and read it bent, 50-110°,
 *  while the near leg (0.9+) was straight, so the lower of the two failed rep after rep ("only one side"), or read
 *  nothing and stopped the hold. A leg seen under `SEEN_CLEAR` while the other is seen at least that clearly is the
 *  hidden leg: it is left out (null here), and the reps are counted from the leg the camera can see. A far leg seen
 *  clearly still counts, so one clearly left down still fails the rep. */
export const SEEN_CLEAR = 0.65;
export function hiddenLeg(f: { legSeenLeft?: number | null; legSeenRight?: number | null }): "left" | "right" | null {
  const l = f.legSeenLeft ?? null, r = f.legSeenRight ?? null;
  if (l === null && r === null) return null; // older features: no scores, both legs as before
  const clear = (v: number | null) => v !== null && v >= SEEN_CLEAR;
  if (clear(l) && !clear(r)) return "right";
  if (clear(r) && !clear(l)) return "left";
  return null;
}

type KneeFeatures = { kneeAngleLeft: number | null; kneeAngleRight: number | null; legDropLeft?: number | null; legDropRight?: number | null;
  legSeenLeft?: number | null; legSeenRight?: number | null };

/** Both knees for a both-legs extension, each checked against the other; the hidden leg (`hiddenLeg`) is null. */
export function bothKnees(f: KneeFeatures): { left: number | null; right: number | null; hidden: "left" | "right" | null } {
  const dl = f.legDropLeft ?? null, dr = f.legDropRight ?? null;
  const hidden = hiddenLeg(f);
  return {
    left: hidden === "left" ? null : seatedKneeDeg(f.kneeAngleLeft, dl, dr),
    right: hidden === "right" ? null : seatedKneeDeg(f.kneeAngleRight, dr, dl),
    hidden,
  };
}

/** The both-legs reading: the lower knee, or the seen knee alone while the other is hidden. */
export function bilateralKneeDeg(f: KneeFeatures): number | null {
  const { left, right, hidden } = bothKnees(f);
  if (hidden === "left") return right;
  if (hidden === "right") return left;
  if (left === null || right === null) return null;
  return Math.min(left, right);
}
