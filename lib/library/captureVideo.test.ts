import { describe, expect, it } from "vitest";
import { ClipGate, POST_ROLL_MS, videoTimeAt, nextFilmed, endReason, expiresAt, cleanMeta, sizeFor } from "./captureVideo";

describe("capture video (v0.43.0)", () => {
  it("films only while something happens, plus a moment after", () => {
    const g = new ClipGate();
    expect(g.update(0, false)).toBe(false);
    expect(g.update(1000, true)).toBe(true);
    expect(g.update(3000, true)).toBe(true);
    expect(g.update(3100, false)).toBe(true); // the post-roll
    expect(g.update(3000 + POST_ROLL_MS - 10, false)).toBe(true);
    expect(g.update(3000 + POST_ROLL_MS, false)).toBe(false);
    expect(g.segments).toEqual([{ a: 1000, b: 3000 + POST_ROLL_MS }]);
    g.update(10_000, true); g.close(12_000);
    expect(g.segments).toHaveLength(2);
    expect(g.recordedMs(20_000)).toBe(2000 + POST_ROLL_MS + 2000);
  });

  it("maps a recording moment to the video, with gaps between attempts", () => {
    const segs = [{ a: 1000, b: 4000 }, { a: 10_000, b: 12_000 }];
    expect(videoTimeAt(segs, 1000)).toBe(0);
    expect(videoTimeAt(segs, 2500)).toBe(1.5);
    expect(videoTimeAt(segs, 6000)).toBeNull();
    expect(videoTimeAt(segs, 11_000)).toBe(4);
    expect(videoTimeAt(segs, 500)).toBeNull();
    expect(nextFilmed(segs, 6000)).toBe(10_000);
    expect(nextFilmed(segs, 13_000)).toBeNull();
  });

  it("ends when the video time is used up or nobody is there", () => {
    expect(endReason({ recordedMs: 180_000, maxSeconds: 180, awayMs: 0, awaySeconds: 20, started: true })).toBe("video_full");
    expect(endReason({ recordedMs: 10_000, maxSeconds: 180, awayMs: 21_000, awaySeconds: 20, started: true })).toBe("nobody");
    expect(endReason({ recordedMs: 10_000, maxSeconds: 180, awayMs: 21_000, awaySeconds: 20, started: false })).toBeNull();
  });

  it("retention, sizes and saved details", () => {
    const now = new Date("2026-12-04T00:00:00Z");
    expect(expiresAt("90", now)).toBe("2027-03-04T00:00:00.000Z");
    expect(expiresAt("keep", now)).toBeNull();
    expect(sizeFor("360", 1280, 720)).toEqual({ width: 640, height: 360 });
    expect(sizeFor("480", 640, 360)).toEqual({ width: 640, height: 360 }); // never larger than the camera
    expect(cleanMeta({ quality: "480", segments: [{ a: 1, b: 2 }, { a: 5, b: 3 }], type: "video/webm;codecs=vp9" })?.segments).toEqual([{ a: 1, b: 2 }]);
    expect(cleanMeta({ quality: "720", segments: [{ a: 1, b: 2 }] })).toBeNull();
  });
});
