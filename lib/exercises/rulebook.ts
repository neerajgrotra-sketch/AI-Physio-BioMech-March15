// ============================================================
// lib/exercises/rulebook.ts
// ============================================================
// The rulebook (v0.122.0, step R1; the owner, run A-22AEC991: "Shouldn't all the exercise checks be part of the coaching
// engine for each exercise… so that Leena always makes sure the exercise is delivered correctly?"). One entry per
// movement says how it is done and enforced: the angle measured on each side, the way the limb must go, what the
// calibration asks for, every fault (how it is detected, whether it stops the rep counting, what Leena says), and the
// words for every miss the movement can produce.
//
// Until R1 these rules lived in about 105 checks over 25 files, each working out the exercise from its name
// (`startsWith("shoulder_abduction")`), and they disagreed: the re-check took the session's first movement (forward)
// in Arm Out, and v0.121.0 fixed the counting of forward raises in Arm Out. R1 writes down today's rules exactly, as
// the code has them; nothing reads the rulebook yet. R2 moves Leena's words onto it, R3 the counting and the
// calibration, R4 SessionRunner. Each of those must replay every recording with the same reps and misses.
//
// The split (the owner, 19 Dec): what is measured and what counts is code, here. The words a physio may edit (cues,
// miss lines) stay in the coaching spec and the exercise's coaching strings; `words` says where each comes from.
// Pure: rulebook.test.ts checks that every exercise has a whole entry and agrees with the code it describes.
// ============================================================

import type { MetricSource } from "@/lib/types/exercise";
import { armUpLine } from "@/lib/exercises/bendArm";

export const MOVEMENTS = ["shoulder_flexion", "shoulder_abduction", "knee_extension", "standing_side_bend", "sit_to_stand"] as const;
export type Movement = (typeof MOVEMENTS)[number];
export type Side = "right" | "left" | "both";
export type MissReason =
  | "failed_height" | "failed_hold" | "failed_form" | "failed_straight_arm"
  | "failed_isolation" | "failed_bilateral_participation" | "failed_balance";
export const MISS_REASONS: readonly MissReason[] = [
  "failed_height", "failed_hold", "failed_form", "failed_straight_arm", "failed_isolation", "failed_bilateral_participation", "failed_balance",
];

/** Where the words for a miss come from. `code`: fixed in the app (`text` by side); `strings`: the exercise's
 *  coaching strings (lib/sessions/buildSessionPrescription.ts), with the app's fallback when a template has none;
 *  `none`: nothing is said (a gap, listed in rulebook.test.ts until R2 closes it). */
export type Words =
  | { from: "code"; text: Partial<Record<Side, string>> }
  | { from: "strings"; key: "failedHeight" | "failedHold" | "failedBalance" | "failedIsolation"; fallback: string | null }
  | { from: "none" };

/** A fault Leena watches for. `watch`: the "what to watch for" item it is (lib/brief/watchFor.ts), when there is one. */
export type FaultRule = {
  id: string;
  watch: string | null;
  /** How the app sees it today, in words (for the physio and the reader). */
  detect: string;
  /** The miss it gives when it stops the rep counting; null: coached only, the rep still counts. */
  miss: MissReason | null;
  /** The sides it applies to. */
  sides: readonly Side[];
};

/** What Leena says while the rep is going on (lib/coaching/repCoach.ts), by side. `pathFirst`: a lift that went the
 *  wrong way (said once, the lift won't count); `pathAgain`: the next lift in a row the wrong way; `plane`: drifting
 *  the wrong way at the top; `together`: one limb doing a both-sides exercise. */
export type Cues = {
  pathFirst?: Partial<Record<Side, string>>;
  pathAgain?: Partial<Record<Side, string>>;
  plane?: Partial<Record<Side, string>>;
  together?: string;
};

export type Rule = {
  movement: Movement;
  /** The patient's name for it. */
  name: string;
  /** Today's exercise names (slugs) for each side. */
  slugs: Partial<Record<Side | "alternating", string>>;
  /** The angle measured on each side. */
  metric: Partial<Record<Side, MetricSource>>;
  /** v0.123.0 (R3): where the camera sees it: "upper" facing it (arms, side bends), "lower" side on (knees, standing). */
  group: "upper" | "lower";
  /** v0.123.0 (R3): a lift that stalls short may count at the patient's limit (lib/coaching/struggle.ts). */
  struggle: boolean;
  /** The rep coach's movement (lib/coaching/repCoach.ts `movement`). */
  coach: "forward" | "side" | "knee" | "stand" | "bend";
  /** Calibration: `arm` takes the resting position and the range check (the lift it asks for); `none` uses fixed lines. */
  calibration: { kind: "arm"; reach: "forward" | "side" } | { kind: "none" };
  /** The way the limb must go, and the fault for going the other way; null when the direction isn't judged. */
  direction: { must: "forward" | "out_to_side"; wrong: string } | null;
  faults: FaultRule[];
  /** What Leena says during the rep. */
  cues: Cues;
  /** The words for every miss this movement can produce. */
  misses: Partial<Record<MissReason, Words>>;
};

const ONE: readonly Side[] = ["right", "left"];
const ALL: readonly Side[] = ["right", "left", "both"];
const BOTH: readonly Side[] = ["both"];

const height: Words = { from: "strings", key: "failedHeight", fallback: "Lift a little higher." };
const holdW: Words = { from: "strings", key: "failedHold", fallback: "Hold for the full duration." };
const balance: Words = { from: "strings", key: "failedBalance", fallback: "Keep your posture steady." };
// v0.122.0 (R2): templates rarely have correction_isolation, and nothing was said; now the app's own line.
const isolation: Words = { from: "strings", key: "failedIsolation", fallback: "Keep your other arm resting by your side." };
// v0.122.0 (R2): "arms uneven" was said with the height line ("Lift a little higher."); now its own.
const unevenArms: Words = { from: "code", text: { both: "Lift both arms together, to the same height." } };
const unevenLegs: Words = { from: "code", text: { both: "Straighten both legs together." } };
const unevenStand: Words = { from: "code", text: { both: "Push up evenly through both legs." } };
const all3 = (t: string): Partial<Record<Side, string>> => ({ right: t, left: t, both: t });
const straightArm: Words = { from: "code", text: { right: "Keep your arm straight, and lift it from the shoulder.", left: "Keep your arm straight, and lift it from the shoulder.", both: "Keep your arm straight, and lift it from the shoulder." } };

export const RULEBOOK: Record<Movement, Rule> = {
  shoulder_flexion: {
    movement: "shoulder_flexion",
    group: "upper",
    struggle: true,
    name: "Arm Raise",
    slugs: { right: "shoulder_flexion_right", left: "shoulder_flexion_left", both: "shoulder_flexion_bilateral" },
    metric: { right: "rightArmElevationDeg", left: "leftArmElevationDeg", both: "bilateralArmElevationDeg" },
    coach: "forward",
    calibration: { kind: "arm", reach: "forward" },
    direction: { must: "forward", wrong: "out_to_side" },
    faults: [
      { id: "out_to_side", watch: "out_to_side", miss: "failed_form", sides: ALL,
        detect: "the arm's plane through mid-range (liftPath pathVerdict), and at the top past the plane limit (planeLimit)" },
      { id: "bent_elbow", watch: "bent_elbow", miss: "failed_straight_arm", sides: ALL, detect: "the elbow reads bent (rightElbowBent / leftElbowBent)" },
      { id: "other_arm", watch: "other_arm", miss: "failed_isolation", sides: ONE, detect: "the other arm's elevation past its rest + maxOppositeArmElevationDeg (35)" },
      { id: "uneven_arms", watch: "uneven_arms", miss: "failed_bilateral_participation", sides: BOTH, detect: "one arm lagging the other (getBilateralParticipationOk)" },
      { id: "trunk_lean", watch: "trunk_lean", miss: "failed_balance", sides: ALL, detect: "torso lean past its rest + allowance (maxTorsoLeanDeg 18); v0.135.0: at the target, the body upright (lib/interpreter/upright.ts: shoulders tilted at most uprightTiltDeg, sideways lean at most uprightLeanDeg; a form fault, the hold waits, missed as failed_balance)" },
      { id: "short_hold", watch: "short_hold", miss: "failed_hold", sides: ALL, detect: "lowered before the hold was done" },
      { id: "shoulder_hiking", watch: "shoulder_hiking", miss: null, sides: ALL, detect: "watched by the AI in words only" },
      { id: "rushing", watch: "rushing", miss: null, sides: ALL, detect: "coached on the way down (repCoach slower), never a miss" },
    ],
    cues: {
      pathFirst: all3("That's out to the side. Lower your arm, and lift it forward, in front of you."),
      pathAgain: all3("Still out to the side. Reach straight towards the screen, as if pointing at me."),
      plane: all3("Bring your arm in front of you."),
      together: "Lift both arms together.",
    },
    misses: {
      failed_height: height, failed_hold: holdW, failed_balance: balance, failed_isolation: isolation,
      failed_form: { from: "code", text: { right: "Raise your arm in front of you, not out to the side.", left: "Raise your arm in front of you, not out to the side.", both: "Raise your arm in front of you, not out to the side." } },
      failed_straight_arm: straightArm,
      failed_bilateral_participation: unevenArms,
    },
  },
  shoulder_abduction: {
    movement: "shoulder_abduction",
    group: "upper",
    struggle: true,
    name: "Arm Out",
    slugs: { right: "shoulder_abduction_right", left: "shoulder_abduction_left", both: "shoulder_abduction_bilateral" },
    metric: { right: "rightShoulderAbductionDeg", left: "leftShoulderAbductionDeg", both: "bilateralShoulderAbductionDeg" },
    coach: "side",
    calibration: { kind: "arm", reach: "side" },
    direction: { must: "out_to_side", wrong: "in_front" },
    faults: [
      { id: "in_front", watch: "in_front", miss: "failed_form", sides: ALL,
        detect: "each arm's sideways share (else plane) through 60-110° on the way up (liftPath abdVerdict; v0.121.0 judges quick lifts once past it)" },
      { id: "other_arm", watch: "other_arm", miss: "failed_isolation", sides: ONE, detect: "the other arm's abduction past its rest + maxOppositeArmElevationDeg (30)" },
      { id: "uneven_arms", watch: "uneven_arms", miss: "failed_bilateral_participation", sides: BOTH, detect: "one arm lagging the other (getBilateralParticipationOk)" },
      { id: "trunk_lean", watch: "trunk_lean", miss: "failed_balance", sides: ALL, detect: "torso lean past its rest + allowance (maxTorsoLeanDeg 15); v0.135.0: at the target, the body upright (lib/interpreter/upright.ts: shoulders tilted at most uprightTiltDeg, sideways lean at most uprightLeanDeg; a form fault, the hold waits, missed as failed_balance)" },
      { id: "short_hold", watch: "short_hold", miss: "failed_hold", sides: ALL, detect: "lowered before the hold was done" },
      // v0.123.0 (the owner: "elbow check on"): checked by the counter, as in Arm Raise.
      { id: "bent_elbow", watch: "bent_elbow", miss: "failed_straight_arm", sides: ALL, detect: "the elbow reads bent (rightElbowBent / leftElbowBent), after the direction" },
      { id: "shoulder_hiking", watch: "shoulder_hiking", miss: null, sides: ALL, detect: "watched by the AI in words only" },
      { id: "rushing", watch: "rushing", miss: null, sides: ALL, detect: "coached on the way down (repCoach slower), never a miss" },
    ],
    cues: {
      pathFirst: { right: "That's in front of you. Lower your arm, and lift it out to the side.", left: "That's in front of you. Lower your arm, and lift it out to the side.", both: "That's in front of you. Lower your arms, and lift them out to the sides." },
      pathAgain: { right: "Out to your side, like a wing, not in front.", left: "Out to your side, like a wing, not in front.", both: "Out to your sides, like wings, not in front." },
      plane: { right: "Take your arm out to the side, not in front.", left: "Take your arm out to the side, not in front.", both: "Take your arms out to the sides, not in front." },
      together: "Lift both arms together.",
    },
    misses: {
      failed_height: height, failed_hold: holdW, failed_balance: balance, failed_isolation: isolation,
      failed_form: { from: "code", text: { right: "Take your arm out to the side, not in front of you.", left: "Take your arm out to the side, not in front of you.", both: "Take your arms out to the sides, not in front of you." } },
      failed_straight_arm: straightArm,
      failed_bilateral_participation: unevenArms,
    },
  },
  knee_extension: {
    movement: "knee_extension",
    group: "lower",
    struggle: true,
    name: "Knee Straightening",
    slugs: { right: "knee_extension_right", left: "knee_extension_left", both: "knee_extension_bilateral" },
    metric: { right: "rightKneeExtensionDeg", left: "leftKneeExtensionDeg", both: "bilateralKneeExtensionDeg" },
    coach: "knee",
    calibration: { kind: "none" },
    direction: null,
    faults: [
      { id: "knee_not_straight", watch: "knee_not_straight", miss: "failed_height", sides: ALL, detect: "the knee stops short of the target angle" },
      { id: "uneven_legs", watch: null, miss: "failed_bilateral_participation", sides: BOTH, detect: "one knee lagging the other (bothKnees)" },
      { id: "trunk_lean", watch: "trunk_lean", miss: "failed_balance", sides: ALL, detect: "torso lean past its rest + allowance (maxTorsoLeanDeg 20)" },
      { id: "short_hold", watch: "short_hold", miss: "failed_hold", sides: ALL, detect: "lowered before the hold was done" },
      { id: "rushing", watch: "rushing", miss: null, sides: ALL, detect: "coached on the way down (repCoach slower), never a miss" },
    ],
    cues: { together: "Straighten both legs together." },
    misses: { failed_height: height, failed_hold: holdW, failed_balance: balance, failed_bilateral_participation: unevenLegs },
  },
  standing_side_bend: {
    movement: "standing_side_bend",
    group: "upper",
    struggle: false,
    name: "Side Bend",
    slugs: { right: "standing_side_bend_right", left: "standing_side_bend_left", alternating: "standing_side_bend_alternating" },
    metric: { right: "sideBendRightDeg", left: "sideBendLeftDeg" },
    coach: "bend",
    calibration: { kind: "none" },
    direction: null,
    faults: [
      { id: "arm_up", watch: "arm_over", miss: "failed_form", sides: ONE, detect: "the arm opposite the lean not over the head (bendArmOver, when the exercise's Watch for list has arm_over), else not above its shoulder (bendArmUp, when the Coach Lab's bendArmUp is on)" },
      { id: "short_hold", watch: "short_hold", miss: "failed_hold", sides: ONE, detect: "came back up before the hold was done" },
      { id: "twisting", watch: "twisting", miss: null, sides: ONE, detect: "watched by the AI in words only" },
      { id: "rushing", watch: "rushing", miss: null, sides: ONE, detect: "coached on the way back up (repCoach slower), never a miss" },
    ],
    // lib/coaching/useCoachingBrain.ts: a side bend's form miss is the arm-up line (armUpLine).
    cues: { plane: { right: armUpLine("right"), left: armUpLine("left") } },
    misses: { failed_height: height, failed_hold: holdW, failed_form: { from: "code", text: { right: armUpLine("right"), left: armUpLine("left") } } },
  },
  sit_to_stand: {
    movement: "sit_to_stand",
    group: "lower",
    struggle: false,
    name: "Sit to Stand",
    slugs: { both: "sit_to_stand" },
    metric: { both: "kneeToHipExtensionScore" },
    coach: "stand",
    calibration: { kind: "none" },
    direction: null,
    faults: [
      { id: "not_standing", watch: null, miss: "failed_height", sides: BOTH, detect: "not up to full standing (kneeToHipExtensionScore)" },
      { id: "uneven_legs", watch: null, miss: "failed_bilateral_participation", sides: BOTH, detect: "one knee lagging the other (bothKnees)" },
      { id: "short_hold", watch: "short_hold", miss: "failed_hold", sides: BOTH, detect: "sat down before the hold was done" },
      { id: "hands_push", watch: "hands_push", miss: null, sides: BOTH, detect: "watched by the AI in words only" },
      { id: "rushing", watch: "rushing", miss: null, sides: BOTH, detect: "coached on the way down (repCoach slower), never a miss" },
    ],
    cues: {},
    misses: { failed_height: height, failed_hold: holdW, failed_bilateral_participation: unevenStand },
  },
};

/** The movement an exercise name belongs to (today's slugs), or null. */
export function movementOf(slug: string | null | undefined): Movement | null {
  const s = slug ?? "";
  for (const m of MOVEMENTS) if (s === m || s.startsWith(`${m}_`)) return m;
  return null;
}

/** The rule for an exercise name, or null. */
export function ruleFor(slug: string | null | undefined): Rule | null {
  const m = movementOf(slug);
  return m ? RULEBOOK[m] : null;
}

/** The side an exercise name is for. */
export function sideOf(slug: string): Side | "alternating" | null {
  const r = ruleFor(slug);
  if (!r) return null;
  for (const [k, v] of Object.entries(r.slugs)) if (v === slug) return k as Side | "alternating";
  return null;
}

/** The misses a movement can produce on a side: from its faults, plus the height every exercise has. */
export function missesFor(rule: Rule, side: Side): MissReason[] {
  const out = new Set<MissReason>(["failed_height"]);
  for (const f of rule.faults) if (f.miss && f.sides.includes(side)) out.add(f.miss);
  return MISS_REASONS.filter((m) => out.has(m));
}

/** The rule for the rep coach's movement ("forward", "side", "knee", "stand", "bend"), or null. */
export function ruleForCoach(movement: string | null | undefined): Rule | null {
  return MOVEMENTS.map((m) => RULEBOOK[m]).find((r) => r.coach === movement) ?? null;
}

/** The side a metric is for in this rule (a side bend's metric says which way it leans). */
export function sideForMetric(rule: Rule, metric: string): Side | null {
  for (const s of ["right", "left", "both"] as const) if (rule.metric[s] === metric) return s;
  return null;
}

/** A miss's words for an exercise: the rule's `code` line, the coaching strings' line or the app's fallback; null
 *  when the rule has none (or says nothing). */
export function missWords(rule: Rule, miss: string, side: Side, coaching: Partial<Record<"failedHeight" | "failedHold" | "failedBalance" | "failedIsolation", string | undefined>>): string | null {
  const w = rule.misses[miss as MissReason];
  if (!w || w.from === "none") return null;
  if (w.from === "code") return w.text[side] ?? null;
  return coaching[w.key] ?? w.fallback;
}

/** v0.123.0 (R3): the rule an angle belongs to (the counting works from the exercise's metric), or null. */
export function ruleForMetric(metric: string | null | undefined): Rule | null {
  if (!metric) return null;
  return MOVEMENTS.map((m) => RULEBOOK[m]).find((r) => Object.values(r.metric).includes(metric as MetricSource)) ?? null;
}

/** v0.123.0 (R4): the lift an arm exercise's range check asks for ("forward" / "side"), or null (no arm calibration). */
export function reachOf(slug: string | null | undefined): "forward" | "side" | null {
  const c = ruleFor(slug)?.calibration;
  return c && c.kind === "arm" ? c.reach : null;
}
