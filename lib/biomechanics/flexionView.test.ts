// Front-view shoulder flexion: the arm raised toward the camera, worked out
// from the elbow's height and the learned arm length (flexionView.ts).
import { describe, expect, it } from "vitest";
import { extractMovementFeatures, UPPER_ARM_DOWN_DEG } from "@/lib/biomechanics/extractMovementFeatures";
import { smoothMovementFeatures } from "@/lib/biomechanics/smoothMovementFeatures";
import { elevationFromDrop, FlexionViewEstimator, MAX_SHARE_OF_TYPICAL, TYPICAL_ARM } from "@/lib/biomechanics/flexionView";
import { flexionFront, flexionSide, frameFromPixels, place, standingFront, type PixelBody } from "@/lib/testing/poses";
import { FeatureHistory } from "@/lib/pose/poseFrameHistory";

/** Runs bodies through extract -> smoothing -> estimator, as the loop does. */
function run(bodies: PixelBody[], w = 1280, h = 720) {
  const est = new FlexionViewEstimator();
  const hist = new FeatureHistory(5);
  return bodies.map((b, i) => {
    hist.push(extractMovementFeatures(frameFromPixels(b, w, h, { timestamp: i * 33 })));
    const f = smoothMovementFeatures(hist.getAll());
    est.apply(f);
    return { f, view: est.currentView() };
  });
}

const repeat = (b: PixelBody, n: number) => Array.from({ length: n }, () => b);

/** Rest for 2 s, then hold `deg` for 1 s; the reading at the end. */
function readAt(deg: number, opts: Parameters<typeof flexionFront>[1] = {}, w = 1280, h = 720) {
  const out = run([...repeat(flexionFront(3, opts), 60), ...repeat(flexionFront(deg, opts), 30)], w, h);
  return out[out.length - 1];
}

describe("elevationFromDrop", () => {
  it("is the angle whose cosine is drop / length", () => {
    expect(elevationFromDrop(1, 1)).toBe(0);
    expect(elevationFromDrop(0, 1)).toBe(90);
    expect(elevationFromDrop(-1, 1)).toBe(180);
    expect(elevationFromDrop(0.5, 1)).toBe(60);
    expect(elevationFromDrop(2, 1)).toBe(0); // clamped
  });
});

describe("facing the camera, an arm raised forward", () => {
  it("the old 2D angle could not see it (why front view used to be refused)", () => {
    const f = extractMovementFeatures(frameFromPixels(flexionFront(60)));
    expect(f.rightArmElevationDeg).toBeLessThan(5); // the arm only looks shorter
  });

  it("reads within 6° from 20° to 140°, standing", () => {
    for (const deg of [20, 45, 70, 90, 110, 125, 140]) {
      const r = readAt(deg);
      expect(r.view).toBe("front");
      expect(Math.abs(r.f.rightArmElevationDeg! - deg), `at ${deg}°`).toBeLessThanOrEqual(6);
    }
  });

  it("reads within 10° near overhead (160°, 175°)", () => {
    for (const deg of [160, 175]) {
      expect(Math.abs(readAt(deg).f.rightArmElevationDeg! - deg), `at ${deg}°`).toBeLessThanOrEqual(10);
    }
  });

  it("works seated too", () => {
    for (const deg of [45, 90, 120, 150]) {
      expect(Math.abs(readAt(deg, { seated: true }).f.rightArmElevationDeg! - deg), `at ${deg}°`).toBeLessThanOrEqual(8);
    }
  });

  it("an arm that also drifts 20° out to the side still reads its height", () => {
    for (const deg of [60, 110, 140]) {
      expect(Math.abs(readAt(deg, { outDeg: 20 }).f.rightArmElevationDeg! - deg), `at ${deg}°`).toBeLessThanOrEqual(7);
    }
  });

  it("the left arm, and both arms", () => {
    expect(Math.abs(readAt(110, { side: "left" }).f.leftArmElevationDeg! - 110)).toBeLessThanOrEqual(6);
    const both = readAt(120, { side: "both" }).f;
    expect(Math.abs(both.rightArmElevationDeg! - 120)).toBeLessThanOrEqual(6);
    expect(Math.abs(both.leftArmElevationDeg! - 120)).toBeLessThanOrEqual(6);
  });

  it("the resting arm stays near 0 (so the isolation check still works)", () => {
    const r = readAt(130);
    expect(r.f.leftArmElevationDeg!).toBeLessThan(15);
  });

  it("stepping closer to the camera mid-exercise changes nothing", () => {
    const near = (deg: number) => place(flexionFront(deg), 1.3, 640, 380);
    const out = run([...repeat(flexionFront(3), 60), ...repeat(near(3), 30), ...repeat(near(110), 30)]);
    expect(Math.abs(out[out.length - 1].f.rightArmElevationDeg! - 110)).toBeLessThanOrEqual(6);
  });

  it("works on a portrait (tablet, phone) camera", () => {
    const portrait = (deg: number) => place(flexionFront(deg), 0.9, 360, 640);
    const out = run([...repeat(portrait(3), 60), ...repeat(portrait(110), 30)], 720, 1280);
    expect(Math.abs(out[out.length - 1].f.rightArmElevationDeg! - 110)).toBeLessThanOrEqual(6);
  });

  it("reads straight away (a typical arm length until the patient's is learned)", () => {
    const out = run(repeat(flexionFront(3), 3));
    expect(out[2].f.rightArmElevationDeg).not.toBeNull();
  });

  it("a hand resting on the desk the whole time (arm never hangs): still reads, and roughly right", () => {
    // The owner's test: no angle for a minute because the arm never hung down.
    const desk = 35;
    const out = run([...repeat(flexionFront(desk, { seated: true }), 120), ...repeat(flexionFront(110, { seated: true }), 30)]);
    expect(out[119].f.rightArmElevationDeg).not.toBeNull();
    expect(Math.abs(out[out.length - 1].f.rightArmElevationDeg! - 110)).toBeLessThanOrEqual(15);
  });

  it("hips hidden behind a desk: keeps reading from the shoulder width", () => {
    const noHips = (deg: number) => {
      const b = flexionFront(deg, { seated: true });
      delete b.left_hip; delete b.right_hip; delete b.left_knee; delete b.right_knee; delete b.left_ankle; delete b.right_ankle;
      return b;
    };
    const out = run([...repeat(flexionFront(3, { seated: true }), 60), ...repeat(noHips(3), 20), ...repeat(noHips(110), 30)]);
    const last = out[out.length - 1];
    expect(last.view).toBe("front");
    expect(Math.abs(last.f.rightArmElevationDeg! - 110)).toBeLessThanOrEqual(8);
  });
});

describe("side on, the plain angle is kept", () => {
  it("reads the side-view angle unchanged", () => {
    const out = run([...repeat(flexionSide(5), 30), ...repeat(flexionSide(120), 30)]);
    const last = out[out.length - 1];
    expect(last.view).toBe("side");
    expect(Math.abs(last.f.rightArmElevationDeg! - 120)).toBeLessThanOrEqual(2);
  });

  it("switches view when the patient turns, and both views agree", () => {
    const out = run([...repeat(flexionFront(3), 60), ...repeat(flexionFront(100), 30), ...repeat(flexionSide(100), 30)]);
    expect(out[89].view).toBe("front");
    expect(out[119].view).toBe("side");
    expect(Math.abs(out[89].f.rightArmElevationDeg! - out[119].f.rightArmElevationDeg!)).toBeLessThanOrEqual(6);
  });
});

describe("with webcam-like tracking jitter", () => {
  // BlazePose landmarks wobble a few pixels from frame to frame.
  const jitter = (b: PixelBody, seed: number, px = 4): PixelBody => {
    let s = seed * 9301 + 49297;
    const rnd = () => ((s = (s * 9301 + 49297) % 233280) / 233280) * 2 - 1;
    const out: PixelBody = {};
    for (const [k, p] of Object.entries(b)) (out as any)[k] = { x: p!.x + rnd() * px, y: p!.y + rnd() * px };
    return out;
  };

  it("±4 px jitter: within 8° to 140°, 12° near overhead", () => {
    const rows: string[] = [];
    for (const deg of [30, 60, 90, 110, 140, 160]) {
      const bodies = [
        ...Array.from({ length: 90 }, (_, i) => jitter(flexionFront(3), i)),
        ...Array.from({ length: 45 }, (_, i) => jitter(flexionFront(deg), 1000 + i)),
      ];
      const out = run(bodies).slice(-30).map((o) => o.f.rightArmElevationDeg!);
      const worst = Math.max(...out.map((v) => Math.abs(v - deg)));
      rows.push(`${deg}°: worst ${worst.toFixed(1)}°`);
      expect(worst, `at ${deg}°`).toBeLessThanOrEqual(deg >= 150 ? 12 : 8);
    }
    console.log("front-view error with jitter: " + rows.join(", "));
  });
});

describe("a close laptop camera (strong perspective)", () => {
  const near = { camPx: 700 };
  it("after several raises, the resting arm still reads near 0", () => {
    const bodies: PixelBody[] = [];
    for (let rep = 0; rep < 3; rep++) {
      bodies.push(...repeat(flexionFront(3, near), 30));
      for (let d = 3; d <= 160; d += 4) bodies.push(flexionFront(d, near));
      bodies.push(...repeat(flexionFront(160, near), 30));
      for (let d = 160; d >= 3; d -= 4) bodies.push(flexionFront(d, near));
    }
    bodies.push(...repeat(flexionFront(3, near), 30));
    const out = run(bodies);
    expect(out[out.length - 1].f.rightArmElevationDeg!).toBeLessThan(10);
  });

  it("mid-range readings stay usable (within 12°) despite the perspective", () => {
    for (const deg of [60, 90, 120]) {
      const r = readAt(deg, near);
      expect(Math.abs(r.f.rightArmElevationDeg! - deg), `at ${deg}°`).toBeLessThanOrEqual(12);
    }
  });
});

describe("form facing the camera: forward or out to the side, straight or bent", () => {
  it("a forward raise reads as in front (plane near 0°)", () => {
    for (const deg of [70, 100, 120]) {
      const r = readAt(deg);
      expect(r.f.rightArmPlaneDeg!, `at ${deg}°`).toBeLessThan(25);
    }
  });

  it("drifting 20° outward is still a forward raise", () => {
    expect(readAt(100, { outDeg: 20 }).f.rightArmPlaneDeg!).toBeLessThan(40);
  });

  it("the same height raised out to the side (abduction) reads as sideways (plane near 90°)", () => {
    // standingFront raises the arm out in the image plane: a sideways raise.
    const side = (deg: number) => standingFront({ rightArmDeg: deg, leftArmDeg: 3 });
    const out = run([...repeat(side(3), 60), ...repeat(side(100), 30)]);
    const f = out[out.length - 1].f;
    expect(Math.abs(f.rightArmElevationDeg! - 100)).toBeLessThan(12); // the height alone can't tell...
    expect(f.rightArmPlaneDeg!).toBeGreaterThan(60);                  // ...but the plane can
  });

  it("a straight arm is not bent; a bent elbow (hand up, upper arm low) is", () => {
    expect(readAt(80).f.rightElbowBent).toBe(false);
    const bent = (deg: number) => {
      const b = flexionFront(deg);
      // Forearm pointing straight up from the elbow.
      b.right_wrist = { x: b.right_elbow!.x, y: b.right_elbow!.y - 120 };
      return b;
    };
    const out = run([...repeat(flexionFront(3), 60), ...repeat(bent(60), 30)]);
    expect(out[out.length - 1].f.rightElbowBent).toBe(true);
    expect(out[out.length - 1].f.rightArmElevationDeg!).toBeLessThan(75); // and the angle is still the upper arm's
  });
});

// v0.53.3 (run A-A07B36C4): seen too close at the start, the left arm was learned at 0.95 torso lengths; it is
// now never taken as longer than MAX_SHARE_OF_TYPICAL x the typical arm.
describe("an arm length learned from bad frames", () => {
  it("is capped, so a resting arm doesn't read as half raised", () => {
    const body = standingFront();
    // The elbow tracked far below where it is (as when too close): the seen upper arm looks very long.
    const le = body.left_elbow!, lw = body.left_wrist!;
    const bad = { ...body, left_elbow: { x: le.x, y: le.y + 160 }, left_wrist: { x: lw.x, y: lw.y + 160 } };
    const out = run([...repeat(bad, 60), ...repeat(body, 30)]);
    const est = new FlexionViewEstimator();
    const hist = new FeatureHistory(5);
    for (const [i, b] of [...repeat(bad, 60), ...repeat(body, 30)].entries()) {
      hist.push(extractMovementFeatures(frameFromPixels(b, 1280, 720, { timestamp: i * 33 })));
      est.apply(smoothMovementFeatures(hist.getAll()));
    }
    expect(est.armLength("left")).toBeLessThanOrEqual(MAX_SHARE_OF_TYPICAL * TYPICAL_ARM + 1e-9);
    expect(out[out.length - 1].f.leftArmElevationDeg!).toBeLessThan(40);
  });
});

// v0.53.3: abduction with the elbow down and the hand resting up by the chest is not a lift.
describe("abduction with the hand resting by the chest", () => {
  it("reads low, while a straight arm out to the side reads its angle", () => {
    const body = standingFront();
    const lSh = body.left_shoulder!;
    const rest = { ...body, left_elbow: { x: lSh.x + 10, y: lSh.y + 140 }, left_wrist: { x: lSh.x - 30, y: lSh.y + 20 } };
    const f = extractMovementFeatures(frameFromPixels(rest, 1280, 720, { timestamp: 0 }));
    expect(f.leftShoulderAbductionDeg!).toBeLessThan(UPPER_ARM_DOWN_DEG);
    const out = extractMovementFeatures(frameFromPixels(standingFront({ leftArmDeg: 95 }), 1280, 720, { timestamp: 0 }));
    expect(out.leftShoulderAbductionDeg!).toBeGreaterThan(90);
  });
});
