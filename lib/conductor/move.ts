// ============================================================
// lib/conductor/move.ts
// ============================================================
// A CoachMove: everything Leena does in one moment, chosen by one goal (docs/ARCHITECTURE.md E, "one CoachMove").
// The screen carries it out: the voice says `say`, the guide figure shows `guideLift`, the panel shows `caption`, the
// rep counter is held while `holdReps`.
// ============================================================

import type { VoiceSource } from "@/lib/voice/director";
import type { SessionState } from "./state";
import type { ScanSummary } from "@/lib/session/scanQuality";

export type CoachLine = {
  text: string;
  source: VoiceSource;
  /** Say it at once: over anything lower still playing, and over this part's own earlier line (`cutOwn`). */
  urgent?: boolean;
  maxWaitMs?: number;
  /**
   * Asked again with the latest state as the line is about to start playing (the voice may be busy for a while).
   * False drops it: a line chosen for one moment is never said in another (run A-6853436F: "and slowly down" was
   * still being said with the arms already down).
   */
  validWhile?: (s: SessionState) => boolean;
  /** Short name for the log ("down", "invite"). */
  kind?: string;
  /** The voice's key: the same instruction in other words isn't repeated (lib/voice/director.ts). */
  key?: string;
};

/** What happened in a goal that the screen acts on (draw the scan, record what it found). v0.80.0. */
export type MoveEvent =
  | { kind: "scan_start"; ms: number; why: string }
  | { kind: "scan_end"; summary: ScanSummary; next: "done" | "retry" }
  /** v0.81.0, the set-up goal: a line for the log, and placement (holding still) to start over. */
  | { kind: "setup_log"; tag: string; text: string }
  | { kind: "setup_restart" }
  /** v0.93.1: the stand question can't tell sitting from standing: Leena's look at one still picture is wanted. */
  | { kind: "posture_look" }
  /** v0.82.0, the fall check: a line for the log. */
  | { kind: "fall_log"; text: string }
  /** v0.83.0, the stop signal: a line for the log. */
  | { kind: "stop_log"; text: string }
  /** docs/OPENING.md step 3: the opening asks the screen for the exercise intro, and says the reps open. */
  | { kind: "opening_intro" }
  | { kind: "opening_open" }
  /** v0.109.1: the patient started the movement before the intro was said: the screen stops the words still going. */
  | { kind: "opening_started" }
  /** docs/OPENING.md step 4 (v0.107.0), placement lost after the reps opened: placed again, and the reps open. */
  | { kind: "reentry_placed" }
  | { kind: "reentry_open" };

export type CoachMove = {
  say?: CoachLine;
  /** Leena's demonstrating arm: 0 at rest .. 1 at the target. */
  guideLift?: number;
  caption?: string;
  holdReps?: boolean;
  events?: MoveEvent[];
};
