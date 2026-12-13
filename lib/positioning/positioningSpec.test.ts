import { describe, expect, it } from "vitest";
import {
  changedPositioning, cleanPositioning, defaultPositioning, fieldsFor, floorOf, isDefault, mergePositioning,
  missingPoints, needLine, positioningWords, POSITIONING_DEFAULTS,
} from "./positioningSpec";
import { measurable } from "./measurable";
import { planSetup, positionSetupFor, PositionTracker } from "./positionCoach";
import { buildPrescription } from "@/lib/sessions/buildSessionPrescription";
import { frameFromPixels, place, seatedFront, type PixelBody } from "@/lib/testing/poses";
import { placeFrame } from "@/lib/conductor/placement";
import { SessionFlow } from "@/lib/conductor/flow";
import { specKeyOf } from "@/lib/coach/coachingSpec";

const W = 1280, H = 720;
const at = (b: PixelBody) => frameFromPixels(b, W, H);
const flexR = () => buildPrescription("shoulder_flexion_right", "shoulder_flexion_right", 3, 2000, {}, 0, 160, 110, null, null, { cameraPosition: "front" })!;
const closeLow = (): PixelBody => {
  const b = place(seatedFront(), 1.6, 640, 560);
  delete b.left_hip; delete b.right_hip; delete b.left_knee; delete b.right_knee; delete b.left_ankle; delete b.right_ankle;
  return b;
};
const run = (b: PixelBody, setup: ReturnType<typeof positionSetupFor>) => {
  const flow = new SessionFlow(), tracker = new PositionTracker();
  let last: ReturnType<typeof placeFrame> | null = null;
  for (let t = 0; t <= 2000; t += 33) last = placeFrame(flow, tracker, at(b), setup, "x", t);
  return last!;
};

describe("the positioning spec (v0.100.0)", () => {
  it("the defaults are the rules before it", () => {
    expect(isDefault(defaultPositioning())).toBe(true);
    expect(isDefault(cleanPositioning({}))).toBe(true);
    expect(cleanPositioning(null)).toEqual(POSITIONING_DEFAULTS);
    expect(positioningWords(defaultPositioning())).toBe("the usual rules");
  });

  it("cleans what is saved: unknown points dropped, numbers kept in range", () => {
    const s = cleanPositioning({ mustSee: ["ankles", "head", "tail", "head"], reachMarginDeg: 99, minScore: 0.1, edge: 0.5, minUpperArm: "x", framingAdvice: "no" });
    expect(s.mustSee).toEqual(["head", "ankles"]);
    expect(s.reachMarginDeg).toBe(40);
    expect(s.minScore).toBe(0.5);
    expect(s.edge).toBe(0.1);
    expect(s.minUpperArm).toBe(POSITIONING_DEFAULTS.minUpperArm);
    expect(s.framingAdvice).toBe(true);
    expect(changedPositioning(s)).toEqual({ mustSee: ["head", "ankles"], reachMarginDeg: 40, edge: 0.1 });
  });

  it("every movement Leena measures has a floor and its own fields", () => {
    for (const slug of ["shoulder_flexion_right", "shoulder_abduction_both", "knee_extension_left", "standing_side_bend_right", "sit_to_stand"]) {
      const k = specKeyOf(slug);
      expect(floorOf(k).length).toBeGreaterThan(0);
      expect(fieldsFor(k)).toContain("mustSee");
    }
    expect(fieldsFor("knee_extension")).not.toContain("reachMarginDeg");
    expect(fieldsFor("shoulder_flexion")).toContain("reachMarginDeg");
  });

  it("a station is placed for the strictest of its exercises", () => {
    const a = cleanPositioning({ mustSee: ["head"], reachMarginDeg: 20 });
    const b = cleanPositioning({ mustSee: ["ankles"], minScore: 0.7, framingAdvice: false });
    const m = mergePositioning([a, null, b])!;
    expect(m.mustSee).toEqual(["head", "ankles"]);
    expect(m.reachMarginDeg).toBe(20);
    expect(m.minScore).toBe(0.7);
    expect(m.framingAdvice).toBe(false);
    expect(mergePositioning([null, undefined])).toBeNull();
  });

  it("the reach margin moves the room asked for above the target", () => {
    const p = flexR();
    const plain = positionSetupFor(p).reachDeg!;
    p.positioning = cleanPositioning({ reachMarginDeg: 30 });
    expect(positionSetupFor(p).reachDeg).toBe(Math.min(180, plain + 15));
  });

  it("planSetup carries the merged spec to the station", () => {
    const p = flexR();
    p.positioning = cleanPositioning({ mustSee: ["head"] });
    const q = flexR();
    q.positioning = cleanPositioning({ mustSee: ["hips"] });
    expect(planSetup(positionSetupFor(p), [positionSetupFor(p), positionSetupFor(q)]).spec!.mustSee).toEqual(["head", "hips"]);
  });

  it("names the missing points in Leena's words", () => {
    const s = cleanPositioning({ mustSee: ["hips", "ankles"] });
    expect(missingPoints(at(closeLow()), s, "right")).toEqual(["hips", "ankles"]);
    expect(missingPoints(at(closeLow()), cleanPositioning({ mustSee: ["head", "other_arm"] }), "right")).toEqual([]);
    expect(needLine(["hips", "ankles"]).say).toContain("your hips and your feet");
  });

  it("placement waits for the extra points the spec asks for", () => {
    const p = flexR();
    expect(run(closeLow(), positionSetupFor(p)).tracked.state).toBe("locked");
    p.positioning = cleanPositioning({ mustSee: ["hips"] });
    const r = run(closeLow(), positionSetupFor(p));
    expect(r.tracked.state).not.toBe("locked");
    expect(r.assessment.issue?.id).toBe("need_point");
  });

  it("framing must be right too when the spec says so", () => {
    const p = flexR();
    p.positioning = cleanPositioning({ framingAdvice: false });
    expect(run(closeLow(), positionSetupFor(p)).tracked.state).not.toBe("locked");
  });

  it("a wider edge makes measurable stricter", () => {
    const b = place(seatedFront(), 1.6, 640, 500);
    delete b.left_hip; delete b.right_hip;
    const p = flexR();
    expect(measurable(at(b), positionSetupFor(p))!.ok).toBe(true);
    p.positioning = cleanPositioning({ edge: 0.1 });
    expect(measurable(at(b), positionSetupFor(p))!.ok).toBe(false);
  });
});
