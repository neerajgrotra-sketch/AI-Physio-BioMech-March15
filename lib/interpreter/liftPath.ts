// ============================================================
// lib/interpreter/liftPath.ts
// ============================================================
// Forward raise or side raise? Judged on the way UP, not at the top.
//
// The owner (v0.10.0): "there is no reliable way for the system to be sure
// the user is doing flexion or abduction; the user can achieve the same with
// abduction". At the top both movements end near overhead, and there the
// plane reading (0 in front, 90 out to the side) is weak: genuine forward
// holds read 50-70° in the owner's runs, so the top limit had to go to 75°
// (85° Gentle), which a side raise near overhead also gets under. Through
// mid-range the two are far apart: forward lifts read 25-45° (the owner's
// v0.10.0 run, both arms), a side raise 80-90°. So the plane is sampled
// while the arm climbs through MID_LO..MID_HI (the measured angle), and if
// its middle value is beyond the path limit the rep went out to the side:
// it can't be held and fails as failed_form, whatever the arm does at the
// top. (This replaces the earlier allowance, from the owner's first runs, for
// lifting sideways and swinging the arm in front at the top: that is a side
// raise finished forward, not a forward raise.)
//
// The path limit follows the patient's sideways allowance (the top limit),
// PATH_MARGIN tighter: Standard 75 -> 60, Gentle 85 -> 70, Strict 60 -> 45.
// Pure. Tested by liftPath.test.ts.
// ============================================================

export const MID_LO = 45;
export const MID_HI = 100;
export const PATH_MARGIN = 15;
export const PATH_MIN_SAMPLES = 4;
const MAX_SAMPLES = 90;

/** The plane readings of this lift through mid-range (a new list; empty again at rest). */
export function nextPath(samples: number[], phase: string, metric: number | null, plane: number | null | undefined): number[] {
  if (metric === null) return samples;
  if (phase === "ready" && metric < MID_LO) return samples.length ? [] : samples;
  // v0.121.0: lowering straight into the next lift starts a new path (as for abduction, below).
  if (phase === "lowering") return samples.length ? [] : samples;
  // Only once the lift has started (an arm resting on a desk at 45-55° must
  // not count).
  if (phase === "lifting" && metric >= MID_LO && metric <= MID_HI && plane !== null && plane !== undefined) {
    return samples.length >= MAX_SAMPLES ? samples : [...samples, plane];
  }
  return samples;
}

export const pathLimit = (maxPlaneDeg: number) => maxPlaneDeg - PATH_MARGIN;

/** "sideways" once enough of the climb was out to the side, "forward" once enough was in front, else null (not judged yet). */
export function pathVerdict(samples: number[], maxPlaneDeg: number): "forward" | "sideways" | null {
  if (samples.length < PATH_MIN_SAMPLES) return null;
  const s = [...samples].sort((a, b) => a - b);
  const median = s[Math.floor(s.length / 2)];
  return median > pathLimit(maxPlaneDeg) ? "sideways" : "forward";
}

// ------------------------------------------------------------
// Abduction: out to the side, or a forward raise? (v0.18.0)
// ------------------------------------------------------------
// The owner's run A-556BBB87: a forward raise done in an "arm out" exercise
// counted, because abduction only checked height (a forward raise facing the
// camera also reads high there). The two differ clearly where the elbow passes
// shoulder height on the way up: out to the side, the elbow is about a whole
// upper arm out from the shoulder (0.77-0.97 in that run) and the 3D plane
// reads 67-87°; a forward raise has it 0.3-0.6 out (plane 14-53°). So while the
// arm climbs through ABD_MID_LO..ABD_MID_HI (its elevation, whatever the
// direction), each arm's sideways share and plane are sampled; the lift went up
// in front if BOTH medians stay under OUT_SIDE and PLANE_SIDE (either one
// saying "side" is enough: a diagonal lift is still accepted, a clear forward
// raise is not). Pure, tested by liftPath.test.ts.
export const ABD_MID_LO = 60;
export const ABD_MID_HI = 110;
export const OUT_SIDE = 0.62;
export const PLANE_SIDE = 45;
export type AbdSample = { out: number | null; plane: number | null };
// v0.121.0 (run A-22AEC991, the fifth: forward raises in Right Arm Out counted): a quick lift crosses the mid-range in
// 0.3 s, three frames, one short of PATH_MIN_SAMPLES, and was never judged. `past`: the arm has climbed beyond the
// mid-range, so its samples are all there will be; from then ABD_PAST_MIN of them decide.
export const ABD_PAST_MIN = 2;
export type AbdPath = { right: AbdSample[]; left: AbdSample[]; past?: { right: boolean; left: boolean } };
export const emptyAbdPath = (): AbdPath => ({ right: [], left: [] });

/** One arm's samples through mid-range on the way up; empty again at rest. */
export function nextAbdPath(
  path: AbdPath, phase: string, metric: number | null,
  arms: { right: { elev: number | null; out: number | null; plane: number | null }; left: { elev: number | null; out: number | null; plane: number | null } },
): AbdPath {
  if (metric === null) return path;
  if (phase === "ready" && metric < MID_LO) return path.right.length || path.left.length ? emptyAbdPath() : path;
  // v0.121.0 (run A-22AEC991, the fifth): a lift that starts again on the way down (lowering straight into lifting,
  // never back at rest) is a new lift: the last one's side readings outvoted a forward raise, which then counted.
  if (phase === "lowering") return path.right.length || path.left.length || path.past ? emptyAbdPath() : path;
  // Also at the top: facing the camera a forward raise reads high on the abduction angle at once
  // (64 -> 128° within a few frames in run A-556BBB87), before it has been sampled on the way up.
  // v0.121.0 (run A-22AEC991, the fifth): and while still "ready", above the start: a lift made while the reps were
  // held (the opening's words) climbed with nothing sampled, and the forward raise counted once they opened at the top.
  if (phase !== "lifting" && phase !== "top" && phase !== "holding" && !(phase === "ready" && metric >= MID_LO)) return path;
  const add = (s: AbdSample[], a: { elev: number | null; out: number | null; plane: number | null }) =>
    a.elev !== null && a.elev >= ABD_MID_LO && a.elev <= ABD_MID_HI && (a.out !== null || a.plane !== null) && s.length < MAX_SAMPLES
      ? [...s, { out: a.out, plane: a.plane }] : s;
  const beyond = (a: { elev: number | null }, was: boolean | undefined) => !!was || (a.elev !== null && a.elev > ABD_MID_HI);
  return { right: add(path.right, arms.right), left: add(path.left, arms.left),
    past: { right: beyond(arms.right, path.past?.right), left: beyond(arms.left, path.past?.left) } };
}

const median = (v: number[]) => { const s = [...v].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };

/** "front" when this arm's lift went up in front, "side" when out to the side, null not judged yet. */
export function abdArmVerdict(samples: AbdSample[], past = false): "side" | "front" | null {
  const min = past ? ABD_PAST_MIN : PATH_MIN_SAMPLES;
  if (samples.length < min) return null;
  const outs = samples.map((s) => s.out).filter((x): x is number => x !== null);
  const planes = samples.map((s) => s.plane).filter((x): x is number => x !== null);
  // The 2D share decides when there is one: the 3D plane swings with how the
  // patient sits (CLAUDE.md, "form references") and let two clear forward raises
  // through in run A-556BBB87. The plane is the fallback.
  if (outs.length >= min) return median(outs) >= OUT_SIDE ? "side" : "front";
  if (planes.length >= min) return median(planes) >= PLANE_SIDE ? "side" : "front";
  return null;
}

/** The exercise's arms: in front if any of them went up in front. */
export function abdVerdict(path: AbdPath, side: "right" | "left" | "both"): "side" | "front" | null {
  const arms: Array<"right" | "left"> = side === "both" ? ["right", "left"] : [side];
  const v = arms.map((a) => abdArmVerdict(path[a], path.past?.[a]));
  if (v.includes("front")) return "front";
  return v.every((x) => x === "side") ? "side" : null;
}
