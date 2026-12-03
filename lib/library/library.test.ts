import { describe, expect, it } from "vitest";
import {
  cleanProfile, consentState, currentText, filterRecordings, looksIdentifying, profileLine, recordingLine, summarise,
  withdrawalPlan, type Consent, type ConsentText, type LibraryRecording,
} from "@/lib/library/library";

const consent = (o: Partial<Consent>): Consent => ({
  id: "c", subject_id: "s1", kind: "recordings", version: "recordings-v1", given_at: "2026-12-01T10:00:00Z",
  given_via: "paper", withdrawn_at: null, ...o,
});

const rec = (o: Partial<LibraryRecording>): LibraryRecording => ({
  id: "r", session_id: "aaaaaaaa-0000-0000-0000-000000000000", exercise_index: 0, slug: "shoulder_abduction_left",
  template_id: "t1", template_version: 1, subject_id: "s1", source: "therapy", script: null, context: {},
  stage: "captured", storage_path: "c/r.json.gz", video_path: null, frame_count: 100, byte_size: 1000,
  app_version: "v0.36.2", created_at: "2026-12-01T10:00:00Z", ...o,
});

describe("consentState", () => {
  it("is none, active or withdrawn by the newest record of that kind", () => {
    expect(consentState([], "s1", "recordings").state).toBe("none");
    expect(consentState([consent({})], "s1", "recordings").state).toBe("active");
    expect(consentState([consent({})], "s1", "video").state).toBe("none");
    expect(consentState([consent({})], "s2", "recordings").state).toBe("none");
    const old = consent({ id: "old", withdrawn_at: "2026-12-02T00:00:00Z" });
    expect(consentState([old], "s1", "recordings").state).toBe("withdrawn");
    const again = consent({ id: "new", given_at: "2026-12-03T00:00:00Z" });
    expect(consentState([old, again], "s1", "recordings")).toMatchObject({ state: "active", latest: { id: "new" } });
  });
});

describe("currentText", () => {
  const t = (version: string, status: ConsentText["status"]): ConsentText => ({ kind: "recordings", version, body: "", status });
  it("offers the newest approved wording, else the newest draft, never a retired one", () => {
    expect(currentText([t("recordings-v1", "draft")], "recordings")?.version).toBe("recordings-v1");
    expect(currentText([t("recordings-v1", "approved"), t("recordings-v2", "draft")], "recordings")?.version).toBe("recordings-v1");
    expect(currentText([t("recordings-v1", "retired"), t("recordings-v2", "draft")], "recordings")?.version).toBe("recordings-v2");
    expect(currentText([t("recordings-v2", "draft"), t("recordings-v10", "draft")], "recordings")?.version).toBe("recordings-v10");
    expect(currentText([], "video")).toBeNull();
  });
});

describe("withdrawalPlan", () => {
  const rows = [
    rec({ id: "cap1", source: "capture", storage_path: "c/cap1.json.gz" }),
    rec({ id: "cap2", source: "capture", video_path: "c/cap2.mp4" }),
    rec({ id: "th1" }), rec({ id: "th2" }),
    rec({ id: "other", subject_id: "s2", source: "capture" }),
  ];
  it("recordings: deletes that person's captures, and their therapy recordings only leave the library", () => {
    const p = withdrawalPlan("recordings", rows, "s1");
    expect(p.deleteCaptures.map((r) => r.id)).toEqual(["cap1", "cap2"]);
    expect(p.therapyLeaving).toBe(2);
    expect(p.summary).toBe("2 recordings made for the library will be deleted; 2 therapy recordings will leave the library and stay with the session record.");
  });
  it("video: deletes their videos only", () => {
    const p = withdrawalPlan("video", rows, "s1");
    expect(p.deleteVideos).toEqual([{ id: "cap2", video_path: "c/cap2.mp4" }]);
    expect(p.deleteCaptures).toEqual([]);
  });
  it("coached: deletes nothing", () => {
    expect(withdrawalPlan("coached", rows, "s1")).toMatchObject({ deleteCaptures: [], deleteVideos: [], therapyLeaving: 0 });
  });
  it("says so when there is nothing to remove", () => {
    expect(withdrawalPlan("recordings", rows, "nobody").summary).toBe("They have no recordings in the library.");
  });
});

describe("profiles", () => {
  it("keeps only listed values and a short condition", () => {
    expect(cleanProfile({ age_band: "70-79", sex: "female", condition: "  frozen   shoulder ", affected_side: "right",
      dominant_hand: "left", extra: "x", favourite: "blue" }))
      .toEqual({ age_band: "70-79", sex: "female", condition: "frozen shoulder", affected_side: "right", dominant_hand: "left" });
    expect(cleanProfile({ age_band: "71", sex: "f" })).toEqual({});
  });
  it("refuses a condition that looks like a date, an email or a phone number", () => {
    expect(looksIdentifying("born 1948-03-02")).toBe(true);
    expect(looksIdentifying("2/3/48")).toBe(true);
    expect(looksIdentifying("jane@example.com")).toBe(true);
    expect(looksIdentifying("416 555 0199")).toBe(true);
    expect(looksIdentifying("rotator cuff repair, 6 weeks")).toBe(false);
    expect(cleanProfile({ condition: "call 416-555-0199" })).toEqual({});
  });
  it("reads as a line", () => {
    expect(profileLine({ age_band: "70-79", sex: "female", condition: "frozen shoulder", affected_side: "right", dominant_hand: "right" }))
      .toBe("70-79 · female · frozen shoulder · right side · right-handed");
    expect(profileLine({ affected_side: "none" })).toBe("No profile yet");
    expect(profileLine(null)).toBe("No profile yet");
  });
});

describe("recordings", () => {
  const rows = [
    rec({ id: "a", stage: "captured", source: "therapy", subject_id: "s1", created_at: "2026-12-01T10:00:00Z" }),
    rec({ id: "b", stage: "labelled", source: "capture", subject_id: "s2", script: "abduction", created_at: "2026-12-03T10:00:00Z" }),
    rec({ id: "c", stage: "captured", source: "capture", subject_id: "s2", session_id: "bbbbbbbb-0000-0000-0000-000000000000", created_at: "2026-12-02T10:00:00Z" }),
  ];
  const code = (id: string) => `A-${id.slice(0, 8).toUpperCase()}`;

  it("sums a template up", () => {
    expect(summarise(rows)).toEqual({
      recordings: 3, people: 2,
      byStage: { captured: 2, labelled: 1, reviewed: 0, second_review: 0, in_dataset: 0 },
      bySource: { capture: 2, therapy: 1 }, latest: "2026-12-03T10:00:00Z",
    });
    expect(summarise([]).latest).toBeNull();
  });

  it("filters by source, stage, person and a search, newest first", () => {
    expect(filterRecordings(rows, {}, code).map((r) => r.id)).toEqual(["b", "c", "a"]);
    expect(filterRecordings(rows, { source: "capture" }, code).map((r) => r.id)).toEqual(["b", "c"]);
    expect(filterRecordings(rows, { stage: "captured", subject: "s2" }, code).map((r) => r.id)).toEqual(["c"]);
    expect(filterRecordings(rows, { query: "a-bbbb" }, code).map((r) => r.id)).toEqual(["c"]);
    expect(filterRecordings(rows, { query: "ABDUCTION" }, code).map((r) => r.id)).toEqual(["b"]);
  });

  it("describes a recording in a line", () => {
    expect(recordingLine({ frame_count: 10, context: { posture: "seated", target: 64.6, live: { reps: 6, misses: 2 }, durationMs: 84_000 } }))
      .toBe("seated · target 65° · 6 reps counted, 2 missed · 1:24");
    expect(recordingLine({ frame_count: 10, context: { live: { reps: 1, misses: 0 } } })).toBe("1 rep counted · 10 frames");
    expect(recordingLine({ frame_count: 10, context: {} })).toBe("10 frames");
    // v0.41.0: what the camera saw wins over "either"; a clash with what was asked is shown.
    expect(recordingLine({ frame_count: 10, context: { posture: "either", seenPosture: "seated" } })).toBe("seated · 10 frames");
    expect(recordingLine({ frame_count: 10, context: { posture: "seated", seenPosture: "standing" } })).toBe("standing (asked seated) · 10 frames");
    expect(recordingLine({ frame_count: 10, context: { posture: "either", seenPosture: null } })).toBe("either · posture not seen · 10 frames");
  });
});

describe("canRecord", () => {
  it("needs coached and recordings consent, both active", async () => {
    const { canRecord } = await import("@/lib/library/library");
    const coached = consent({ id: "c1", kind: "coached", version: "coached-v1" });
    expect(canRecord([coached, consent({})], "s1")).toEqual({ ok: true, why: null });
    expect(canRecord([coached], "s1").why).toBe("needs the recordings consent");
    expect(canRecord([], "s1").why).toBe("needs the coached consent and the recordings consent");
    expect(canRecord([coached, consent({ withdrawn_at: "2026-12-02T00:00:00Z" })], "s1").ok).toBe(false);
  });
});
