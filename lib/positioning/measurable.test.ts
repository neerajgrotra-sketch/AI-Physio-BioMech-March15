import { describe, expect, it } from "vitest";
import { measurable, judges, armLost, armLostLine } from "./measurable";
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

  it("v0.118.0 (run A-22AEC991, the fourth): not with the hand raised for a moment while its resting place is below the picture", () => {
    // The camera looks down from above: the shoulders well down the picture, the elbow near the bottom edge, and the
    // hand raised to the face (it rests below the picture).
    const b = place(seatedFront(), 1.6, 640, 720);
    delete b.left_hip; delete b.right_hip; delete b.left_knee; delete b.right_knee; delete b.left_ankle; delete b.right_ankle;
    b.right_wrist = { ...b.right_shoulder!, y: b.right_shoulder!.y - 40 };
    const m = measurable(at(b), FLEX_R)!;
    expect(m.ok).toBe(true);                                         // as the frame is now
    expect(measurable(at(b), FLEX_R, undefined, { rest: true })!.missing.some((x) => x.startsWith("room below for the right hand"))).toBe(true);
    const flow = new SessionFlow(), tracker = new PositionTracker();
    let last: ReturnType<typeof placeFrame> | null = null;
    for (let t = 0; t <= 2000; t += 33) last = placeFrame(flow, tracker, at(b), FLEX_R, "x", t);
    expect(last!.tracked.state).not.toBe("locked");
    expect(last!.tracked.issue?.id).toBe("tilt_down");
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

describe("once placed, the exercise must stay measurable (v0.104.1, run A-22AEC991)", () => {
  const placedFor = (frame: ReturnType<typeof at>) => {
    const flow = new SessionFlow(), tracker = new PositionTracker();
    for (let t = 0; t <= 2000; t += 33) placeFrame(flow, tracker, frame, FLEX_R, "x", t);
    expect(tracker.isLocked()).toBe(true);
    return { flow, tracker };
  };
  const run = (p: { flow: SessionFlow; tracker: PositionTracker }, frame: ReturnType<typeof at>, from: number, to: number) => {
    let last: ReturnType<typeof placeFrame> | null = null;
    for (let t = from; t <= to; t += 33) last = placeFrame(p.flow, p.tracker, frame, FLEX_R, "x", t);
    return last!;
  };

  it("armLost: nothing lost while measurable, or while the arm is lifted", () => {
    expect(armLost(at(closeLow()), FLEX_R)).toBeNull();
    const up = closeLow();
    up.right_elbow = { x: up.right_shoulder!.x, y: up.right_shoulder!.y - 100 };
    delete up.right_wrist;
    expect(armLost(at(up), FLEX_R)).toBeNull(); // the hands-cut watch's, not this
    // Facing the camera at shoulder height: the arm points at the lens, the elbow just under the shoulder in the
    // picture, the upper arm looking short: a lift, not a lost arm.
    const fwd = closeLow();
    fwd.right_elbow = { x: fwd.right_shoulder!.x, y: fwd.right_shoulder!.y + 15 };
    fwd.right_wrist = { x: fwd.right_shoulder!.x, y: fwd.right_shoulder!.y + 5 };
    expect(armLost(at(fwd), FLEX_R)).toBeNull();
    expect(armLost(at(seatedFront()), KNEE_R)).toBeNull();
  });

  it("armLost: the hand out of the picture, or no room left above to lift", () => {
    const b = closeLow();
    delete b.right_wrist;
    expect(armLost(at(b), FLEX_R)).toMatchObject({ sides: ["right"], why: "unseen" });
    expect(armLost(at(place(seatedFront(), 1.6, 640, 300)), FLEX_R)).toMatchObject({ why: "room" });
    expect(armLostLine(["left"], "unseen").say).toBe("Move back a little, so I can see your left hand.");
    expect(armLostLine(["left"], "room").say).not.toMatch(/\d/);
  });

  it("came right up to the camera after being placed: placed again after UNLOCK_AFTER_MS, not kept (too close is tolerated once placed)", () => {
    const p = placedFor(at(closeLow()));
    const b = closeLow();
    delete b.right_wrist;
    expect(run(p, at(b), 2100, 4000).tracked.state).toBe("locked"); // a moment out isn't enough
    const last = run(p, at(b), 4033, 5500);
    expect(last.tracked.state).toBe("adjusting");
    expect(last.tracked.issue?.id).toBe("arm_lost");
    expect(p.flow.placement.locked).toBe(false);
  });

  it("stood up with the shoulders at the top of the picture: placed again (no room to lift)", () => {
    const p = placedFor(at(closeLow()));
    expect(run(p, at(place(seatedFront(), 1.6, 640, 300)), 2100, 5500).tracked.issue?.id).toBe("arm_lost");
  });

  it("locked again after being placed again, a new bad spell needs its own UNLOCK_AFTER_MS", () => {
    const p = placedFor(at(closeLow()));
    const b = closeLow();
    delete b.right_wrist;
    run(p, at(b), 2100, 5500);
    run(p, at(closeLow()), 5533, 8000);
    expect(p.tracker.isLocked()).toBe(true);
    expect(run(p, at(b), 8033, 8300).tracked.state).toBe("locked");
  });
});
