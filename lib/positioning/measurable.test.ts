import { describe, expect, it } from "vitest";
import { measurable, judges } from "./measurable";
import { assessPosition, positionSetupFor, PositionTracker } from "./positionCoach";
import { buildPrescription } from "@/lib/sessions/buildSessionPrescription";
import { frameFromPixels, place, seatedFront, sideBendFront, type PixelBody } from "@/lib/testing/poses";
import { placeFrame } from "@/lib/conductor/placement";
import { SessionFlow } from "@/lib/conductor/flow";

const W = 1280, H = 720;
const at = (body: PixelBody) => frameFromPixels(body, W, H);
const setupOf = (slug: string, start = 0, norm = 160, min = 110) =>
  positionSetupFor(buildPrescription(slug, slug, 3, 2000, {}, start, norm, min, null, null, { cameraPosition: "front" })!);
const FLEX_R = setupOf("shoulder_flexion_right");
const ABD_L = setupOf("shoulder_abduction_left", 0, 150, 100);
const KNEE_R = setupOf("knee_extension_right", 90, 0, 30);
const BEND_L = setupOf("standing_side_bend_left", 0, 25, 15);

/** Seated facing the camera, close, low in the picture: shoulders and arms in view, the hips below the bottom edge. */
const closeLow = (): PixelBody => {
  const b = place(seatedFront(), 1.6, 640, 560);
  delete b.left_hip; delete b.right_hip; delete b.left_knee; delete b.right_knee; delete b.left_ankle; delete b.right_ankle;
  return b;
};

describe("can the camera measure this exercise (v0.98.0)", () => {
  it("judges arm raises and side bends, not knees or sit to stand", () => {
    expect(judges(FLEX_R)).toBe(true);
    expect(judges(ABD_L)).toBe(true);
    expect(judges(BEND_L)).toBe(true);
    expect(judges(KNEE_R)).toBe(false);
    expect(measurable(at(seatedFront()), KNEE_R)).toBeNull();
  });

  it("an arm raise needs the shoulders, the arm and room for the hand; not the hips or the head", () => {
    const m = measurable(at(closeLow()), FLEX_R)!;
    expect(m.missing).toEqual([]);
    expect(m.ok).toBe(true);
    // The same frame, by the framing rules alone: a framing complaint (the hips out of the picture).
    const a = assessPosition(at(closeLow()), FLEX_R);
    expect(a.ok).toBe(false);
  });

  it("a hidden wrist, or no room for the hand at the target, is not measurable", () => {
    const b = closeLow();
    delete b.right_wrist;
    expect(measurable(at(b), FLEX_R)!.missing).toContain("the right wrist");
    // Shoulders near the top of the picture: the raised hand would leave it.
    const high = place(seatedFront(), 1.6, 640, 300);
    expect(measurable(at(high), FLEX_R)!.missing.some((s) => s.startsWith("room for the right hand"))).toBe(true);
  });

  it("only the exercising arm counts", () => {
    const b = closeLow();
    delete b.right_wrist;
    expect(measurable(at(b), ABD_L)!.missing.some((s) => s.includes("right"))).toBe(false);
  });

  it("a side bend needs both shoulders and both hips", () => {
    expect(measurable(at(place(sideBendFront(0), 0.8, 640, 420)), BEND_L)!.ok).toBe(true);
    expect(measurable(at(closeLow()), BEND_L)!.missing).toContain("the left hip");
  });

  it("nobody in view", () => {
    expect(measurable(null, FLEX_R)!.ok).toBe(false);
  });
});

describe("placement: framing is advice once the exercise can be measured (v0.98.0)", () => {
  it("places a patient the camera can measure, keeping the framing complaint as advice", () => {
    const flow = new SessionFlow(), tracker = new PositionTracker();
    let last: ReturnType<typeof placeFrame> | null = null;
    for (let t = 0; t <= 2000; t += 33) last = placeFrame(flow, tracker, at(closeLow()), FLEX_R, "x", t);
    expect(last!.assessment.ok).toBe(true);
    expect(last!.assessment.advice).toBeTruthy();
    expect(last!.tracked.state).toBe("locked");
  });

  it("but not when the arm can't be measured", () => {
    const b = closeLow();
    delete b.right_elbow;
    const flow = new SessionFlow(), tracker = new PositionTracker();
    let last: ReturnType<typeof placeFrame> | null = null;
    for (let t = 0; t <= 2000; t += 33) last = placeFrame(flow, tracker, at(b), FLEX_R, "x", t);
    expect(last!.tracked.state).not.toBe("locked");
  });
});
