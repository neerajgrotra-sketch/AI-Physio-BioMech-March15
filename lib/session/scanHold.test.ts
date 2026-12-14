import { describe, expect, it } from "vitest";
import { MAX_STILL_RESTARTS, RestFirst, STILL_DEG, ScanStill, restFirstApplies } from "@/lib/session/scanHold";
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
  it("only knee metrics", () => {
    expect(restFirstApplies("rightKneeExtensionDeg")).toBe(true);
    expect(restFirstApplies("bilateralKneeExtensionDeg")).toBe(true);
    expect(restFirstApplies("rightArmElevationDeg")).toBe(false);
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
