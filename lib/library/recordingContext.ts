// ============================================================
// lib/library/recordingContext.ts
// ============================================================
// The Movement Library's facts about one recording (docs/ARCHITECTURE.md D4): the context it was made in, taken from
// the recording itself (lib/testing/recording.ts) when it arrives, and where its file lives in Storage.
// Context, not identity: nothing here names the person; the device is reduced to a coarse class, never the raw user
// agent. Stored as session_recordings.context (migration 20261203000000_movement_library.sql).
// Pure. Tested by recordingContext.test.ts.
// ============================================================

import type { Recording } from "@/lib/testing/recording";
import { postureSeen, type PostureSeen, type SeenPosture } from "@/lib/library/seenPosture";

/** The pose model the browser runs (lib/pose/createPoseDetector.ts): the single-person BlazePose, the default for
 *  recordings that don't say. v0.57.0: the recording says which (`Recording.model`), one of `POSE_MODELS`. */
export const POSE_MODEL = "blazepose-mediapipe-full";
export const POSE_MODELS = { single: POSE_MODEL, multi: "pose-landmarker-full" } as const;

export const RECORDINGS_BUCKET = "recordings";

export type DeviceClass = { kind: "mobile" | "tablet" | "desktop"; os: string; browser: string };

export type RecordingContext = {
  /** The app's version label (e.g. "v0.36.2 · 4833b73"), and the recording format. */
  app: string;
  format: number;
  poseModel: string;
  device?: DeviceClass;
  /** The posture and camera view the prescription asked for, and the side. */
  posture?: string;
  /** v0.41.0: the posture the camera saw (seenPosture.ts), and the shares behind it. */
  seenPosture?: SeenPosture | null;
  seen?: Omit<PostureSeen, "posture">;
  camera?: string;
  side?: string;
  metric?: string;
  /** The patient's own numbers in force: target, start and finish lines, reps, hold. */
  target?: number;
  start?: number;
  finish?: number;
  reps?: number;
  holdMs?: number;
  tolerances?: Record<string, number> | null;
  /** The form settings and per-arm references the session used. */
  settings?: Recording["settings"];
  /** What the session counted live. */
  live?: { reps: number; misses: number };
  frames: number;
  durationMs?: number;
};

const num = (x: unknown): number | undefined => (typeof x === "number" && Number.isFinite(x) ? x : undefined);
const str = (x: unknown): string | undefined => (typeof x === "string" && x ? x.slice(0, 60) : undefined);

/** A coarse device class from a user agent: enough to compare set-ups, not enough to single anyone out. */
export function deviceClass(ua: string | null | undefined): DeviceClass | undefined {
  if (!ua) return undefined;
  const os = /iPad|iPhone|iPod/.test(ua) ? "ios"
    : /Android/.test(ua) ? "android"
    : /Mac OS X|Macintosh/.test(ua) ? "macos"
    : /Windows/.test(ua) ? "windows"
    : /CrOS/.test(ua) ? "chromeos"
    : /Linux/.test(ua) ? "linux" : "other";
  const browser = /Edg\//.test(ua) ? "edge"
    : /OPR\//.test(ua) ? "opera"
    : /Firefox\//.test(ua) ? "firefox"
    : /Chrome\/|CriOS\//.test(ua) ? "chrome"
    : /Safari\//.test(ua) ? "safari" : "other";
  const kind = /iPad|Tablet/.test(ua) || (os === "android" && !/Mobile/.test(ua)) ? "tablet"
    : /Mobi|iPhone|iPod/.test(ua) ? "mobile" : "desktop";
  return { kind, os, browser };
}

/** The context of a recording as it arrives. Tolerant of older recordings and missing fields. */
export function contextOf(rec: Partial<Recording>, userAgent?: string | null): RecordingContext {
  const p = (rec.prescription ?? {}) as Partial<Recording["prescription"]>;
  const frames = Array.isArray(rec.frames) ? rec.frames : [];
  const events = rec.live?.events ?? [];
  const lastT = frames.length ? num(frames[frames.length - 1]?.[0]) : undefined;
  const seen = frames.length ? postureSeen({ frames }) : null;
  const ctx: RecordingContext = {
    app: str(rec.app) ?? "",
    format: num(rec.v) ?? 0,
    poseModel: rec.model === POSE_MODELS.multi ? POSE_MODELS.multi : POSE_MODEL,
    device: deviceClass(userAgent),
    posture: str(p.posture),
    seenPosture: seen ? seen.posture : undefined,
    seen: seen ? { seated: seen.seated, standing: seen.standing, unknown: seen.unknown, read: seen.read } : undefined,
    camera: str(p.camera),
    side: str(p.side),
    metric: str(p.target?.metric),
    target: num(p.target?.targetValue) ?? num(p.targetThreshold),
    start: num(p.startThreshold),
    finish: num(p.finishThreshold),
    reps: num(p.repTarget),
    holdMs: p.hold ? (p.hold.required ? num(p.hold.durationMs) : 0) : undefined,
    tolerances: p.tolerances ?? null,
    settings: rec.settings,
    live: { reps: events.filter((e) => e.kind === "rep").length, misses: events.filter((e) => e.kind === "fail").length },
    frames: frames.length,
    durationMs: lastT,
  };
  // Leave out what is unknown, so the stored JSON says only what was seen.
  for (const k of Object.keys(ctx) as (keyof RecordingContext)[]) if (ctx[k] === undefined) delete ctx[k];
  return ctx;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Where a recording's file lives in the bucket: the clinic's folder (Storage RLS reads it) and the row's id. */
export function storagePathFor(clinicId: string, recordingId: string, encoding: "gzip" | "json" = "gzip"): string {
  if (!UUID.test(clinicId) || !UUID.test(recordingId)) throw new Error("storagePathFor: ids must be uuids");
  return `${clinicId.toLowerCase()}/${recordingId.toLowerCase()}.${encoding === "gzip" ? "json.gz" : "json"}`;
}
