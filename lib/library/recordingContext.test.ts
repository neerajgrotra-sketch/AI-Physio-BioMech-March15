import { describe, expect, it } from "vitest";
import { contextOf, deviceClass, storagePathFor, POSE_MODEL } from "@/lib/library/recordingContext";
import type { Recording } from "@/lib/testing/recording";

const rec = (o: Partial<Recording> = {}): Partial<Recording> => ({
  v: 1,
  app: "v0.36.2 · 4833b73",
  sessionId: "33333333-3333-3333-3333-333333333333",
  index: 2,
  slug: "shoulder_abduction_left",
  startedAt: 0,
  prescription: {
    id: "shoulder_abduction_left", posture: "seated", side: "left", camera: "front", repTarget: 6,
    startThreshold: 30, targetThreshold: 65, finishThreshold: 40,
    target: { metric: "leftShoulderAbductionDeg", label: "x", targetValue: 65 },
    hold: { required: true, durationMs: 2000 },
    tolerances: { holdSlipSeconds: 1.5 },
  } as unknown as Recording["prescription"],
  settings: { maxPlaneDeg: 75, holdSlipMs: 1500 },
  frames: [[0, 3], [33, 3], [8120, 3]],
  live: { events: [{ t: 1, kind: "rep" }, { t: 2, kind: "fail", reason: "failed_hold" }, { t: 3, kind: "rep" }], repCount: 2 },
  ...o,
});

describe("contextOf", () => {
  it("takes the patient's own numbers and the set-up from the recording", () => {
    const c = contextOf(rec(), "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0 Safari/537.36");
    expect(c).toMatchObject({
      app: "v0.36.2 · 4833b73", format: 1, poseModel: POSE_MODEL, posture: "seated", camera: "front", side: "left",
      metric: "leftShoulderAbductionDeg", target: 65, start: 30, finish: 40, reps: 6, holdMs: 2000,
      tolerances: { holdSlipSeconds: 1.5 }, settings: { maxPlaneDeg: 75, holdSlipMs: 1500 },
      live: { reps: 2, misses: 1 }, frames: 3, durationMs: 8120,
      device: { kind: "desktop", os: "macos", browser: "chrome" },
    });
  });

  it("never stores the raw user agent or anything about the person", () => {
    const ua = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36";
    const json = JSON.stringify(contextOf(rec(), ua));
    expect(json).not.toContain("Pixel");
    expect(json).not.toContain("33333333"); // the session id stays in its own column
  });

  it("tolerates an old or partial recording, leaving out what it doesn't know", () => {
    const c = contextOf({ app: "v0.16.0", frames: [], live: { events: [], repCount: 0 } });
    expect(c).toEqual({ app: "v0.16.0", format: 0, poseModel: POSE_MODEL, tolerances: null, live: { reps: 0, misses: 0 }, frames: 0 });
  });

  it("records no hold when the exercise has none", () => {
    const r = rec();
    (r.prescription as unknown as { hold: unknown }).hold = { required: false, durationMs: 0 };
    expect(contextOf(r).holdMs).toBe(0);
  });
});

describe("deviceClass", () => {
  it("reduces a user agent to kind, os and browser", () => {
    expect(deviceClass("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit Version/17.0 Mobile Safari/604.1"))
      .toEqual({ kind: "mobile", os: "ios", browser: "safari" });
    expect(deviceClass("Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit Version/17.0 Safari/604.1"))
      .toEqual({ kind: "tablet", os: "ios", browser: "safari" });
    expect(deviceClass("Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 Chrome/131.0 Safari/537.36"))
      .toEqual({ kind: "tablet", os: "android", browser: "chrome" });
    expect(deviceClass("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36 Edg/131.0"))
      .toEqual({ kind: "desktop", os: "windows", browser: "edge" });
    expect(deviceClass(null)).toBeUndefined();
  });
});

describe("storagePathFor", () => {
  const clinic = "11111111-1111-1111-1111-111111111111";
  const id = "AAAAAAAA-1111-1111-1111-111111111111";
  it("puts the file in the clinic's folder, named by the row's id", () => {
    expect(storagePathFor(clinic, id)).toBe(`${clinic}/aaaaaaaa-1111-1111-1111-111111111111.json.gz`);
    expect(storagePathFor(clinic, id, "json")).toBe(`${clinic}/aaaaaaaa-1111-1111-1111-111111111111.json`);
  });
  it("refuses anything but ids, so nothing personal reaches a path", () => {
    expect(() => storagePathFor("../x", id)).toThrow();
    expect(() => storagePathFor(clinic, "jane-doe")).toThrow();
  });
});

describe("the pose model (v0.57.0)", () => {
  it("a recording made by the multi-person Landmarker says so; older ones are the single-person model", async () => {
    const { contextOf, POSE_MODELS } = await import("./recordingContext");
    expect(contextOf({ model: POSE_MODELS.multi }).poseModel).toBe("pose-landmarker-full");
    expect(contextOf({}).poseModel).toBe(POSE_MODELS.single);
  });
});
