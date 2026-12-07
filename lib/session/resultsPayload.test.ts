import { describe, it, expect } from "vitest";
import { cleanSession, cleanExercises } from "./resultsPayload";

describe("results payload", () => {
  it("keeps known fields, clamps numbers, drops the rest", () => {
    const s = cleanSession({ started_at: "2026-11-30T10:00:00Z", completed_at: "2026-11-30T10:20:00Z", duration_ms: 1.2e6, mobility_score: 140, patient_id: "evil" });
    expect(s).toMatchObject({ mobility_score: 100, duration_ms: 1200000 });
    expect((s as any).patient_id).toBeUndefined();
    expect(cleanSession({ started_at: "nope" })).toBeNull();
  });
  it("exercise rows: a valid slug, counts as integers, posture only from the list", () => {
    const [e] = cleanExercises([{ slug: "knee_extension_right", reps_successful: 9.6, posture: "flying", clinic_id: "x" }]);
    expect(e.slug).toBe("knee_extension_right");
    expect(e.reps_successful).toBe(10);
    expect(e.posture).toBeNull();
    expect((e as any).clinic_id).toBeUndefined();
    expect(cleanExercises([{ slug: "Robert'); DROP TABLE" }])[0].slug).toBeNull();
  });
});

import { cleanScans } from "@/lib/session/resultsPayload";
describe("scan quality in the saved results (v0.31.0)", () => {
  it("keeps known fields with sane values, drops junk", () => {
    const out = cleanScans([{ at: "2026-12-01T10:00:00Z", group: "lower", why: "placed", rating: "fair", seenPct: 140, meanScore: 0.8,
      jitter: 0.02, brightness: 300, contrast: 40, lighting: "dark", visibility: "good", missing: ["left_ankle", "<script>"], extra: 1 }])!;
    expect(out[0]).toMatchObject({ group: "lower", rating: "fair", seenPct: 100, brightness: 255, lighting: "dark", missing: ["left_ankle"] });
    expect((out[0] as any).extra).toBeUndefined();
    expect(cleanScans("nope")).toBeUndefined();
    expect(cleanScans([])).toBeUndefined();
  });
});

describe("adaptations (v0.44.0, Leena's brain)", () => {
  it("keeps what the brain did, cleaned", () => {
    const s = cleanSession({
      started_at: "2026-12-04T10:00:00Z", completed_at: "2026-12-04T10:10:00Z",
      adaptations: [
        { at: "2026-12-04T10:03:00Z", exercise: "shoulder_flexion_right", index: 0, situations: ["struggling", "BAD KIND"], action: "ease",
          detail: { target: 84, evil: { x: 1 } }, say: "Let's aim a touch lower.", why: "two short reps", ms: 900 },
        { action: "launch_missiles" },
        { action: "refused", refused: ["ease: above the physio's target"] },
      ],
    });
    expect(s?.adaptations).toHaveLength(2);
    expect(s?.adaptations?.[0]).toMatchObject({ exercise: "shoulder_flexion_right", situations: ["struggling"], action: "ease", detail: { target: 84 }, say: "Let's aim a touch lower." });
    expect(s?.adaptations?.[1].refused).toEqual(["ease: above the physio's target"]);
    expect(cleanSession({ started_at: "2026-12-04T10:00:00Z", completed_at: "2026-12-04T10:10:00Z", adaptations: [] })).not.toHaveProperty("adaptations");
  });
});

describe("calibration (v0.55.0, what Leena learned)", () => {
  it("keeps well-formed lines, drops the rest", async () => {
    const { cleanSession } = await import("@/lib/session/resultsPayload");
    const base = { started_at: "2026-12-06T10:00:00Z", completed_at: "2026-12-06T10:20:00Z" };
    expect(cleanSession({ ...base, calibration: [{ kind: "rest", text: "Right Arm Raise: resting position 25°.", station: "front" }, { kind: "x", text: "y" }] })?.calibration)
      .toEqual([{ at: "", station: "front", kind: "rest", text: "Right Arm Raise: resting position 25°." }]);
    expect(cleanSession({ ...base, calibration: "nope" })).not.toHaveProperty("calibration");
  });
});

describe("the two summaries (v0.64.0)", () => {
  const base = { started_at: "2026-12-07T10:00:00Z", completed_at: "2026-12-07T10:20:00Z" };
  it("keeps the clinical text and only a patient summary of ours", () => {
    const s = cleanSession({ ...base, summary_clinical: "Clinical.", summary_patient: JSON.stringify({ v: 1, well: "a b c d", next: "e f g h", ai: false }) })!;
    expect(s.summary_clinical).toBe("Clinical.");
    expect(s.summary_patient).toContain('"well"');
    expect(cleanSession({ ...base, summary_patient: "<b>anything</b>" })!.summary_patient).toBeUndefined();
  });
});
