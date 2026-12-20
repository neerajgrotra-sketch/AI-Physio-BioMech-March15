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
import type { Frame } from "@/lib/session/scanQuality";
import type { SetupInput } from "./goals/setup";
import type { FallInput } from "./goals/fall";
import type { StopInput } from "./goals/stop";
import type { OpeningInput } from "./goals/opening";
import type { ReentryInput } from "./goals/reentry";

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
  /** v0.80.0: placed where the camera can measure (the scan waits for it before scanning again); undefined = yes. */
  placed?: boolean;
  /** v0.80.0: for the scan goal: this frame's body points, and the lighting when the screen sampled it. */
  scan?: { frame: Frame; lighting: { brightness: number; contrast: number; glare?: number } | null; lookBusy?: boolean };
  /** v0.81.0: for the set-up goal (the first look, the stand question, placement). */
  setup?: SetupInput;
  /** v0.82.0: the fall check's input (the patient's frame, the I'm okay button). */
  fall?: FallInput;
  /** v0.83.0: the stop check's input (the patient's frame, the End session / Carry on buttons). */
  stop?: StopInput;
  /** docs/OPENING.md: the opening's own input (the intro once written). */
  opening?: OpeningInput;
  /** docs/OPENING.md step 4: placement lost after the reps opened (placed, the first problem, seen, posture). */
  reentry?: ReentryInput;
};

export const EMPTY_SAMPLE: ReachSample = { off: null, straight: true, elev3d: null };
