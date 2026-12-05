// ============================================================
// lib/conductor/state.ts
// ============================================================
// The session state: one snapshot of what is true right now, built by the screen every frame and read by the
// conductor and its goals (docs/LEENA.md S3, docs/ARCHITECTURE.md L1). Goals decide from this alone, never from the
// screen's refs, so the same goals run in the browser and in the session simulator (simulator.ts).
//
// It starts with what the first goal, calibration, needs; each goal moved onto the conductor adds the fields it reads.
// ============================================================

import type { ReachSample } from "@/lib/session/reachCheck";

export type SessionState = {
  /** Clock, ms (the screen's Date.now(); the simulator's own clock). */
  t: number;
  voice: {
    /** Something is being said, waiting to be said, or on its way (`SpeechDirector.busy`). */
    busy: boolean;
  };
  /** The arm being measured: the exercise's metric on its own scale (null when not seen). */
  arm: {
    metric: number | null;
    /** The richer readings the quick check records (hand position, 3D form, sideways share). */
    sample: ReachSample;
  };
  /** A reflex has the floor (the wrong arm is up and being corrected): goals wait without moving on. */
  held: boolean;
};

export const EMPTY_SAMPLE: ReachSample = { off: null, straight: true, elev3d: null };
