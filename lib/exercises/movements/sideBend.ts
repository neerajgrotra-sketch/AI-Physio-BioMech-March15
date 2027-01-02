// ============================================================
// lib/exercises/movements/sideBend.ts
// ============================================================
// Side Bend: leaning to one side with the other arm over the head, and held.
// Everything the app knows about this movement lives here (docs/NEW_EXERCISE.md, step 1). It was the
// `standing_side_bend` entry of lib/exercises/rulebook.ts; the rulebook is now built from these files.
// ============================================================

import type { MovementDef } from "./types";
import { works, na, ONE_LIMB, FACES_ONLY, NOT_GRADED } from "./behaviourHelpers";
import { ONE, height, holdW } from "./shared";
import { armUpLine } from "@/lib/exercises/bendArm";
import { guideHelpers } from "./guide";
const { clamp, num, holdWords } = guideHelpers;

export const sideBend: MovementDef = {
  movement: "standing_side_bend",
  kind: "rep",
  camera: { view: "front", physioPicksView: false, posture: "prescribed", coverage: "torso_and_hips", reach: "arm_up_side", centered: false, seatedNote: "Side bends are done sitting tall: the profile says the patient can't stand." },
  group: "upper",
  struggle: false,
  grading: { target: "flow" },   // v0.171.0: SideBendFlow eases each side's target; grading judges the reps
  // Engine step 1 (docs/EXERCISE_AUDIT.md): what the coach does for it; behaviours.test.ts holds this to the code.
  behaviours: {
    one: { demo: works("live"), turn: FACES_ONLY, wrongSide: works("live", "leaning the wrong way"), bothTogether: ONE_LIMB,
      gesture: works("live"), restFirst: na("it starts standing straight"), graded: works("recordings", "v0.171.0: judged only, the side bend flow eases the target; Test 005's eased rep graded partial"), camera: works("live", "from the front") },
    alternating: { demo: works("live"), turn: FACES_ONLY, wrongSide: works("live", "leaning the wrong way, the side in turn"), bothTogether: ONE_LIMB,
      gesture: works("live"), restFirst: na("it starts standing straight"), graded: works("recordings", "v0.171.0: judged only, the side bend flow eases the target; Test 005's eased rep graded partial"), camera: works("live", "from the front") },
  },
  name: "Side Bend",
  slugs: { right: "standing_side_bend_right", left: "standing_side_bend_left", alternating: "standing_side_bend_alternating" },
  alternate: {
    first: "left",
    describe: (s) => `Reach your ${s === "left" ? "right" : "left"} arm up and lean over to your ${s}, hold, then come back up slowly.`,
    switchLine: (to) => `Now lean to your ${to}.`,
  },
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
  review: { angles: { kind: "trunk" }, missWords: { failed_height: "not far enough", failed_form: "arm not up and over" }, clinical: { failed_form: "lateral flexion without the contralateral arm elevated overhead (reach component missing)" } },
  brief: { stretch: "lean", precaution: { key: "side_bend", features: ["sideBendRightDeg", "sideBendLeftDeg"] } },
  names: { clinical: "Lateral Trunk Flexion", region: "Trunk", specKey: "side_bend", libraryName: "Side bend", tips: { failed_height: "Try to lean a little further, if it's comfortable.", failed_form: "Reach your arm up and over your head as you lean." }, rows: ["clean", "too_low", "hold"] },
  ai: { explain: { failed_height: "did not lean over as far as the target", failed_hold: "came back up before the hold was finished", failed_form: "leaned without reaching the other arm up and over the head" },
    targetLine: (slug) => {
      if (slug === "standing_side_bend_alternating") return `Side bends to the left and right in turn: the other arm reaches up and over, the trunk leans sideways, held, then back up slowly, then the other side. It starts on the left and switches after each attempt; Leena says "Now lean to your right/left". Say it as "lean over to your left" or "a little further, if it's comfortable" (never in degrees, never push past comfort).`;
      const way = slug.endsWith("left") ? "left" : "right";
      return `A side bend to the ${way}: the other arm reaches up and over, the trunk leans sideways, held, then back up slowly. Say it as "lean over to your ${way}" or "a little further, if it's comfortable" (never in degrees, never push past comfort).`;
    } },
  measure: { angle: "trunk", restDeg: 0, norms: null },
  guide: { figure: "bend", yaw: { one: 0, both: 0 }, alwaysSeated: false, followFacing: false,
    // The patient's own lean during a rep, else the demonstration.
    drive: (g) => g.active && g.metric !== null ? clamp(0, 45, g.metric) : g.t * g.target,
    driveLeft: (g) => (g.both || g.reachBoth) && g.reachLift !== null ? g.reachLift * g.target
      : g.both && g.active && g.metric !== null ? clamp(0, 180, num(g.feats?.leftArmElevationDeg) ?? g.metric) : undefined,
    caption: (g) => g.phase === "holding" || g.phase === "top" ? holdWords(g, "Hold the stretch")
      : g.phase === "lowering" ? "Slowly back up"
      : g.phase === "lifting" ? (g.metric !== null && g.metric < g.target ? "A little further…" : "That's it")
      : `Reach up, lean to your ${g.side === "left" ? "left" : "right"}` },
};
