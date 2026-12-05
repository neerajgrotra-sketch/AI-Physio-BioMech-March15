import { describe, expect, it } from "vitest";
import { CameraWatch, MAX_RETRIES, RETRY_GAP_MS, STALL_MS } from "@/lib/session/cameraWatch";

const s = (now: number, videoTime: number, o: Partial<{ ended: boolean; muted: boolean }> = {}) =>
  ({ now, videoTime, ended: false, muted: false, ...o });

describe("the camera watchdog (v0.53.2, run A-27B2B914)", () => {
  it("is quiet while the picture keeps coming", () => {
    const w = new CameraWatch(); w.restart(0);
    for (let t = 0; t < 20000; t += 2000) expect(w.check(s(t, t / 1000)).kind).toBe("ok");
  });
  it("reconnects when the picture stalls, then reports it lost after the last try", () => {
    const w = new CameraWatch(); w.restart(0);
    w.check(s(0, 1));
    expect(w.check(s(STALL_MS - 100, 1)).kind).toBe("ok");
    const v = w.check(s(STALL_MS, 1));
    expect(v).toMatchObject({ kind: "reconnect", attempt: 1 });
    expect(w.check(s(STALL_MS + 1000, 1)).kind).toBe("wait");
    let t = STALL_MS;
    for (let i = 2; i <= MAX_RETRIES; i++) { t += RETRY_GAP_MS; expect(w.check(s(t, 1))).toMatchObject({ kind: "reconnect", attempt: i }); }
    t += RETRY_GAP_MS;
    expect(w.check(s(t, 1)).kind).toBe("lost");
    expect(w.check(s(t + 60000, 1)).kind).toBe("wait");
  });
  it("an ended track reconnects at once; a picture flowing again resets the tries", () => {
    const w = new CameraWatch(); w.restart(0);
    expect(w.check(s(100, 0.1, { ended: true }))).toMatchObject({ kind: "reconnect", attempt: 1 });
    w.restart(200);
    expect(w.check(s(300, 0.3)).kind).toBe("ok");
    expect(w.check(s(300 + STALL_MS + RETRY_GAP_MS, 0.3))).toMatchObject({ kind: "reconnect", attempt: 1 });
  });
});
