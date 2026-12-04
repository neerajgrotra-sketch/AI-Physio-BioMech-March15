// ============================================================
// lib/library/captureVideo.ts
// ============================================================
// Video of "Record new" sessions (v0.43.0, the owner: physios find the stick figure alone hard to review). Pure rules,
// tested by captureVideo.test.ts; the browser side is lib/session/videoCapture.ts, the server side
// app/api/session/video.
//
//   - Small files: the video is drawn at a low size (`VIDEO_SIZES`, 15 frames a second) and recorded only while
//     something worth seeing happens: the calibration and each attempt (`ClipGate`: a rep under way, plus
//     `POST_ROLL_MS` after it ends). Between them the recorder is paused, so the file holds only those stretches.
//   - Each stretch is kept as epoch ms (`segments`), the same clock as the body-point recording (Recorder.startedAt +
//     frame t), so the review screen can find the video moment for any frame (`videoTimeAt`) and say when the video
//     has a gap ("between attempts, not filmed").
//   - Limits: `endReason` ends the recording when `maxSeconds` of video are used, or nobody has been seen for
//     `awaySeconds` once it started.
//   - Retention: `expiresAt` from the clinic's setting.
// ============================================================

export type VideoQuality = "480" | "360" | "240";

/** Height, and the bit rate that keeps it near the size the Coach Lab promises. Width follows the camera's shape. */
export const VIDEO_SIZES: Record<VideoQuality, { height: number; bitsPerSecond: number }> = {
  "480": { height: 480, bitsPerSecond: 350_000 },
  "360": { height: 360, bitsPerSecond: 200_000 },
  "240": { height: 240, bitsPerSecond: 110_000 },
};
export const VIDEO_FPS = 15;
export const POST_ROLL_MS = 1500;
/** The bucket's own limit is 20 MB; a file over this isn't sent. */
export const MAX_VIDEO_BYTES = 19_000_000;
export const VIDEO_BUCKET = "capture-videos";

export const sizeFor = (q: VideoQuality, camW: number, camH: number) => {
  const h = Math.min(VIDEO_SIZES[q].height, camH || VIDEO_SIZES[q].height);
  const w = Math.round((camW && camH ? (h * camW) / camH : (h * 16) / 10) / 2) * 2;
  return { width: w, height: Math.round(h / 2) * 2 };
};

export type Segment = { a: number; b: number }; // epoch ms, a < b

/** Decides when the recorder runs: while `active` (a rep under way, the calibration), and a moment after. */
export class ClipGate {
  readonly segments: Segment[] = [];
  private open: number | null = null;
  private lastActive = -Infinity;

  /** Call every frame. Returns whether the recorder should be running now. */
  update(now: number, active: boolean): boolean {
    if (active) this.lastActive = now;
    const want = active || now - this.lastActive < POST_ROLL_MS;
    if (want && this.open === null) this.open = now;
    if (!want && this.open !== null) { this.segments.push({ a: this.open, b: now }); this.open = null; }
    return want;
  }
  /** Closes the stretch in progress (the recording is ending). */
  close(now: number) { if (this.open !== null) { this.segments.push({ a: this.open, b: now }); this.open = null; } }
  recordedMs(now: number) { return this.segments.reduce((s, g) => s + (g.b - g.a), 0) + (this.open !== null ? now - this.open : 0); }
  get recording() { return this.open !== null; }
}

/** Where in the video (seconds) the moment `epoch` is, or null when it falls between the filmed stretches. */
export function videoTimeAt(segments: Segment[], epoch: number): number | null {
  let before = 0;
  for (const g of segments) {
    if (epoch < g.a) return null;
    if (epoch <= g.b) return (before + epoch - g.a) / 1000;
    before += g.b - g.a;
  }
  return null;
}

/** The next filmed moment at or after `epoch` (for "jump to the next filmed part"), or null. */
export function nextFilmed(segments: Segment[], epoch: number): number | null {
  for (const g of segments) if (epoch <= g.b) return Math.max(epoch, g.a);
  return null;
}

export type EndReason = "video_full" | "nobody";
export function endReason(o: { recordedMs: number; maxSeconds: number; awayMs: number; awaySeconds: number; started: boolean }): EndReason | null {
  if (o.recordedMs >= o.maxSeconds * 1000) return "video_full";
  if (o.started && o.awayMs >= o.awaySeconds * 1000) return "nobody";
  return null;
}
export const END_WORDS: Record<EndReason, string> = {
  video_full: "That's all the recording time. Thank you, we're done!",
  nobody: "I can't see anyone, so I've stopped the recording.",
};

/** When a video recorded `now` is deleted, from the clinic's setting ("keep": until the consent is withdrawn). */
export function expiresAt(retention: string, now: Date): string | null {
  const days = Number(retention);
  if (!Number.isFinite(days) || days <= 0) return null;
  return new Date(now.getTime() + days * 86400000).toISOString();
}

/** What the video file holds, saved with the recording (session_recordings.video_meta). */
export type VideoMeta = { quality: VideoQuality; type: string; width: number; height: number; segments: Segment[]; recordedMs: number; ended?: EndReason | null };

export function cleanMeta(m: unknown): VideoMeta | null {
  if (!m || typeof m !== "object") return null;
  const o = m as Record<string, unknown>;
  const q = o.quality === "480" || o.quality === "360" || o.quality === "240" ? o.quality : null;
  const segs = Array.isArray(o.segments) ? o.segments.filter((g): g is Segment =>
    !!g && typeof (g as Segment).a === "number" && typeof (g as Segment).b === "number" && (g as Segment).b > (g as Segment).a).slice(0, 500) : [];
  if (!q || !segs.length) return null;
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.round(v) : 0);
  const type = typeof o.type === "string" && /^video\/(webm|mp4)/.test(o.type) ? o.type.slice(0, 60) : "video/webm";
  const ended = o.ended === "video_full" || o.ended === "nobody" ? o.ended : null;
  return { quality: q, type, width: num(o.width), height: num(o.height), segments: segs, recordedMs: num(o.recordedMs), ended };
}
