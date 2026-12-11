import { describe, expect, it } from "vitest";
import { agreementOf, checkDiff, cleanCheck, defaultJoint, signed, snapshotOf, summarise, toCsv, type StoredCheck } from "@/lib/review/angleChecks";

const NOW = 1_800_000_000_000;

describe("snapshotOf", () => {
  it("keeps every joint the exercise shows, with the counted one first offered", () => {
    const s = snapshotOf("shoulder_flexion_right", NOW,
      { rightArmElevationDeg: 91.26, leftArmElevationDeg: 12, rightElbowAngleDeg: 170 }, { right: { elbowDeg: 168.4 }, left: null },
      { counted: 91.26, view: "front", posture: "seated", phase: "holding" });
    expect(s.readings.map((r) => r.key)).toEqual(["right_shoulder", "left_shoulder", "right_elbow"]);
    expect(s.readings[0]).toMatchObject({ deg: 91.3, counted: true });
    expect(s.readings[2]).toMatchObject({ deg: 168.4, src: "3D" });
    expect(s.counted).toBe(91.3);
    expect(defaultJoint(s)).toBe("right_shoulder");
  });
  it("offers a seen joint when the counted one isn't seen", () => {
    const s = snapshotOf("shoulder_flexion_right", NOW, { leftArmElevationDeg: 12 }, null, { counted: null });
    expect(defaultJoint(s)).toBe("left_shoulder");
  });
});

describe("cleanCheck", () => {
  const ok = { slug: "knee_extension_left", takenAt: NOW - 1000, joint: "left_knee", instrument: "goniometer", instrumentDeg: 162,
    readings: [{ key: "left_knee", deg: 158.04, src: null }, { key: "bogus", deg: 1 }], counted: 158, view: "side", posture: "seated", phase: "holding",
    note: "  patient leaned  ", points: [[0.5, 0.4, 0.9]] };
  it("takes a good check and reads the app's number for the joint", () => {
    const c = cleanCheck(ok, NOW)!;
    expect(c).toMatchObject({ joint: "left_knee", label: "Left knee", appDeg: 158, instrumentDeg: 162, note: "patient leaned" });
    expect(c.readings.map((r) => r.key)).toEqual(["right_knee", "left_knee"]);
  });
  it("refuses a joint the exercise doesn't show, an unknown instrument, a missing reading or an old time", () => {
    expect(cleanCheck({ ...ok, joint: "right_elbow" }, NOW)).toBeNull();
    expect(cleanCheck({ ...ok, instrument: "ruler" }, NOW)).toBeNull();
    expect(cleanCheck({ ...ok, instrumentDeg: "162" }, NOW)).toBeNull();
    expect(cleanCheck({ ...ok, takenAt: NOW - 3 * 24 * 3600_000 }, NOW)).toBeNull();
    expect(cleanCheck({ ...ok, slug: "neck_rotation" }, NOW)).toBeNull();
  });
  it("drops malformed body points", () => {
    expect(cleanCheck({ ...ok, points: [[1, 2]] }, NOW)!.points).toBeNull();
  });
});

describe("agreement", () => {
  it("gives the bias, mean absolute difference, limits and shares", () => {
    const a = agreementOf([2, -2, 4, 0, 6]);
    expect(a).toMatchObject({ n: 5, bias: 2, meanAbs: 2.8, within5: 0.8, within10: 1 });
    expect(a.sd).toBeCloseTo(3.2, 1);
    expect(a.loa![0]).toBeLessThan(0);
    expect(a.loa![1]).toBeGreaterThan(8);
    expect(agreementOf([3]).loa).toBeNull();
    expect(agreementOf([]).n).toBe(0);
  });

  const row = (o: Partial<StoredCheck>): StoredCheck => ({
    id: "x", session_id: "abcdef12-0000-0000-0000-000000000000", exercise_slug: "shoulder_flexion_right", taken_at: "2026-12-11T10:00:00Z",
    joint: "right_shoulder", label: "Right shoulder (forward)", app_deg: 90, counted_deg: 90, instrument: "goniometer", instrument_deg: 95,
    view: "front", posture: "seated", phase: "holding", note: null, ...o,
  });

  it("compares a lean as a size", () => {
    expect(checkDiff(row({ joint: "trunk", app_deg: -14, instrument_deg: 12 }))).toBe(2);
    expect(checkDiff(row({ app_deg: null }))).toBeNull();
  });

  it("summarises per joint, then per view and posture when there is more than one", () => {
    const g = summarise([row({}), row({ app_deg: 100 }), row({ view: "side", app_deg: 97 }), row({ joint: "right_elbow", label: "Right elbow", app_deg: 170, instrument_deg: 175 })]);
    expect(g.map((x) => `${x.label}|${x.view}|${x.posture}|${x.agreement.n}`)).toEqual([
      "Right elbow|all|all|1",
      "Right shoulder (forward)|all|all|3",
      "Right shoulder (forward)|front|seated|2",
      "Right shoulder (forward)|side|seated|1",
    ]);
  });

  it("writes CSV and signed differences", () => {
    const csv = toCsv([row({ note: 'said "ow", stopped' })], (id) => "A-" + id.slice(0, 8).toUpperCase());
    expect(csv.split("\n")[1]).toContain('A-ABCDEF12,shoulder_flexion_right,Right shoulder (forward),90,goniometer,95,-5,90,front,seated,holding,"said ""ow"", stopped"');
    expect(signed(-3)).toBe("−3.0°");
    expect(signed(2.44)).toBe("+2.4°");
  });
});
