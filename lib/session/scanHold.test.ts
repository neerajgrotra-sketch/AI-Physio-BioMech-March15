import { describe, expect, it } from "vitest";
import { MAX_STILL_RESTARTS, REST_FIRST_ARM_LINE, REST_FIRST_LINE, RestFirst, STILL_DEG, ScanStill, restFirstApplies, restFirstLine, restNeedsMove, restRecentMs } from "@/lib/session/scanHold";
import { buildPrescription } from "@/lib/sessions/buildSessionPrescription";
import { replay } from "@/lib/testing/replay";
import { frameFromPixels, seatedSide } from "@/lib/testing/poses";

describe("ScanStill", () => {
  it("a still leg never restarts the scan", () => {
    const s = new ScanStill();
    s.reset();
    for (const v of [92, 95, 90, 99, 94, 91]) expect(s.add(v)).toBe(false);
  });
  it("straightening the knee during the scan restarts it, at most twice", () => {
    const s = new ScanStill();
    s.reset();
    expect(s.add(90)).toBe(false);
    expect(s.add(90 + STILL_DEG + 5)).toBe(true);
    s.start();
    expect(s.add(90)).toBe(false);
    expect(s.add(150)).toBe(true);
    s.start();
    expect(s.add(90)).toBe(false);
    expect(s.add(150)).toBe(false); // restarts used up: the scan is taken as it is
    expect(s.restartCount).toBe(MAX_STILL_RESTARTS);
  });
  it("null readings are ignored", () => {
    const s = new ScanStill();
    s.reset();
    expect(s.add(null)).toBe(false);
    expect(s.add(90)).toBe(false);
  });
});

describe("RestFirst", () => {
  it("knee and curl metrics, each with its own words", () => {
    expect(restFirstApplies("rightKneeExtensionDeg")).toBe(true);
    expect(restFirstApplies("bilateralKneeExtensionDeg")).toBe(true);
    expect(restFirstApplies("rightArmElevationDeg")).toBe(false);
    expect(restFirstApplies("rightElbowFlexionDeg")).toBe(true);
    expect(restFirstApplies("bilateralElbowFlexionDeg")).toBe(true);
    expect(restFirstLine("leftElbowFlexionDeg")).toBe(REST_FIRST_ARM_LINE);
    expect(restFirstLine("rightKneeExtensionDeg")).toBe(REST_FIRST_LINE);
    expect(restFirstApplies("sitToStand")).toBe(false);
  });
  it("a leg straight when the reps open waits until it is seen bent", () => {
    const r = new RestFirst();
    expect(r.update(0, true, 160, 105, true)).toBe(true); // held (the scan)
    expect(r.update(100, false, 160, 105, true)).toBe(true); // open, but the leg is up
    expect(r.waitingMs(3100)).toBe(3000);
    expect(r.update(200, false, 95, 105, true)).toBe(false); // seen bent
    expect(r.update(300, false, 160, 105, true)).toBe(false); // now a lift is a rep
    expect(r.waitingMs(400)).toBeNull();
  });
  it("v0.167.1: an arm resting bent on the lap waits, and isn't moving (Test 001)", () => {
    const r = new RestFirst();
    let t = 0;
    for (; t < 1000; t += 33) r.update(t, true, 70 + (t % 3), 40, true, restRecentMs("rightElbowFlexionDeg")); // held, on the lap
    for (; t < 16000; t += 33) expect(r.update(t, false, 70 + (t % 3), 40, true, restRecentMs("rightElbowFlexionDeg"))).toBe(true);
    expect(r.moving()).toBe(false); // so the stall watch doesn't let the hold go
    expect([restNeedsMove("rightElbowFlexionDeg"), restNeedsMove("rightKneeExtensionDeg")]).toEqual([true, false]);
    for (; t < 17000; t += 33) r.update(t, false, 70 + 40 * Math.sin((t - 16000) / 160), 40, true);
    expect(r.moving()).toBe(true);
    expect(r.update(t, false, 20, 40, true)).toBe(false); // hanging: a curl now counts
  });
  it("v0.167.1: a curl's rest seen up to 5 s before the words end still counts (A-0CE95CA1-1)", () => {
    const arm = restRecentMs("rightElbowFlexionDeg"), knee = restRecentMs("rightKneeExtensionDeg");
    expect([arm, knee]).toEqual([5000, 1200]);
    const a = new RestFirst(), k = new RestFirst();
    a.update(0, true, 30, 40, true, arm); a.update(1000, true, 110, 40, true, arm);
    expect(a.update(2000, false, 115, 40, true, arm)).toBe(false);
    k.update(0, true, 95, 105, true, knee); k.update(1000, true, 160, 105, true, knee);
    expect(k.update(2000, false, 160, 105, true, knee)).toBe(true);
  });
  it("held again (a freeze) asks for rest again", () => {
    const r = new RestFirst();
    r.update(0, false, 90, 105, true);
    expect(r.update(10, true, 90, 105, true)).toBe(true);
    expect(r.update(1500, true, 170, 105, true)).toBe(true);
    expect(r.update(1600, false, 170, 105, true)).toBe(true);
  });
  it("v0.109.1: a lift started from rest just before the reps opened needn't rest first", () => {
    const r = new RestFirst();
    r.update(0, true, 90, 105, true);
    r.update(1000, true, 100, 105, true);
    r.update(1400, true, 150, 105, true);
    expect(r.update(1500, false, 160, 105, true)).toBe(false);
  });
});

describe("knee reps and the scan (run A-C6F01AAD)", () => {
  const p = () => {
    const pr = buildPrescription("knee_extension_right", "knee_extension_right", 3, 3000, {}, 90, 0, 30, null, null);
    if (!pr) throw new Error("no prescription");
    return pr;
  };
  const frames = (kneeAt: (t: number) => number, ms: number) => {
    const out = [];
    for (let t = 0; t < ms; t += 33) out.push(frameFromPixels(seatedSide(kneeAt(t), 90), 1280, 720, { timestamp: t }));
    return out;
  };

  it("a knee straightened while the reps are held for the scan, and held there, never counts", () => {
    // Placed at 0, scanning (rep hold) until 3 s; the leg goes up at 1 s and stays up to 8 s.
    const r = replay(p(), frames((t) => (t > 1000 && t < 8000 ? 170 : 90), 10000), { repHold: (i) => i * 33 < 3000 });
    expect(r.repCount).toBe(0);
  });
  it("once seen at rest after the scan, a lift counts", () => {
    const r = replay(p(), frames((t) => (t > 4000 && t < 8500 ? 170 : 90), 10000), { repHold: (i) => i * 33 < 3000 });
    expect(r.repCount).toBe(1);
  });
});
