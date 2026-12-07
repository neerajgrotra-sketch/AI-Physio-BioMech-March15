// ============================================================
// lib/session/videoCapture.ts
// ============================================================
// The browser side of capture video (v0.43.0; rules in lib/library/captureVideo.ts). The camera picture is copied
// onto a small canvas (the chosen quality, 15 frames a second) and that canvas is recorded with MediaRecorder; the
// pose model keeps reading the full camera picture, so measuring is unchanged. The SessionRunner calls `tick` every
// frame with whether something is happening; the ClipGate pauses and resumes the recorder, so the file holds only the
// calibration and the attempts. `finish` stops it and hands back the file and what it holds; `uploadCaptureVideo`
// sends it straight to Storage with a signed upload link from app/api/session/video, then links it to the recording.
// ============================================================

import { ClipGate, MAX_VIDEO_BYTES, VIDEO_BUCKET, VIDEO_FPS, VIDEO_SIZES, sizeFor, type EndReason, type VideoMeta, type VideoQuality } from "@/lib/library/captureVideo";
import { getSupabaseClient } from "@/lib/supabase/client";

const TYPES = ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm", "video/mp4;codecs=avc1", "video/mp4"];

export function videoSupported(): boolean {
  return typeof window !== "undefined" && typeof MediaRecorder !== "undefined" &&
    typeof HTMLCanvasElement !== "undefined" && "captureStream" in HTMLCanvasElement.prototype;
}

export class CaptureVideo {
  readonly gate = new ClipGate();
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private rec: MediaRecorder;
  private chunks: Blob[] = [];
  private lastDraw = 0;
  private stopped = false;
  readonly type: string;
  readonly width: number;
  readonly height: number;

  constructor(private video: HTMLVideoElement, readonly quality: VideoQuality) {
    const { width, height } = sizeFor(quality, video.videoWidth, video.videoHeight);
    this.width = width; this.height = height;
    this.canvas = document.createElement("canvas");
    this.canvas.width = width; this.canvas.height = height;
    this.ctx = this.canvas.getContext("2d")!;
    this.ctx.fillStyle = "#000"; this.ctx.fillRect(0, 0, width, height);
    const stream = (this.canvas as HTMLCanvasElement & { captureStream(fps?: number): MediaStream }).captureStream(VIDEO_FPS);
    this.type = TYPES.find((t) => MediaRecorder.isTypeSupported(t)) ?? "";
    this.rec = new MediaRecorder(stream, { ...(this.type ? { mimeType: this.type } : {}), videoBitsPerSecond: VIDEO_SIZES[quality].bitsPerSecond });
    this.rec.ondataavailable = (e) => { if (e.data.size) this.chunks.push(e.data); };
    this.rec.start(1000);
    this.rec.pause(); // nothing is filmed until something happens
  }

  /** Every frame: films while `active` (and a moment after), copying the camera picture at 15 frames a second. */
  tick(now: number, active: boolean) {
    if (this.stopped) return;
    const want = this.gate.update(now, active);
    if (want && this.rec.state === "paused") this.rec.resume();
    if (!want && this.rec.state === "recording") this.rec.pause();
    if (want && now - this.lastDraw >= 1000 / VIDEO_FPS - 4 && this.video.videoWidth) {
      this.lastDraw = now;
      this.ctx.drawImage(this.video, 0, 0, this.width, this.height);
    }
  }

  recordedMs(now: number) { return this.gate.recordedMs(now); }

  /** Stops and returns the file, or null when nothing was filmed. */
  finish(now: number, ended: EndReason | null): Promise<{ blob: Blob; meta: VideoMeta } | null> {
    if (this.stopped) return Promise.resolve(null);
    this.stopped = true;
    this.gate.close(now);
    const meta: VideoMeta = { quality: this.quality, type: this.type || "video/webm", width: this.width, height: this.height,
      segments: this.gate.segments, recordedMs: this.gate.recordedMs(now), ended };
    return new Promise((resolve) => {
      this.rec.onstop = () => {
        const blob = new Blob(this.chunks, { type: (this.type || "video/webm").split(";")[0] });
        resolve(meta.segments.length && blob.size ? { blob, meta } : null);
      };
      try { if (this.rec.state === "paused") this.rec.resume(); this.rec.stop(); } catch { resolve(null); }
    });
  }
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Sends the video to Storage and links it to the session's recording. `log(ok, message)` for the debug log. */
export async function uploadCaptureVideo(sessionId: string, blob: Blob, meta: VideoMeta, log: (ok: boolean, msg: string) => void) {
  try {
    if (blob.size > MAX_VIDEO_BYTES) { log(false, `Video not sent: ${(blob.size / 1e6).toFixed(1)} MB is over the limit`); return; }
    const start = await fetch("/api/session/video", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "start", sessionId, bytes: blob.size, type: blob.type }),
    });
    if (!start.ok) { log(false, `Video not sent: ${start.status} ${(await start.text().catch(() => "")).slice(0, 120)}`); return; }
    const { path, token } = (await start.json()) as { path: string; token: string };
    const { error } = await getSupabaseClient().storage.from(VIDEO_BUCKET).uploadToSignedUrl(path, token, blob, { contentType: blob.type });
    if (error) { log(false, `Video upload failed: ${error.message}`); return; }
    // Link it to the recording; the body-point recording may still be on its way, so try for a minute.
    for (let i = 0; i < 12; i++) {
      const done = await fetch("/api/session/video", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "done", sessionId, path, bytes: blob.size, meta }),
      });
      if (done.ok) { log(true, `Video saved: ${(blob.size / 1e6).toFixed(1)} MB, ${Math.round(meta.recordedMs / 1000)} s filmed (${meta.quality}p)`); return; }
      if (done.status !== 409) { log(false, `Video not linked: ${done.status} ${(await done.text().catch(() => "")).slice(0, 120)}`); return; }
      await wait(5000);
    }
    log(false, "Video uploaded but its recording never arrived");
  } catch (e) {
    log(false, `Video not sent: ${e instanceof Error ? e.message : String(e)}`);
  }
}

/**
 * v0.69.0 (step 4): sends one exercise's therapy video straight to Storage with a signed link from
 * app/api/session/therapy-video, then records it (session_videos). Nothing waits for another upload.
 */
export async function uploadTherapyVideo(sessionId: string, ex: { index: number; slug: string | null; title: string | null }, blob: Blob, meta: VideoMeta, log: (ok: boolean, msg: string) => void) {
  try {
    if (blob.size > MAX_VIDEO_BYTES) { log(false, `Video not sent: ${(blob.size / 1e6).toFixed(1)} MB is over the limit`); return; }
    const post = (body: unknown) => fetch("/api/session/therapy-video", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const start = await post({ action: "start", sessionId, index: ex.index, bytes: blob.size, type: blob.type });
    if (!start.ok) { log(false, `Video not sent: ${start.status} ${(await start.text().catch(() => "")).slice(0, 120)}`); return; }
    const { path, token } = (await start.json()) as { path: string; token: string };
    const { error } = await getSupabaseClient().storage.from("therapy-videos").uploadToSignedUrl(path, token, blob, { contentType: blob.type });
    if (error) { log(false, `Video upload failed: ${error.message}`); return; }
    const done = await post({ action: "done", sessionId, index: ex.index, slug: ex.slug, title: ex.title, path, bytes: blob.size, meta });
    if (done.ok) log(true, `Video saved: ${ex.title ?? ex.slug ?? `exercise ${ex.index + 1}`}, ${(blob.size / 1e6).toFixed(1)} MB, ${Math.round(meta.recordedMs / 1000)} s filmed (${meta.quality}p)`);
    else log(false, `Video not recorded: ${done.status} ${(await done.text().catch(() => "")).slice(0, 120)}`);
  } catch (e) {
    log(false, `Video not sent: ${e instanceof Error ? e.message : String(e)}`);
  }
}
