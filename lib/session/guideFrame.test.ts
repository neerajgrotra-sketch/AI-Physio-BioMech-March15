// Step 3 (docs/NEW_EXERCISE.md): the guide reads each movement's `guide` part. `before` is SessionRunner's inline code as
// it was in v0.154.0 (choosing by the exercise's name), kept here so the two can be compared on many frames.
import { describe, expect, it } from "vitest";
import { guideFrame, guideOf, turnedYaw, TURN_FROM_DEG, TURN_S } from "./guideFrame";
import { heightPhrase, liftCaption } from "@/lib/coaching/plainHeight";
import { movementOf } from "@/lib/exercises/rulebook";
import type { GuideFrameIn } from "./guideFrame";

function before(slug: string, o: GuideFrameIn) {
  const moveG = movementOf(slug);
  const abductionGuide = moveG === "shoulder_abduction", legGuide = moveG === "knee_extension";
  const standGuide = moveG === "sit_to_stand", bendGuide = moveG === "standing_side_bend";
  const { phase: infPhase, metric: metricNow, target, both: bothArms, holdLeft, feats: featsNow, reachLift, active: activeRep } = o;
  // v0.167.3: side-on movements, on one side, turn as they are shown (turnedYaw).
  const yawTarget = (legGuide || standGuide) && !bothArms ? turnedYaw(90, o.clockT, o.orbit, 18, 62)
    : legGuide ? 70 : standGuide ? 90 : abductionGuide || bendGuide ? 0
    : o.wrongPlane ? 25 : o.clockT !== null && o.clockT < 2 && !bothArms ? 90 - (90 - o.orbit) * (o.clockT / 2) : o.orbit;
  const seatedNow = o.seatedNow || legGuide || standGuide;
  const legSide = o.side;
  const legWord = legSide === "both" ? "both knees" : `your ${legSide === "left" ? "left" : "right"} knee`;
  const legCaption = legGuide || standGuide
    ? (infPhase === "holding" || infPhase === "top" ? (holdLeft !== null ? `Hold… ${Math.max(1, Math.ceil(holdLeft / 1000))}` : standGuide ? "Stand tall" : "Hold it there")
      : infPhase === "lowering" ? (standGuide ? "Sit down slowly" : "Lower slowly")
      : standGuide ? "Stand up tall"
      : infPhase === "lifting" && legGuide ? (metricNow !== null && metricNow < target ? "Straighter…" : "That's it")
      : `Straighten ${legWord}`) : null;
  const bendWord = o.side === "left" ? "left" : "right";
  const bendCaption = bendGuide
    ? (infPhase === "holding" || infPhase === "top" ? (holdLeft !== null ? `Hold… ${Math.max(1, Math.ceil(holdLeft / 1000))}` : "Hold the stretch")
      : infPhase === "lowering" ? "Slowly back up"
      : infPhase === "lifting" ? (metricNow !== null && metricNow < target ? "A little further…" : "That's it")
      : `Reach up, lean to your ${bendWord}`) : null;
  const caption = bendCaption ?? legCaption ??
    (o.reaching ? o.reachCaption : o.wrongArm ? `Use your ${o.armSide} arm`
    : o.wrongPath ? (abductionGuide ? (bothArms ? "Lower, then out to the sides" : "Lower, then out to the side") : "Lower, then lift in front")
    : o.wrongPlane ? "Arm in front of you"
    : activeRep && o.bent && infPhase !== "lowering" ? "Keep your arm straight"
    : infPhase === "holding" || infPhase === "top" ? (holdLeft !== null ? `Hold… ${Math.max(1, Math.ceil(holdLeft / 1000))}` : "Hold it there")
    : infPhase === "lowering" ? "Lower slowly"
    : infPhase === "lifting" ? (metricNow !== null && metricNow < target ? "Higher…" : "That's it")
    : abductionGuide ? `Out to the side, ${heightPhrase(target)}` : liftCaption(target));
  const f = featsNow as Record<string, number | undefined> | null;
  const armDeg = bendGuide ? (activeRep && metricNow !== null ? Math.max(0, Math.min(45, metricNow)) : o.t * target)
    : standGuide ? (activeRep && metricNow !== null ? Math.max(0, Math.min(1, (metricNow - 95) / Math.max(1, target - 95))) : o.t)
    : legGuide ? (activeRep && metricNow !== null ? Math.max(60, Math.min(185, bothArms ? (f?.kneeAngleRight ?? metricNow) : metricNow)) : 90 + o.t * (target - 90))
    : reachLift !== null ? reachLift * target
    : activeRep && metricNow !== null ? Math.max(0, Math.min(180, bothArms ? (f?.[abductionGuide ? "rightShoulderAbductionDeg" : "rightArmElevationDeg"] ?? metricNow) : metricNow))
    : o.t * target;
  const armDegLeft = legGuide && bothArms && activeRep && metricNow !== null ? Math.max(60, Math.min(185, f?.kneeAngleLeft ?? metricNow))
    : !legGuide && !standGuide && (bothArms || o.reachBoth) && reachLift !== null ? reachLift * target
    : !legGuide && !standGuide && bothArms && activeRep && metricNow !== null ? Math.max(0, Math.min(180, f?.[abductionGuide ? "leftShoulderAbductionDeg" : "leftArmElevationDeg"] ?? metricNow))
    : undefined;
  const movement = bendGuide ? "bend" : standGuide ? "stand" : legGuide ? "knee" : abductionGuide ? "side" : "forward";
  return { figure: movement, armDeg, armDegLeft, yawTarget, seated: seatedNow, followFacing: legGuide || standGuide, caption };
}

const SLUGS = ["shoulder_flexion_right", "shoulder_flexion_left", "shoulder_flexion_bilateral", "shoulder_abduction_right", "shoulder_abduction_left",
  "shoulder_abduction_bilateral", "knee_extension_right", "knee_extension_left", "knee_extension_bilateral", "sit_to_stand",
  "standing_side_bend_right", "standing_side_bend_left", "standing_side_bend_alternating"];
const PHASES = ["ready", "lifting", "top", "holding", "lowering", "idle"];

describe("the guide, from each movement's file", () => {
  it("every exercise has a guide", () => { for (const s of SLUGS) expect(guideOf(s), s).not.toBeNull(); });
  it("shows exactly what the inline code showed, on every kind of frame", () => {
    let n = 0;
    for (const slug of SLUGS) {
      const side = slug.endsWith("_left") ? "left" : slug.endsWith("_right") ? "right" : "both";
      const g = guideOf(slug)!;
      for (const phase of PHASES) for (const metric of [null, 20, 96, 140, 175]) for (const both of [false, true])
      for (const reach of [null, 0.4]) for (const flags of [0, 1, 2, 3, 4, 5]) for (const holdLeft of [null, 2400]) for (const clockT of [null, 0.5, 3]) {
        // Leena leads the range check on arm exercises only (SessionRunner: no reachLift for legs, sit to stand or bends).
        const armFig = g.figure === "forward" || g.figure === "side";
        const o: GuideFrameIn = {
          phase, active: ["lifting", "top", "holding", "lowering"].includes(phase), metric, target: 120, t: 0.6, both, side, armSide: side === "left" ? "left" : "right",
          holdLeft, feats: { kneeAngleRight: 150, kneeAngleLeft: 130, rightArmElevationDeg: 101, leftArmElevationDeg: 88, rightShoulderAbductionDeg: 77, leftShoulderAbductionDeg: 66 },
          reachLift: armFig ? reach : null, reachBoth: flags === 5, reaching: armFig && reach !== null, reachCaption: "Raise both arms",
          wrongArm: flags === 1, wrongPath: flags === 2, wrongPlane: flags === 3, bent: flags === 4,
          orbit: 40, clockT, seatedNow: flags % 2 === 0,
        };
        expect(guideFrame(g, o), `${slug} ${JSON.stringify(o)}`).toEqual(before(slug, o));
        n++;
      }
    }
    expect(n).toBeGreaterThan(50000);
  });
});

describe("v0.167.3: side-on exercises turn as they are shown", () => {
  const knee = guideOf("knee_extension_right")!, curl = guideOf("elbow_flexion_right")!;
  const yaw = (g: typeof knee, clockT: number | null, orbit = 62, both = false) => guideFrame(g, {
    phase: "ready", active: false, metric: null, target: 150, t: 0, both, side: both ? "both" : "right", armSide: "right", holdLeft: null,
    feats: {}, reachLift: null, reachBoth: false, reaching: false, reachCaption: "", wrongArm: false, wrongPath: false, wrongPlane: false,
    bent: false, orbit, clockT, seatedNow: true } as GuideFrameIn).yawTarget;
  it("a showing starts nearly facing the patient and ends side on", () => {
    for (const g of [knee, curl]) {
      expect(yaw(g, 0)).toBeCloseTo(TURN_FROM_DEG);
      expect(yaw(g, TURN_S / 2)).toBeGreaterThan(TURN_FROM_DEG);
      expect(yaw(g, TURN_S / 2)).toBeLessThan(90);
      expect(yaw(g, TURN_S)).toBeCloseTo(90);
    }
  });
  it("between showings it walks a little way round with the orbit, and stays side on when the orbit is off", () => {
    expect(yaw(knee, null, 62)).toBe(90);   // the orbit's far end (also its value when switched off)
    expect(yaw(knee, null, 18)).toBe(55);   // the near end: 35 off side on
    expect(yaw(curl, null, 40)).toBeCloseTo(72.5);
  });
  it("both legs, and exercises seen from the front, don't turn", () => {
    expect(yaw(guideOf("knee_extension_bilateral")!, 0, 18, true)).toBe(70);
    expect(yaw(guideOf("shoulder_abduction_right")!, 0, 18)).toBe(0);
  });
});
