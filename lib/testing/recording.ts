// ============================================================
// lib/testing/recording.ts
// ============================================================
// Real sessions, recorded so they can be replayed as tests (v0.16.0, the
// rebuild's step 4).
//
// Until now every change was first tested by the owner standing in front of
// the camera; a fix for one run could quietly break the last. The rep loop
// (useInferenceLoop) now records, per exercise, what it saw each frame: the
// 17 landmarks (x, y, score), BlazePose's 3D arm reading, and the gates the
// screen set (placed, rep hold, frozen), plus the prescription it started
// from, the clinic's form settings, and the reps it counted live. The screen
// uploads each exercise when it ends (app/api/session/recording). Replayed
// through the same steps (replayRecording, lib/testing/replay.ts), a
// recording must give the same reps and the same failure reasons:
// lib/testing/recordings.test.ts checks every file in lib/testing/recordings.
// No images are recorded, only body points.
// Pure: no browser.
// ============================================================

import type { ExercisePrescription } from "@/lib/types/exercise";
import type { LandmarkName, PoseFrame } from "@/lib/types/pose";
import type { Arm3D } from "@/lib/biomechanics/world3d";
import type { Tracks } from "@/lib/replay/sessionTrack";

export const RECORDING_VERSION = 1;

/** The order landmarks are stored in. Never reorder: old recordings depend on it. */
export const REC_LANDMARKS: LandmarkName[] = [
  "nose", "left_eye", "right_eye", "left_ear", "right_ear", "left_shoulder", "right_shoulder", "left_elbow",
  "right_elbow", "left_wrist", "right_wrist", "left_hip", "right_hip", "left_knee", "right_knee", "left_ankle", "right_ankle",
];

// v0.125.0: `people` (not sure who the patient is) apart from `frozen`; before, `frozen` held both.
export const FLAG = { person: 1, positioned: 2, repHold: 4, frozen: 8, people: 16 } as const;

export type RecEvent = { t: number; kind: "rep" | "fail"; reason?: string | null };

/**
 * One exercise. Frames are arrays, to keep the file small:
 * [t (ms since start), flags, width, height, then per landmark x*1e4, y*1e4, score*100 (-1 = missing),
 *  then the 3D arms: right elev, plane, elbow, left elev, plane, elbow (-999 = none)].
 */
export type Recording = {
  v: number;
  app: string;
  sessionId: string | null;
  index: number;
  slug: string;
  startedAt: number;           // epoch ms
  prescription: ExercisePrescription;
  settings: {
    maxPlaneDeg: number; holdSlipMs: number;
    // v0.16.2: each arm's form references from the range check (absent in older recordings)
    forwardRef?: { right: number | null; left: number | null };
    straightRef?: { right: number | null; left: number | null };
    // v0.77.0: the abduction references and the resting place's settle time (absent before: none and the default)
    sideRef?: { right: number | null; left: number | null };
    restSettleMs?: number;
    easeFloorPct?: number; // v0.78.0
    struggleOn?: boolean; // v0.88.0 (absent before: off)
    bendArmUp?: boolean; // v0.111.0 (absent before: off)
    bendArmOver?: boolean; // v0.124.0 (absent before: off)
    bendOverLine?: number; // v0.130.0 (absent before: 0.55)
    bendOverFloor?: number; // v0.130.0 (absent before: 0.4)
    // v0.133.0: the struggle numbers (absent before: the built-in ones, lib/coaching/struggle.ts)
    struggleStallMs?: number; struggleMaxEases?: number; breatherMs?: number;
    struggleFewerAfter?: number; struggleMaxFewer?: number; struggleMoveOnAfter?: number;
    // v0.135.0: the body upright in arm raises (absent before: not judged)
    uprightTiltDeg?: number; uprightLeanDeg?: number;
    // v0.166.0: graded reps and the live target (absent before: off, lib/coaching/grade.ts)
    gradeOn?: boolean; grade?: Record<string, number | boolean>;
  };
  frames: number[][];
  live: { events: RecEvent[]; repCount: number };
  /** v0.61.0: the pose model that made it (lib/library/recordingContext.ts POSE_MODELS; absent before: the single one). */
  model?: string;
  /** v0.72.0: what Leena did and said during it, relative to `startedAt` (lib/replay/sessionTrack.ts; the screen adds it on upload). */
  tracks?: Tracks;
};

const NONE = -999;
const r1 = (x: number) => Math.round(x * 10) / 10;

export class Recorder {
  private rec: Recording;
  private t0: number;
  constructor(o: { app: string; sessionId: string | null; index: number; prescription: ExercisePrescription;
    settings: Recording["settings"]; nowMs: number; model?: string }) {
    this.t0 = o.nowMs;
    this.rec = {
      v: RECORDING_VERSION, app: o.app, sessionId: o.sessionId, index: o.index, slug: o.prescription.id ?? "",
      startedAt: o.nowMs, prescription: structuredClone(o.prescription), settings: o.settings, frames: [],
      live: { events: [], repCount: 0 },
      ...(o.model ? { model: o.model } : {}),
    };
  }

  get slug() { return this.rec.slug; }
  /** The form settings in force (the screen may set the patient's after the first frame). */
  settings(s: Recording["settings"]) { this.rec.settings = s; }
  get frameCount() { return this.rec.frames.length; }
  get eventCount() { return this.rec.live.events.length; }

  frame(nowMs: number, f: PoseFrame, w: { right: Arm3D | null; left: Arm3D | null },
    gates: { positioned: boolean; repHold: boolean; frozen: boolean; people?: boolean },
    knees?: { right: number | null; left: number | null }) {
    const flags = (f.personDetected ? FLAG.person : 0) | (gates.positioned ? FLAG.positioned : 0) |
      (gates.repHold ? FLAG.repHold : 0) | (gates.frozen ? FLAG.frozen : 0) | (gates.people ? FLAG.people : 0);
    const row: number[] = [Math.round(nowMs - this.t0), flags, f.sourceWidth ?? 0, f.sourceHeight ?? 0];
    for (const name of REC_LANDMARKS) {
      const p = f.landmarks[name];
      if (!p) row.push(0, 0, -1);
      else row.push(Math.round(p.x * 1e4), Math.round(p.y * 1e4), Math.round((p.score ?? 1) * 100));
    }
    for (const a of [w.right, w.left]) {
      if (!a) row.push(NONE, NONE, NONE);
      else row.push(r1(a.elevDeg), a.planeDeg === null ? NONE : r1(a.planeDeg), a.elbowDeg === null ? NONE : r1(a.elbowDeg));
    }
    // v0.156.0: the 3D knees, right then left (rows before it end at the arms).
    if (knees) for (const v of [knees.right, knees.left]) row.push(v === null ? NONE : r1(v));
    this.rec.frames.push(row);
  }

  event(nowMs: number, kind: RecEvent["kind"], reason: string | null, repCount: number) {
    this.rec.live.events.push({ t: Math.round(nowMs - this.t0), kind, ...(kind === "fail" ? { reason } : {}) });
    this.rec.live.repCount = repCount;
  }

  finish(): Recording { return this.rec; }
}

export type DecodedFrame = {
  frame: PoseFrame;
  world3d: { right: Arm3D | null; left: Arm3D | null };
  /** v0.156.0: the 3D knee angles (null in older recordings). */
  knee3d: { right: number | null; left: number | null };
  positioned: boolean;
  repHold: boolean;
  frozen: boolean;
  /** v0.125.0: not sure who the patient is (false in older recordings, where `frozen` held it). */
  people: boolean;
};

export function decodeFrames(rec: Recording): DecodedFrame[] {
  const nL = REC_LANDMARKS.length;
  return rec.frames.map((row) => {
    const [t, flags, w, h] = row;
    const landmarks: PoseFrame["landmarks"] = {};
    REC_LANDMARKS.forEach((name, i) => {
      const s = row[4 + i * 3 + 2];
      if (s >= 0) landmarks[name] = { x: row[4 + i * 3] / 1e4, y: row[4 + i * 3 + 1] / 1e4, score: s / 100 };
    });
    const a = 4 + nL * 3;
    const arm = (o: number): Arm3D | null =>
      row[o] === NONE ? null : { elevDeg: row[o], planeDeg: row[o + 1] === NONE ? null : row[o + 1], elbowDeg: row[o + 2] === NONE ? null : row[o + 2] };
    return {
      frame: { timestamp: t, landmarks, personDetected: (flags & FLAG.person) !== 0, sourceWidth: w || undefined, sourceHeight: h || undefined },
      world3d: { right: arm(a), left: arm(a + 3) },
      knee3d: { right: row.length > a + 6 && row[a + 6] !== NONE ? row[a + 6] : null, left: row.length > a + 7 && row[a + 7] !== NONE ? row[a + 7] : null },
      positioned: (flags & FLAG.positioned) !== 0,
      repHold: (flags & FLAG.repHold) !== 0,
      frozen: (flags & FLAG.frozen) !== 0,
      people: (flags & FLAG.people) !== 0,
    };
  });
}
