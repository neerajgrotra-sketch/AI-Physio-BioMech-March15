// ============================================================
// lib/video/therapyVideo.ts — video of therapy sessions (v0.69.0, docs/SESSION_REVIEW.md step 4; pure)
// ============================================================
// Only with the patient's own consent (`session_video`, docs/consent/session-video-v1.md) and only when the clinic
// has turned on "Film therapy sessions" (Coach Lab `therapyVideo`). The recorder is the Record new one
// (lib/session/videoCapture.ts CaptureVideo: the camera picture copied to a small canvas, 15 frames a second); what
// changes is when it films and where the file goes:
//   - `filming`: from the exercise's first movement (its calibration lift, or its first rep) until it is complete,
//     while the patient is in view and placed; not the greeting, placing, rests, walk-aways or pauses. The ClipGate
//     adds `POST_ROLL_MS` after, and short gaps between reps are kept (`BETWEEN_REPS_MS`) so the file reads as one
//     piece per exercise rather than dozens of clips.
//   - one file per exercise, sent when the exercise ends (`app/api/session/therapy-video`, a signed upload straight to
//     the private bucket), timed on the body-point recording's clock (meta.segments, epoch ms);
//   - `MAX_THERAPY_SECONDS` at most per exercise (a long set stops filming, the session carries on).
// The server side checks the consent and the clinic setting again; the browser only decides when to film.
// ============================================================

export const THERAPY_BUCKET = "therapy-videos";
/** At most this much video per exercise (about 6 MB at 360p). */
export const MAX_THERAPY_SECONDS = 240;
/** Between reps the camera keeps filming for this long at rest (beyond it, the recorder pauses until the next rep). */
export const BETWEEN_REPS_MS = 6000;

export type FilmInput = {
  /** The rep machine's phase. */
  phase: string | null | undefined;
  /** The calibration lift's stage (ReachCheck), if one is running. */
  reach: string | null | undefined;
  /** When the last movement ended (a rep or the calibration), epoch ms, or null before the first. */
  lastMoveAt: number | null;
  now: number;
  present: boolean;
  placed: boolean;
  /** The exercise is complete, the session paused, ending or resting. */
  stopped: boolean;
};

const MOVING = new Set(["lifting", "top", "holding", "lowering"]);
const REACH_MOVING = new Set(["up", "hold", "down"]);

/** Whether the camera should be filming now. */
export function filming(f: FilmInput): boolean {
  if (f.stopped || !f.present || !f.placed) return false;
  if (MOVING.has(f.phase ?? "") || REACH_MOVING.has(f.reach ?? "")) return true;
  return f.lastMoveAt !== null && f.now - f.lastMoveAt < BETWEEN_REPS_MS;
}

/** True while a rep or the calibration lift is under way (for `lastMoveAt`). */
export const moving = (phase: string | null | undefined, reach: string | null | undefined) =>
  MOVING.has(phase ?? "") || REACH_MOVING.has(reach ?? "");

/** The file's place in the bucket: <clinic>/<session>/<exercise index>-<t>.<ext>. */
export function therapyVideoPath(clinicId: string, sessionId: string, index: number, t: number, ext: "webm" | "mp4"): string {
  return `${clinicId}/${sessionId}/${Math.max(0, Math.floor(index))}-${Math.floor(t)}.${ext}`;
}
export const pathPrefix = (clinicId: string, sessionId: string) => `${clinicId}/${sessionId}/`;

export type VideoRow = { id: string; session_id: string; exercise_index: number; slug: string | null; title: string | null; path: string; bytes: number; started_at: string; meta: unknown; expires_at: string | null };

/** The videos of one run of a session (a session_results row): those started between its start and its end. */
export function videosOfRun<T extends Pick<VideoRow, "session_id" | "started_at" | "exercise_index">>(
  videos: T[], run: { session_id: string; started_at: string | null; completed_at: string | null; created_at: string },
): T[] {
  const from = run.started_at ? Date.parse(run.started_at) - 60_000 : -Infinity;
  const to = Date.parse(run.completed_at ?? run.created_at) + 120_000;
  return videos
    .filter((v) => v.session_id === run.session_id && Date.parse(v.started_at) >= from && Date.parse(v.started_at) <= to)
    .sort((a, b) => Date.parse(a.started_at) - Date.parse(b.started_at));
}

export type ConsentState = { state: "none" | "active" | "withdrawn"; since: string | null; via: string | null };

/** The patient's session video consent from their consent rows (newest first wins). */
export function consentOf(rows: { kind: string; given_at: string; given_via?: string | null; withdrawn_at: string | null }[]): ConsentState {
  const mine = rows.filter((r) => r.kind === "session_video").sort((a, b) => Date.parse(b.given_at) - Date.parse(a.given_at))[0];
  if (!mine) return { state: "none", since: null, via: null };
  return mine.withdrawn_at
    ? { state: "withdrawn", since: mine.withdrawn_at, via: mine.given_via ?? null }
    : { state: "active", since: mine.given_at, via: mine.given_via ?? null };
}

export const VIA_WORDS: Record<string, string> = { paper: "signed on paper", verbal_witnessed: "said yes, with a witness", in_app: "agreed in their portal" };

export const mbOf = (bytes: number) => `${(bytes / 1e6).toFixed(1)} MB`;
export const secondsOf = (meta: unknown): number => {
  const m = meta as { recordedMs?: unknown } | null;
  return m && typeof m.recordedMs === "number" ? Math.round(m.recordedMs / 1000) : 0;
};
