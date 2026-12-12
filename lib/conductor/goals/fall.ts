// ============================================================
// lib/conductor/goals/fall.ts
// ============================================================
// After a possible fall (lib/safety/fallWatch.ts): pause and ask (v0.82.0, docs/LEENA.md S4, the owner's decision 4).
// Leena asks at once, over anything being said, "Are you all right?…"; the reps are held; the screen shows the
// question, an I'm okay button and that they should call someone, or emergency services, if they need help. A raised
// hand (held, `HandRaise`) or the button answers it; she thanks them and the session carries on (placed again first,
// as after any move). Unanswered, she asks again every `RETRY_MS` while the voice is quiet, in turn with other words
// (the voice won't repeat a system line within 20 s). Nothing else: Rehably is not a safety device, so it never calls
// anyone (BACKLOG.md "Alerting someone after a possible fall", parked) and never ends the session by itself.
// Highest priority of the goals: while it is open no other goal is stepped.
// Pure: fall.test.ts, through the simulator.
// ============================================================

import type { Goal } from "../goal";
import type { CoachMove } from "../move";
import type { SessionState } from "../state";
import type { PoseFrame } from "@/lib/types/pose";
import type { FallEvent } from "@/lib/safety/fallWatch";
import { HandRaise } from "@/lib/session/handRaise";

export const FALL = "fall_check";
export const RETRY_MS = 20000;

export const FALL_ASK_LINE = "Are you all right? If you're okay, raise a hand, or press I'm okay on the screen.";
export const FALL_RETRY_LINES = [
  "Are you okay? Raise a hand, or press I'm okay, when you're ready.",
  "I've paused your session. If you need help, please call someone. When you're okay, raise a hand or press I'm okay.",
];
export const FALL_OK_LINE = "Thank you. Take your time. We'll carry on when you're ready.";
export const FALL_LINES = [FALL_ASK_LINE, ...FALL_RETRY_LINES, FALL_OK_LINE];

export type FallInput = { frame: PoseFrame | null; click: boolean };
export type FallView = { raise: number; since: number };

export class FallGoal implements Goal {
  readonly id = FALL;
  readonly priority = 95;
  private asked = false;
  private lastSaid = 0;
  private retries = 0;
  private hand = new HandRaise(false);
  private answered: { by: "hand" | "button"; at: number } | null = null;
  private start: number | null = null;
  private raise = 0;

  constructor(readonly event: FallEvent) {}

  get view(): FallView { return { raise: this.raise, since: this.start ?? 0 }; }
  get answer() { return this.answered; }

  step(s: SessionState): CoachMove | null {
    const now = s.t;
    this.start ??= now;
    const f = s.fall;
    if (!this.asked) {
      this.asked = true;
      this.lastSaid = now;
      return { holdReps: true, say: { text: FALL_ASK_LINE, source: "system", urgent: true, kind: "ask", key: "fall_ask" },
        events: [{ kind: "fall_log", text: "asked: are you all right?" }] };
    }
    if (this.answered) return null;
    const r = this.hand.update(now, f?.frame ?? null);
    this.raise = r.progress;
    if (r.raised || f?.click) {
      this.answered = { by: r.raised ? "hand" : "button", at: now };
      return { holdReps: true, say: { text: FALL_OK_LINE, source: "system", urgent: true, kind: "ok", key: "fall_ok" },
        events: [{ kind: "fall_log", text: `answered okay (${this.answered.by}) after ${((now - this.start) / 1000).toFixed(1)} s` }] };
    }
    if (!s.voice.busy && now - this.lastSaid >= RETRY_MS) {
      const text = FALL_RETRY_LINES[this.retries % FALL_RETRY_LINES.length];
      this.retries += 1;
      this.lastSaid = now;
      return { holdReps: true, say: { text, source: "system", kind: "retry", key: "fall_retry" },
        events: [{ kind: "fall_log", text: `no answer after ${((now - this.start) / 1000).toFixed(0)} s: asked again` }] };
    }
    return { holdReps: true };
  }

  done(): boolean { return this.answered !== null; }

  outcome(): string {
    const a = this.answered;
    return a ? `possible fall (${this.event.kind}): answered okay by ${a.by} after ${((a.at - (this.start ?? a.at)) / 1000).toFixed(1)} s`
      : `possible fall (${this.event.kind}): not answered`;
  }
}
