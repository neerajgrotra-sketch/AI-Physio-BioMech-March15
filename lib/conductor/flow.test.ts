// The session flow played through the real positioning coach and tracker, with the scenarios from run A-F5D18BAB
// (v0.46.0). The wrong knee and the chin-on-hand "raised hand" from that run are covered where they are decided:
// repCoach.test.ts (wrong leg) and handRaise.test.ts (the question must be heard, a hand at the face).
import { describe, expect, it } from "vitest";
import { SessionFlow } from "@/lib/conductor/flow";
import { placeFrame } from "@/lib/conductor/placement";
import { positionSetupFor, PositionTracker, setupFamily, LOCK_STILL_MS } from "@/lib/positioning/positionCoach";
import { buildPrescription } from "@/lib/sessions/buildSessionPrescription";
import { frameFromPixels, place, seatedSide, standingFront, standingSide, type PixelBody } from "@/lib/testing/poses";

const setupOf = (slug: string, start = 0, norm = 160, min = 110) =>
  positionSetupFor(buildPrescription(slug, slug, 3, 2000, {}, start, norm, min, null, null)!);
const ABD_R = setupOf("shoulder_abduction_right", 0, 150, 100);
const ABD_L = setupOf("shoulder_abduction_left", 0, 150, 100);
const KNEE_R = setupOf("knee_extension_right", 90, 0, 30);
const STS = setupOf("sit_to_stand", 90, 160, 80);

const front = () => place(standingFront(), 0.62, 640, 470);
const seatedKnee = () => place(seatedSide(90), 0.7, 560, 430);
const at = (b: PixelBody) => frameFromPixels(b, 1280, 720);

/** A little session harness: the flow, the tracker, a clock. */
function session() {
  const log: string[] = [];
  const flow = new SessionFlow((w) => log.push(w));
  const tracker = new PositionTracker();
  let t = 0;
  const frames = (body: PixelBody, setup: ReturnType<typeof setupOf>, id: string, ms: number) => {
    let last: ReturnType<typeof placeFrame> | null = null;
    for (const end = t + ms; t < end; t += 33) last = placeFrame(flow, tracker, at(body), setup, id, t);
    return last!;
  };
  const start = (id: string, setup: ReturnType<typeof setupOf>) => flow.startExercise(id, setupFamily(setup));
  return { flow, tracker, frames, start, log };
}

const HOLD = LOCK_STILL_MS + 1500;

describe("the session flow", () => {
  it("arm raises facing the camera, then a knee exercise: the placement is dropped and reps wait for side on", () => {
    const s = session();
    s.flow.setPhase("running");
    s.start("abd_r", ABD_R);
    s.frames(front(), ABD_R, "abd_r", HOLD);
    expect(s.flow.repsOpen("abd_r")).toBe(true);
    expect(s.start("knee_r", KNEE_R)).toBe("place_again");
    // Still facing the camera: not placed for the knee, reps shut, frozen to reposition.
    const r = s.frames(front(), KNEE_R, "knee_r", HOLD);
    expect(r.assessment.issue?.id).toMatch(/turn_side|face|side/);
    expect(s.flow.repsOpen("knee_r")).toBe(false);
    expect(s.flow.freeze()).toBe("reposition");
    expect(s.flow.voiceStage()).toBe("positioning");
    // Turned side on and seated: placed, reps open.
    s.frames(seatedKnee(), KNEE_R, "knee_r", HOLD);
    expect(s.flow.repsOpen("knee_r")).toBe(true);
    expect(s.flow.voiceStage()).toBe("exercise");
  });

  it("right then left arm out, same set-up: the placement is kept, checked on the first frame", () => {
    const s = session();
    s.flow.setPhase("running");
    s.start("abd_r", ABD_R);
    s.frames(front(), ABD_R, "abd_r", HOLD);
    expect(s.start("abd_l", ABD_L)).toBe("kept");
    expect(s.flow.repsOpen("abd_l")).toBe(false); // not checked on a frame yet
    s.frames(front(), ABD_L, "abd_l", 33);
    expect(s.flow.repsOpen("abd_l")).toBe(true);
  });

  it("knee, then sit to stand: reps are shut from the first frame, whatever the rep machine reads", () => {
    const s = session();
    s.flow.setPhase("running");
    s.start("knee_r", KNEE_R);
    s.frames(seatedKnee(), KNEE_R, "knee_r", HOLD);
    expect(s.flow.repsOpen("knee_r")).toBe(true);
    s.start("sts", STS);
    // Before any frame of sit to stand (seated reads "lifting" there), the gate is already shut.
    expect(s.flow.repsOpen("sts")).toBe(false);
  });

  it("sit to stand with the patient standing: asked to sit, and can then be placed", () => {
    const s = session();
    s.flow.setPhase("running");
    s.start("sts", STS);
    const r = s.frames(place(standingSide(), 0.9, 640, 400), STS, "sts", HOLD);
    expect(r.assessment.issue?.id).toBe("sit_down");
    expect(s.flow.repsOpen("sts")).toBe(false);
    s.frames(place(seatedSide(90), 0.6, 560, 470), STS, "sts", HOLD);
    expect(s.flow.repsOpen("sts")).toBe(true);
  });

  it("hands out of the top mid-rep: frozen to reposition until placed again, then cleared", () => {
    const s = session();
    s.flow.setPhase("running");
    s.start("abd_r", ABD_R);
    s.frames(front(), ABD_R, "abd_r", HOLD);
    expect(s.flow.handsCut()).toBe(true);
    expect(s.flow.handsCut()).toBe(false); // once
    expect(s.flow.freeze()).toBe("reposition");
    expect(s.flow.placement.handsCut).toBe(true);
    // Too close for raised arms: no longer tolerated, stays unplaced.
    s.frames(place(standingFront(), 1.15, 640, 400), ABD_R, "abd_r", HOLD);
    expect(s.flow.placement.locked).toBe(false);
    // Back with room: placed, the flag cleared, reps open.
    s.frames(front(), ABD_R, "abd_r", HOLD);
    expect(s.flow.placement.handsCut).toBe(false);
    expect(s.flow.repsOpen("abd_r")).toBe(true);
  });

  it("hands cut before the session runs changes nothing", () => {
    const s = session();
    s.flow.setPhase("placing");
    expect(s.flow.handsCut()).toBe(false);
  });

  it("walking away mid-set: frozen as away; back says so and may welcome back", () => {
    const s = session();
    s.flow.setPhase("running");
    s.start("abd_r", ABD_R);
    s.frames(front(), ABD_R, "abd_r", HOLD);
    expect(s.flow.seen(false)).toBe("left");
    expect(s.flow.freeze()).toBe("away");
    expect(s.flow.voiceStage()).toBe("away");
    expect(s.flow.repsOpen("abd_r")).toBe(false);
    expect(s.flow.seen(true)).toBe("back");
    expect(s.flow.mayWelcomeBack()).toBe(true);
    expect(s.flow.repsOpen("abd_r")).toBe(true);
  });

  it("End while saving: silent but for goodbye, no watching, no welcome back, and nothing revives it", () => {
    const s = session();
    s.flow.setPhase("running");
    s.start("sts", STS);
    s.flow.end("End pressed");
    expect(s.flow.voiceStage()).toBe("done");
    expect(s.flow.watchesAway()).toBe(false);
    expect(s.flow.freeze()).toBeNull();
    s.flow.seen(false);
    s.flow.seen(true);
    expect(s.flow.mayWelcomeBack()).toBe(false);
    s.flow.setPhase("running");
    s.flow.setPhase("paused");
    expect(s.flow.phase).toBe("ending");
    expect(s.flow.handsCut()).toBe(false);
    s.flow.finish("saved");
    expect(s.flow.phase).toBe("done");
    expect(s.flow.repsOpen("sts")).toBe(false);
  });

  it("paused: the voice is paused and nothing freezes or watches", () => {
    const s = session();
    s.flow.setPhase("running");
    s.flow.setPhase("paused");
    expect(s.flow.voiceStage()).toBe("paused");
    expect(s.flow.watchesAway()).toBe(false);
    s.flow.setPhase("running");
    expect(s.flow.watchesAway()).toBe(true);
  });

  it("a restart forgets everything", () => {
    const s = session();
    s.flow.setPhase("running");
    s.start("abd_r", ABD_R);
    s.frames(front(), ABD_R, "abd_r", HOLD);
    s.flow.end("x");
    s.flow.reset();
    expect(s.flow.phase).toBe("idle");
    expect(s.flow.placement).toMatchObject({ locked: false, family: null, checkedFor: null, handsCut: false });
  });
});

describe("the camera starting while placing (v0.53.1, run A-27B2B914)", () => {
  it("keeps the phase, so the voice stays in positioning and placement lines are said", () => {
    const f = new SessionFlow();
    f.setPhase("greeting");
    f.setPhase("placing");
    f.cameraStarted();
    expect(f.phase).toBe("placing");
    expect(f.voiceStage()).toBe("positioning");
    expect(f.placement.locked).toBe(false);
  });
});
