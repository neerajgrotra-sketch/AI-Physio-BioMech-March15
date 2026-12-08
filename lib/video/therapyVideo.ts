// ============================================================
// lib/video/therapyVideo.ts — video of therapy sessions (v0.69.0, docs/SESSION_REVIEW.md step 4; pure)
// ============================================================
// Only with the patient's own consent (`session_video`, docs/consent/session-video-v1.md) and only when the clinic
// has turned on "Film therapy sessions" (Coach Lab `therapyVideo`). The recorder is the Record new one
// (lib/session/videoCapture.ts CaptureVideo: the camera picture copied to a small canvas, 15 frames a second); what
// changes is when it films and where the file goes:
//   - `filming`: the whole exercise, from its start to its end (since v0.72.0; before, only the movements), while
//     someone is in view; not the greeting, rests, walk-aways or pauses. Leena's figure and voice are kept beside it
//     (lib/replay/sessionTrack.ts, in each exercise's recording) for the physio's player.
//   - one file per exercise, sent when the exercise ends (`app/api/session/therapy-video`, a signed upload straight to
//     the private bucket), timed on the body-point recording's clock (meta.segments, epoch ms);
//   - `MAX_THERAPY_SECONDS` at most per exercise (a long set stops filming, the session carries on).
// The server side checks the consent and the clinic setting again; the browser only decides when to film.
// ============================================================

export const THERAPY_BUCKET = "therapy-videos";
/** At most this much video per exercise (about 10 MB at 360p, 18 MB at 480p: under MAX_VIDEO_BYTES). */
export const MAX_THERAPY_SECONDS = 420;
/** A patient out of view keeps being filmed this long (a lean out of the picture, a step away); then it pauses. */
export const AWAY_GRACE_MS = 5000;

export type FilmInput = {
  now: number;
  /** Someone is in view (the session's presence). */
  present: boolean;
  /** When someone was last in view, epoch ms, or null. */
  lastSeenAt: number | null;
  /** The exercise is complete, the session paused, ending or resting. */
  stopped: boolean;
};

/**
 * v0.72.0 (the owner: the video "has no meaning" without what Leena guided): films the whole exercise, from its
 * start (the explanation, the demonstration, placing, the calibration) to its end, while someone is in view (and
 * `AWAY_GRACE_MS` after). Until v0.71 it filmed only the movements, and the physio saw a patient lift with no idea why.
 */
export function filming(f: FilmInput): boolean {
  if (f.stopped) return false;
  return f.present || (f.lastSeenAt !== null && f.now - f.lastSeenAt < AWAY_GRACE_MS);
}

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
