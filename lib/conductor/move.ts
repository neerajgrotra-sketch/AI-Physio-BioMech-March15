// ============================================================
// lib/conductor/move.ts
// ============================================================
// A CoachMove: everything Leena does in one moment, chosen by one goal (docs/ARCHITECTURE.md E, "one CoachMove").
// The screen carries it out: the voice says `say`, the guide figure shows `guideLift`, the panel shows `caption`, the
// rep counter is held while `holdReps`.
// ============================================================

import type { VoiceSource } from "@/lib/voice/director";
import type { SessionState } from "./state";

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
};

export type CoachMove = {
  say?: CoachLine;
  /** Leena's demonstrating arm: 0 at rest .. 1 at the target. */
  guideLift?: number;
  caption?: string;
  holdReps?: boolean;
};
