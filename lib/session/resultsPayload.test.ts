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
