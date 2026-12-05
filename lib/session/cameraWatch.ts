// The camera's own watchdog (v0.53.2, run A-27B2B914): the camera picture went black mid-session (the webcam stopped
// sending frames) and nothing noticed: the pose model saw nobody, the session sat there with its timer running. The
// camera component asks this every couple of seconds whether the picture is still coming, and reconnects when not.
// Pure: no DOM.

/** The picture must move on within this long, or it counts as stalled. */
export const STALL_MS = 4000;
/** Reconnect tries, at least this far apart; after the last, the camera is reported lost. */
export const RETRY_GAP_MS = 5000;
export const MAX_RETRIES = 3;

export type CameraSample = {
  now: number;
  /** The video's currentTime (seconds): a live camera keeps it moving. */
  videoTime: number;
  /** Any track ended (unplugged, taken by another app, the system turned it off). */
  ended: boolean;
  /** A track the system has muted (no frames for now). */
  muted: boolean;
};

export type CameraVerdict = { kind: "ok" } | { kind: "reconnect"; why: string; attempt: number } | { kind: "lost"; why: string } | { kind: "wait" };

export class CameraWatch {
  private lastTime = -1;
  private movedAt = 0;
  private retries = 0;
  private lastRetryAt = -Infinity;
  private lost = false;

  /** A fresh stream (started or reconnected): the clock starts again. */
  restart(now: number) { this.lastTime = -1; this.movedAt = now; }

  check(s: CameraSample): CameraVerdict {
    if (this.lost) return { kind: "wait" };
    if (s.videoTime !== this.lastTime) { this.lastTime = s.videoTime; this.movedAt = s.now; }
    const why = s.ended ? "camera track ended" : s.muted && s.now - this.movedAt >= STALL_MS ? "camera muted by the system"
      : s.now - this.movedAt >= STALL_MS ? `no new picture for ${Math.round((s.now - this.movedAt) / 1000)} s` : null;
    if (!why) {
      if (s.now - this.movedAt < 1000) this.retries = 0; // flowing again: the next problem gets fresh tries
      return { kind: "ok" };
    }
    if (s.now - this.lastRetryAt < RETRY_GAP_MS) return { kind: "wait" };
    if (this.retries >= MAX_RETRIES) { this.lost = true; return { kind: "lost", why }; }
    this.retries++;
    this.lastRetryAt = s.now;
    return { kind: "reconnect", why, attempt: this.retries };
  }
}
