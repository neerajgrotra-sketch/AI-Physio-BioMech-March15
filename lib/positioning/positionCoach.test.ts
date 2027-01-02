import { describe, expect, it } from "vitest";
import {
  assessPosition, positionSetupFor, PositionTracker, silhouetteFor,
  LOCK_STILL_MS, ISSUE_SETTLE_MS, UNLOCK_AFTER_MS, FACING_ISSUES, turnOf, type PositionAssessment,
} from "@/lib/positioning/positionCoach";
import { buildPrescription } from "@/lib/sessions/buildSessionPrescription";
import { frameFromPixels, place, seatedFront, seatedSide, standingFront, standingSide, type PixelBody } from "@/lib/testing/poses";
import { extractMovementFeatures } from "@/lib/biomechanics/extractMovementFeatures";

const W = 1280, H = 720;
const setupOf = (slug: string, start = 0, norm = 160, min = 110) =>
  positionSetupFor(buildPrescription(slug, slug, 3, 2000, {}, start, norm, min, null, null)!);

const ABD_R = setupOf("shoulder_abduction_right", 0, 150, 100);
const ABD_BOTH = setupOf("shoulder_abduction_bilateral", 0, 150, 100);
const FLEX_R = setupOf("shoulder_flexion_right");
const KNEE_R = setupOf("knee_extension_right", 90, 0, 30);
const STS = setupOf("sit_to_stand", 90, 160, 80);

const at = (body: PixelBody, opts: Parameters<typeof frameFromPixels>[3] = {}) => frameFromPixels(body, W, H, opts);

// Bodies placed so the movement fits: arms-up exercises need the
// shoulders low enough that a raised arm stays in frame.
const goodFront = () => place(standingFront(), 0.62, 640, 470);
const goodSide = () => place(standingSide(), 0.7, 640, 480);
const goodSeatedSide = () => place(seatedSide(90), 0.7, 560, 430);

describe("what each exercise asks for", () => {
  it("uses the camera side the measurement needs", () => {
    expect(ABD_R).toMatchObject({ view: "front", reach: "arm_up_side" });
    expect(FLEX_R).toMatchObject({ view: "side", side: "right", reach: "arm_up_forward" });
    expect(KNEE_R).toMatchObject({ view: "side", posture: "seated", reach: "leg_forward" });
    expect(STS).toMatchObject({ view: "side", posture: "seated", coverage: "full_body", reach: "stand_up" });
    expect(silhouetteFor(ABD_R)).toBe("front_upper");
    // v0.97.0 (the owner: only what the exercise needs): standing arm exercises need the upper body, not the feet.
    const [st, nm, mn] = [0, 150, 100];
    const standingAbd = positionSetupFor(buildPrescription("shoulder_abduction_right", "x", 3, 2000, {}, st, nm, mn, null, null, { patientPosition: "standing" })!);
    expect(standingAbd.coverage).toBe("upper_body");
    expect(standingAbd.reachDeg).toBe(115);
    const seatedAbd = positionSetupFor(buildPrescription("shoulder_abduction_right", "x", 3, 2000, {}, st, nm, mn, null, null, { patientPosition: "seated" })!);
    expect(seatedAbd.coverage).toBe("upper_body");
    // v0.41.0: a Library capture needs the whole body, seated too, so the posture is seen, not guessed.
    const captureSeated = positionSetupFor({ ...buildPrescription("shoulder_abduction_right", "x", 3, 2000, {}, st, nm, mn, null, null, { patientPosition: "seated" })!, wholeBody: true });
    expect(captureSeated.coverage).toBe("full_body");
    expect(captureSeated.posture).toBe("seated");
    expect(silhouetteFor(captureSeated)).toBe("front_seated");
    expect(silhouetteFor(KNEE_R)).toBe("side_seated");
  });
});

describe("assessPosition", () => {
  it("nobody there", () => {
    expect(assessPosition(null, ABD_R).issue?.id).toBe("no_person");
  });

  it("v0.114.0 (run A-880C2AA6): facing the camera but turned 30-45° is not placed; tolerated once placed", () => {
    const body = goodFront();
    const span = Math.abs(body.left_shoulder!.x - body.right_shoulder!.x);
    const midX = (body.left_shoulder!.x + body.right_shoulder!.x) / 2;
    // The nose a third of a shoulder width off the middle (that run: 0.29-0.39); facing runs stay under 0.15.
    const turned = { ...body, nose: { ...body.nose!, x: midX + span * 0.35 } };
    const a = assessPosition(at(turned), ABD_R);
    expect(a.issue?.id).toBe("turned_away");
    expect(a.issue?.say).toMatch(/face the camera straight on/);
    expect(a.issue?.soft).toBe(true);
    expect(FACING_ISSUES.has("turned_away")).toBe(true);
    const slight = { ...body, nose: { ...body.nose!, x: midX + span * 0.12 } };
    expect(assessPosition(at(slight), ABD_R).issue).toBeNull();
    expect(turnOf(at(turned).landmarks as any, W / H)).toBeCloseTo(0.35, 2);
    // Side on, the nose is always off the shoulders' middle: never "turned".
    expect(assessPosition(at(goodSide()), FLEX_R).issue?.id).not.toBe("turned_away");
    // Once placed the tracker tolerates it (an arm lift turns the head a little).
    const tr = new PositionTracker();
    let t = 0;
    for (; t < LOCK_STILL_MS + ISSUE_SETTLE_MS + 500; t += 33) tr.update(assessPosition(at(body), ABD_R), t);
    expect(tr.isLocked()).toBe(true);
    for (const end = t + UNLOCK_AFTER_MS + 1000; t < end; t += 33) tr.update(assessPosition(at(turned), ABD_R), t);
    expect(tr.isLocked()).toBe(true);
  });

  it("well placed for an arm-out raise", () => {
    const a = assessPosition(at(goodFront()), ABD_R);
    expect(a.issue).toBeNull();
    expect(a.ok).toBe(true);
  });

  it("asks a side-on patient to face the screen for arm-out raises", () => {
    expect(assessPosition(at(goodSide()), ABD_R).issue?.id).toBe("face_front");
  });

  it("asks a front-facing patient to turn side-on for forward raises", () => {
    const a = assessPosition(at(goodFront()), FLEX_R);
    expect(a.issue?.id).toBe("turn_side");
    expect(a.issue?.say).toContain("right side");
  });

  it("notices the wrong side is toward the camera", () => {
    const b = goodSide();
    const scores = { right_shoulder: 0.55, right_elbow: 0.55, right_hip: 0.55, right_knee: 0.55, left_shoulder: 0.99, left_elbow: 0.99, left_hip: 0.99, left_knee: 0.99 };
    expect(assessPosition(at(b, { scores }), FLEX_R).issue?.id).toBe("wrong_side");
  });

  it("well placed side-on for a forward raise", () => {
    expect(assessPosition(at(goodSide()), FLEX_R).issue).toBeNull();
  });

  it("too close: arms would leave the top of the frame", () => {
    const a = assessPosition(at(place(standingFront(), 1.15, 640, 400)), ABD_R);
    expect(["too_close", "tilt_up"]).toContain(a.issue?.id);
    expect(a.issue?.say).toMatch(/arms/);
  });

  it("too far", () => {
    expect(assessPosition(at(place(standingFront(), 0.3, 640, 450)), ABD_R).issue?.id).toBe("too_far");
  });

  it("off to one side: says which way in the patient's terms, arrow on screen", () => {
    // v0.97.0: off centre alone is fine; only when the arm would leave the picture.
    expect(assessPosition(at(place(standingFront(), 0.62, 330, 470)), ABD_R, { mirrored: true }).issue?.id ?? "").not.toMatch(/^move_/);
    // Body at image-left in the raw camera = the patient's right; they step to their left.
    const a = assessPosition(at(place(standingFront(), 0.62, 200, 470)), ABD_R, { mirrored: true });
    expect(a.issue?.id).toBe("move_left");
    expect(a.issue?.say).toBe("Take a small step to your left.");
    expect(a.issue?.arrow).toBe("left"); // in a mirrored preview your left is screen-left
    const b = assessPosition(at(place(standingFront(), 0.62, 200, 470)), ABD_R, { mirrored: false });
    expect(b.issue?.arrow).toBe("right"); // rear camera, not mirrored
  });

  it("both arms out need room on both sides", () => {
    expect(assessPosition(at(goodFront()), ABD_BOTH).issue).toBeNull();
    // Near the right edge of the camera image: the left arm would leave the frame.
    const a = assessPosition(at(place(standingFront(), 0.62, 1050, 470)), ABD_BOTH);
    expect(a.issue?.id).toBe("move_right");
  });

  it("knees: needs the feet; asks to tilt down when they are cut off", () => {
    const b = goodSeatedSide();
    expect(assessPosition(at(b), KNEE_R).issue).toBeNull();
    const cut = assessPosition(at(b, { scores: { left_ankle: 0.1, right_ankle: 0.1 } }), KNEE_R);
    expect(cut.issue?.id).toBe("tilt_down");
  });

  it("sit to stand: standing patient is asked to sit; seated needs room to stand", () => {
    expect(assessPosition(at(goodSide()), STS).issue?.id).toBe("sit_down");
    expect(assessPosition(at(place(seatedSide(90), 0.6, 560, 470)), STS).issue).toBeNull();
    const headAtTop = assessPosition(at(place(seatedSide(90), 0.6, 560, 260)), STS);
    expect(headAtTop.issue?.id).toBe("tilt_up");
  });
});

describe("PositionTracker", () => {
  const ok = (cx = 0.5): PositionAssessment => ({ ok: true, issue: null, body: { cx, top: 0.1, bottom: 0.9 } });
  const bad = (id: string): PositionAssessment => ({ ok: false, body: null, issue: { id, say: id, retry: id, arrow: null } });

  it("holds still, then locks in", () => {
    const t = new PositionTracker();
    expect(t.update(ok(), 0).state).toBe("hold_still");
    expect(t.update(ok(), LOCK_STILL_MS - 10).state).toBe("hold_still");
    expect(t.update(ok(), LOCK_STILL_MS).state).toBe("locked");
  });

  it("moving resets the hold", () => {
    const t = new PositionTracker();
    t.update(ok(0.5), 0);
    // v0.97.0: moved by more than a fifth of the body's height (jitter within it doesn't restart the hold).
    expect(t.update(ok(0.55), 500).state).toBe("hold_still");
    t.update(ok(0.75), 1000); // moved
    expect(t.update(ok(0.75), LOCK_STILL_MS).state).toBe("hold_still");
    expect(t.update(ok(0.75), 1000 + LOCK_STILL_MS).state).toBe("locked");
  });

  it("does not flicker between instructions", () => {
    const t = new PositionTracker();
    expect(t.update(bad("too_far"), 0).issue?.id).toBe("too_far");
    expect(t.update(bad("move_left"), 100).issue?.id).toBe("too_far");
    expect(t.update(bad("move_left"), 100 + ISSUE_SETTLE_MS).issue?.id).toBe("move_left");
  });

  it("once locked, a brief problem is ignored; a lasting one unlocks", () => {
    const t = new PositionTracker();
    t.update(ok(), 0);
    t.update(ok(), LOCK_STILL_MS);
    expect(t.update(bad("too_close"), 2000).state).toBe("locked");
    expect(t.update(ok(), 2500).state).toBe("locked");
    t.update(bad("too_close"), 3000);
    expect(t.update(bad("too_close"), 3000 + UNLOCK_AFTER_MS).state).toBe("adjusting");
  });

  it("once locked, drifting off centre or a little further away never interrupts", () => {
    const t = new PositionTracker();
    t.update(ok(), 0);
    t.update(ok(), LOCK_STILL_MS + 10);
    expect(t.isLocked()).toBe(true);
    for (let ms = 2000; ms < 20000; ms += 500) {
      expect(t.update(bad(ms % 1000 ? "move_left" : "too_far"), ms).state).toBe("locked");
    }
  });

  it("once locked, stepping out of view for under 3 s is forgiven", () => {
    const t = new PositionTracker();
    t.update(ok(), 0);
    t.update(ok(), LOCK_STILL_MS + 10);
    expect(t.update(bad("no_person"), 3000).state).toBe("locked");
    expect(t.update(bad("no_person"), 5500).state).toBe("locked");
    expect(t.update(ok(), 5600).state).toBe("locked");
  });
});

describe("arm forward with camera_position either / front", () => {
  const withCam = (camera: string) =>
    positionSetupFor(buildPrescription("shoulder_flexion_right", "x", 3, 2000, {}, 0, 160, 110, null, null, { cameraPosition: camera, patientPosition: "either" })!);
  const EITHER = withCam("either");
  const FRONT = withCam("front");

  it("asks for the view the physio chose, front outline first", () => {
    expect(EITHER).toMatchObject({ view: "either", reach: "arm_up_forward", posture: "either" });
    expect(FRONT.view).toBe("front");
    expect(withCam("side").view).toBe("side");
    expect(silhouetteFor(EITHER)).toBe("front_upper");
  });

  it("either: facing the screen is fine", () => {
    expect(assessPosition(at(goodFront()), EITHER, { mirrored: false }).ok).toBe(true);
  });

  it("either: side on is fine too", () => {
    expect(assessPosition(at(goodSide()), EITHER, { mirrored: false }).ok).toBe(true);
  });

  it("either: half turned is not", () => {
    const b = goodFront();
    // Squeeze the shoulders together: about 45° turned.
    const mx = (b.left_shoulder!.x + b.right_shoulder!.x) / 2;
    b.left_shoulder = { x: mx + 30, y: b.left_shoulder!.y };
    b.right_shoulder = { x: mx - 30, y: b.right_shoulder!.y };
    expect(assessPosition(at(b), EITHER, { mirrored: false }).issue?.id).toBe("face_front");
  });

  it("front: side on is told to face the screen", () => {
    expect(assessPosition(at(goodSide()), FRONT, { mirrored: false }).issue?.id).toBe("face_front");
  });

  it("facing the camera needs no room to the side for the forward arm", () => {
    // Near the right edge of the frame, but body inside: fine facing front.
    const b = place(standingFront(), 0.62, 640 + 300, 470);
    const a = assessPosition(at(b), FRONT, { mirrored: false });
    expect(a.issue?.id ?? "ok").not.toBe("too_close_wide");
  });

  it("the default (no setting) is still side on", () => {
    expect(FLEX_R.view).toBe("side");
  });
});

describe("v0.22.1: one placement for the protocol, fewer interruptions", () => {
  it("planSetup takes the largest coverage and keeps room for standing up", async () => {
    const { planSetup } = await import("./positionCoach");
    const arm = { view: "front", side: "right", posture: "seated", coverage: "upper_body", reach: "arm_up_side" } as const;
    const sts = { view: "side", side: "center", posture: "seated", coverage: "full_body", reach: "stand_up" } as const;
    const s = planSetup({ ...arm }, [{ ...arm }, { ...sts }]);
    expect(s.coverage).toBe("full_body");
    expect(s.room).toContain("stand_up");
    expect(s.forLater).toBe(true);
    expect(planSetup({ ...sts }, [{ ...arm }, { ...sts }]).forLater).toBe(false);
  });
});

describe("v0.115.0 (run A-880C2AA6): a station done facing the camera", () => {
  it("an 'either' exercise at a station whose other exercises face the camera is done facing it", async () => {
    const { planSetup } = await import("./positionCoach");
    const flex = { view: "either", side: "left", posture: "seated", coverage: "upper_body", reach: "arm_up_forward" } as const;
    const abd = { view: "front", side: "left", posture: "seated", coverage: "upper_body", reach: "arm_up_side" } as const;
    const knee = { view: "side", side: "left", posture: "seated", coverage: "torso_and_hips", reach: "leg_forward" } as const;
    expect(planSetup({ ...flex }, [{ ...flex }, { ...abd }]).view).toBe("front");
    expect(planSetup({ ...flex }, [{ ...flex }]).view).toBe("either");
    expect(planSetup({ ...flex }, [{ ...flex }, { ...abd }, { ...knee }]).view).toBe("either");
    expect(planSetup({ ...knee }, [{ ...flex }, { ...abd }, { ...knee }]).view).toBe("side");
  });
});

describe("v0.22.1: a straightened knee is not standing", () => {
  it("Both Legs Straight: legs out straight while seated doesn't ask to sit down", () => {
    const a = assessPosition(at(place(seatedSide(175, 175), 0.7, 560, 430)), { ...KNEE_R, side: "both" });
    expect(a.issue?.id).not.toBe("sit_down");
  });
});

describe("v0.36.2: placed patients aren't stopped mid-exercise (run A-51BBDC07)", () => {
  it("no room for the arms fully overhead is asked for while placing, but is soft once placed", () => {
    const a = assessPosition(at(place(standingFront(), 1.15, 640, 400)), ABD_R);
    expect(["too_close", "tilt_up"]).toContain(a.issue?.id);
    expect(a.issue?.soft).toBe(true);
  });
  it("with either view, a turn read mid-rep is soft", () => {
    const EITHER = positionSetupFor(buildPrescription("shoulder_flexion_right", "x", 3, 2000, {}, 0, 160, 110, null, null, { cameraPosition: "either", patientPosition: "either" })!);
    const b = goodFront();
    const mx = (b.left_shoulder!.x + b.right_shoulder!.x) / 2;
    b.left_shoulder = { x: mx + 30, y: b.left_shoulder!.y };
    b.right_shoulder = { x: mx - 30, y: b.right_shoulder!.y };
    const a = assessPosition(at(b), EITHER, { mirrored: false });
    expect(a.ok).toBe(false);
    expect(a.issue?.soft).toBe(true);
    // a soft issue never unlocks a placed patient
    const t = new PositionTracker();
    const good = assessPosition(at(goodFront()), EITHER, { mirrored: false });
    t.update(good, 0); t.update(good, LOCK_STILL_MS);
    expect(t.update(a, 2000).state).toBe("locked");
    expect(t.update(a, 2000 + UNLOCK_AFTER_MS + 500).state).toBe("locked");
  });
  it("a side-only exercise (knees) still asks to turn when turned the wrong way", () => {
    const a = assessPosition(at(goodFront()), KNEE_R, { mirrored: false });
    expect(a.issue?.soft).toBeFalsy();
  });
});

// v0.42.3 (the owner: "it can enforce the requirement"): a whole-body set-up that needs one posture locks only once the
// camera has really read it; legs it can't read never pass as seated.
describe("the required posture must be seen", () => {
  const CAPTURE_SEATED = { view: "front", side: "center", posture: "seated", coverage: "full_body", reach: "arm_up_side" } as const;
  const blend = (k: number): PixelBody => {
    const a = seatedFront(), b = standingFront();
    const out = {} as PixelBody;
    for (const key of Object.keys(a) as (keyof PixelBody)[]) {
      const p = a[key], q = b[key];
      out[key] = q && p ? { x: p.x + (q.x - p.x) * k, y: p.y + (q.y - p.y) * k } : p;
    }
    return out;
  };
  it("seated and readable passes", () => {
    const f = at(place(seatedFront(), 0.62, 640, 450));
    expect(extractMovementFeatures(f).posture).toBe("seated");
    expect(assessPosition(f, CAPTURE_SEATED, { mirrored: true }).issue).toBeNull();
  });
  it("legs it can't read ask for the legs and feet, softly", () => {
    const f = at(place(blend(0.5), 0.62, 640, 450));
    expect(extractMovementFeatures(f).posture).toBe("unknown");
    const r = assessPosition(f, CAPTURE_SEATED, { mirrored: true });
    expect(r.issue?.id).toBe("posture_unseen");
    expect(r.issue?.soft).toBe(true);
    expect(r.issue?.say).toMatch(/can't tell yet that you're sitting/);
  });
  it("a set-up that allows either posture doesn't ask", () => {
    const f = at(place(blend(0.5), 0.62, 640, 450));
    expect(assessPosition(f, { ...CAPTURE_SEATED, posture: "either" }, { mirrored: true }).issue?.id).not.toBe("posture_unseen");
  });
});

describe("v0.45.1: hands out of the top of the picture (run A-F5D18BAB)", () => {
  it("once the hands were cut off in a rep, room for the raised arms is no longer soft", () => {
    const f = at(place(standingFront(), 1.15, 640, 400));
    const a = assessPosition(f, ABD_R, { handsCut: true });
    expect(["too_close", "tilt_up"]).toContain(a.issue?.id);
    expect(a.issue?.soft).toBe(false);
    expect(a.issue?.say).toMatch(/hands are going out of the top/);
  });
  it("a well-placed patient is still fine; knees ignore it", () => {
    expect(assessPosition(at(goodFront()), ABD_R, { handsCut: true }).issue).toBeNull();
    expect(assessPosition(at(goodSeatedSide()), KNEE_R, { handsCut: true }).issue).toBeNull();
  });
});

describe("v0.45.1: sit to stand with the patient already standing (run A-F5D18BAB)", () => {
  it("no extra room above a standing head: the patient is asked to sit, not to move back again and again", () => {
    // A tall standing patient filling the picture (the extra room used to read "too close" at every place).
    for (const y of [360, 400, 440]) {
      const a = assessPosition(at(place(standingSide(), 0.9, 640, y)), STS);
      expect(a.issue?.id, `y ${y}`).toBe("sit_down");
    }
  });
});

describe("v0.62.1: seated torso and hips needs the hips, not the feet (run A-C6F01AAD)", () => {
  const noFeet = (b: PixelBody) => { const { left_ankle, right_ankle, ...rest } = b; return rest; };
  const seatedBend = positionSetupFor(buildPrescription("standing_side_bend_left", "x", 3, 2000, {}, 0, 25, 15, null, null, { patientPosition: "seated" })!);

  it("a seated side bend (and the arms-out station it joins) is placed with the feet out of the picture", () => {
    expect(seatedBend).toMatchObject({ coverage: "torso_and_hips", reach: "arm_up_side" });
    const a = assessPosition(at(noFeet(seatedFront())), seatedBend);
    expect(a.issue?.id).not.toBe("tilt_down");
    expect(a.ok).toBe(true);
  });
  it("but the hips must be in the picture, with a little of the lap", () => {
    const low = place(seatedFront(), 1, 640, 640); // hips at the bottom edge
    const a = assessPosition(at(noFeet(low)), seatedBend);
    expect(a.issue?.id).toBe("tilt_down");
    expect(a.issue?.say).toContain("your hips");
  });
  it("knee exercises still need the feet", () => {
    expect(assessPosition(at(noFeet(goodSeatedSide())), KNEE_R).issue?.id).toBe("tilt_down");
  });
});

describe("v0.155.0: the wrong side, from the way the body points (the run on 2026-12-27)", () => {
  // Mirrored left to right, the same seated body points the other way: the knees and the nose say the other side is
  // toward the camera, even with every point seen equally well (that run's side scores were too close to tell).
  const flip = (b: PixelBody): PixelBody =>
    Object.fromEntries(Object.entries(b).map(([k, p]) => [k, p ? { ...p, x: W - p.x } : p])) as PixelBody;
  it("a seated patient with the other side to the camera is asked to turn round", () => {
    expect(assessPosition(at(goodSeatedSide()), KNEE_R).issue).toBeNull();
    const a = assessPosition(at(flip(goodSeatedSide())), KNEE_R);
    expect(a.issue?.id).toBe("wrong_side");
    expect(a.issue?.say).toContain("right side");
  });
  it("still asked once placed (the turn is not forgiven like a slight twist)", () => {
    expect(assessPosition(at(flip(goodSeatedSide())), KNEE_R, { placed: true }).issue?.id).toBe("wrong_side");
  });
});

// v0.159.0 (the owner: "arms need head to hips"): the whole-body setting asks an upper-body exercise for the head, hips
// and arms only; the legs' exercises still need the knees and feet, and the checklist on the camera follows.
import { bodyParts as bodyParts159, fullBodyPoints as fullBodyPoints159, positionSetupFor as positionSetupFor159, setFullBody as setFullBody159 } from "./positionCoach";
import { pretendPrescription as pretend159 } from "@/lib/testing/pretendPatient";
describe("v0.159.0: the whole body, by what the exercise uses", () => {
  it("upper-body exercises need head and hips (and the other arm facing), the rest knees and feet too", () => {
    expect(fullBodyPoints159("side", "upper_body")).toEqual(["head", "hips"]);
    expect(fullBodyPoints159("front", "upper_body")).toEqual(["head", "hips", "other_arm"]);
    expect(fullBodyPoints159("side", "torso_and_hips")).toContain("ankles");
  });
  it("with the setting on, a curl and an arm raise stay upper body; a knee exercise needs the feet", () => {
    setFullBody159(true);
    try {
      for (const slug of ["elbow_flexion_right", "shoulder_flexion_alternating", "shoulder_abduction_left"]) {
        const s = positionSetupFor159(pretend159(slug));
        expect(s.coverage).toBe("upper_body");
        expect(s.spec!.mustSee).not.toContain("ankles");
        expect(s.spec!.mustSee).not.toContain("knees");
        expect(s.spec!.mustSee).toContain("hips");
      }
      const knee = positionSetupFor159(pretend159("knee_extension_right"));
      expect(knee.coverage).toBe("full_body");
      expect(knee.spec!.mustSee).toContain("ankles");
    } finally { setFullBody159(false); }
  });
  it("the checklist on the camera lists no knees or feet for an arm exercise", () => {
    expect(bodyParts159(null, 0.5, 0.02, true, "upper_body").map((b) => b.label)).toEqual(["Head", "Hands", "Hips"]);
    expect(bodyParts159(null).map((b) => b.label)).toContain("Feet");
  });
});

describe("v0.173.0 (Test 006): facing at a front station, standing up first", () => {
  it("an either exercise at a station named front is done facing the camera; side on is not placed", async () => {
    const { planSetup } = await import("./positionCoach");
    // As in the session: the physio left the camera to the patient (either way).
    const both = { ...setupOf("shoulder_flexion_bilateral"), view: "either" as const };
    expect(planSetup(both, [both], "front#2").view).toBe("front");
    expect(planSetup(both, [both], "front").view).toBe("front");
    expect(planSetup(both, [both], "side:left").view).toBe("either");
    expect(planSetup(both, [both]).view).toBe("either");
    const side = place(seatedSide(90), 0.7, 560, 430);
    const a = assessPosition(at(side), planSetup(both, [both], "front#2"), { mirrored: true });
    expect(a.ok).toBe(false);
    expect(FACING_ISSUES.has(a.issue?.id ?? "")).toBe(true);
  });

  it("a standing exercise asks a seated patient to stand before any framing fix", () => {
    const knee = { ...setupOf("hip_flexion_left"), posture: "standing" as const, side: "center" as const };
    // Seated side on, the feet cut off at the bottom: stand up first, not "tilt the camera down".
    const a = assessPosition(at(place(seatedSide(90), 0.95, 560, 520)), knee, { mirrored: true });
    expect(a.issue?.id).toBe("stand_up");
  });
});

describe("v0.173.1 (Test 007): standing up in Sit to Stand", () => {
  it("standing is tolerated once placed (the movement), still asked before placing", () => {
    const standing = at(place(standingSide(), 0.5, 640, 420));
    const before = assessPosition(standing, STS, { mirrored: true });
    const after = assessPosition(standing, STS, { mirrored: true, placed: true });
    expect(before.issue?.id).toBe("sit_down");
    expect(before.issue?.soft).toBeFalsy();
    expect(after.issue?.id).toBe("sit_down");
    expect(after.issue?.soft).toBe(true);
  });
});
