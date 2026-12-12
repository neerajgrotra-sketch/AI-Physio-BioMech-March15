// ============================================================
// lib/conductor/goals/stop.ts
// ============================================================
// The stop signal, live (v0.83.0, BACKLOG.md "A stop signal", docs/LEENA.md S4): arms crossed over the chest and held
// (lib/safety/stopSignal.ts) PAUSE at once, then Leena confirms. "Pause first, then confirm": a false alarm costs a few
// seconds, a missed stop could cost an injury.
//
// She asks over anything being said: "Do you want to stop? Keep your arms crossed to end the session, or put them down
// to carry on." Once the ask has been heard (`heard`: the voice went quiet after it, or `HEARD_MAX_MS`):
//   - arms still crossed for `CONFIRM_MS` 3 s (a brief tracking gap forgiven) -> end ("we'll stop here", saved to finish
//     later, reason stop_signal);
//   - arms down, the patient seen, for `UNCROSS_MS` 1 s -> carry on.
// The screen's End session / Carry on buttons answer it at any time. Unanswered, she asks again every `RETRY_MS`.
// The reps are held throughout. Below the fall check (a possible fall is asked about first).
// Pure: stop.test.ts, through the simulator.
// ============================================================

import type { Goal } from "../goal";
import type { CoachMove } from "../move";
import type { SessionState } from "../state";
import type { PoseFrame } from "@/lib/types/pose";
import { crossRead, GAP_MS } from "@/lib/safety/stopSignal";

export const STOP = "stop_check";
export const CONFIRM_MS = 3000;
export const UNCROSS_MS = 1000;
export const HEARD_MAX_MS = 10000;
export const RETRY_MS = 20000;

export const STOP_ASK_LINE = "Do you want to stop? Keep your arms crossed to end the session, or put them down to carry on.";
export const STOP_RETRY_LINE = "Would you like to stop? Keep your arms crossed to finish, or press Carry on.";
export const STOP_END_LINE = "Okay, we'll stop here. I've saved your session, so you can finish it another time.";
export const STOP_CARRY_LINE = "Okay, let's carry on.";
export const STOP_LINES = [STOP_ASK_LINE, STOP_RETRY_LINE, STOP_END_LINE, STOP_CARRY_LINE];
/** Said once as the camera comes on when the clinic has the stop signal on. */
export const STOP_TELL_LINE = "If you ever want to stop, cross your arms over your chest and hold them there.";

export type StopChoice = "end" | "carry";
export type StopInput = { frame: PoseFrame | null; click: StopChoice | null };
export type StopView = { confirm: number; heard: boolean; since: number };
export type StopAnswer = { choice: StopChoice; by: "arms" | "button"; at: number };

export class StopGoal implements Goal {
  readonly id = STOP;
  readonly priority = 90;
  private start: number | null = null;
  private askedAt: number | null = null;
  private sawBusy = false;
  private heardAt: number | null = null;
  private lastSaid = 0;
  private crossedSince: number | null = null;
  private lastCrossed = -Infinity;
  private downSince: number | null = null;
  private confirm = 0;
  private answered: StopAnswer | null = null;

  get view(): StopView { return { confirm: this.confirm, heard: this.heardAt !== null, since: this.start ?? 0 }; }
  get answer(): StopAnswer | null { return this.answered; }

  private finish(choice: StopChoice, by: StopAnswer["by"], now: number): CoachMove {
    this.answered = { choice, by, at: now };
    this.confirm = choice === "end" ? 1 : 0;
    const secs = ((now - (this.start ?? now)) / 1000).toFixed(1);
    return {
      holdReps: true,
      say: { text: choice === "end" ? STOP_END_LINE : STOP_CARRY_LINE, source: "system", urgent: true, kind: choice, key: `stop_${choice}` },
      events: [{ kind: "stop_log", text: `${choice === "end" ? "ending the session" : "carrying on"} (${by === "arms" ? choice === "end" ? "arms kept crossed" : "arms down" : "the button"}) after ${secs} s` }],
    };
  }

  step(s: SessionState): CoachMove | null {
    const now = s.t;
    this.start ??= now;
    if (this.answered) return null;
    const inp = s.stop;
    if (this.askedAt === null) {
      this.askedAt = now;
      this.lastSaid = now;
      return { holdReps: true, say: { text: STOP_ASK_LINE, source: "system", urgent: true, kind: "ask", key: "stop_ask" },
        events: [{ kind: "stop_log", text: "arms crossed: paused, asked if they want to stop" }] };
    }
    if (inp?.click) return this.finish(inp.click, "button", now);
    // Heard: the voice was busy with the ask and is quiet again (or long enough has passed).
    if (s.voice.busy) this.sawBusy = true;
    if (this.heardAt === null && ((this.sawBusy && !s.voice.busy) || now - this.askedAt >= HEARD_MAX_MS)) this.heardAt = now;
    const r = crossRead(inp?.frame ?? null);
    if (r.crossed) {
      if (this.crossedSince === null || now - this.lastCrossed > GAP_MS) this.crossedSince = now;
      this.lastCrossed = now;
      this.downSince = null;
    } else {
      if (now - this.lastCrossed > GAP_MS) this.crossedSince = null;
      // Down counts only while the patient is seen (the arms readable), not while out of view.
      if (r.past !== null) this.downSince ??= now; else this.downSince = null;
    }
    if (this.heardAt !== null) {
      const from = this.crossedSince === null ? null : Math.max(this.crossedSince, this.heardAt);
      this.confirm = from === null ? 0 : Math.min(1, (now - from) / CONFIRM_MS);
      if (this.confirm >= 1) return this.finish("end", "arms", now);
      if (this.downSince !== null && now - Math.max(this.downSince, this.heardAt) >= UNCROSS_MS) return this.finish("carry", "arms", now);
    }
    if (!s.voice.busy && now - this.lastSaid >= RETRY_MS) {
      this.lastSaid = now;
      return { holdReps: true, say: { text: STOP_RETRY_LINE, source: "system", kind: "retry", key: "stop_retry" },
        events: [{ kind: "stop_log", text: `no answer after ${((now - this.start) / 1000).toFixed(0)} s: asked again` }] };
    }
    return { holdReps: true };
  }

  done(): boolean { return this.answered !== null; }

  outcome(): string {
    const a = this.answered;
    if (!a) return "stop signal: not answered";
    return `stop signal: ${a.choice === "end" ? "ended" : "carried on"} by ${a.by} after ${((a.at - (this.start ?? a.at)) / 1000).toFixed(1)} s`;
  }
}
