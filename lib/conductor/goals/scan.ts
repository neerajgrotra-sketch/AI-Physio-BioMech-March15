// ============================================================
// lib/conductor/goals/scan.ts
// ============================================================
// The second goal on the conductor (docs/LEENA.md S3, "Still to come: the group scans"): a station's spoken body scan,
// for exercises with no arm quick check (knees, sit to stand, a re-check). Until v0.80.0 SessionRunner ran it from
// refs and timers; now this goal owns the words, the timing and the reps' hold, and the screen only draws it.
//
//   ask    "Now a quick calibration… just hold still" (urgent). The scan starts once she has said it, not as she
//          starts (v0.80.0: the 3 s scan used to start with the line and was over before the 5-6 s line ended, so
//          "Got it" came straight after "hold still"); at the latest `ASK_MAX_MS` after asking.
//   scan   `ms` of frames into ScanQuality (body points seen, jitter, lighting). The measured joint moving more than
//          STILL_DEG restarts it with SCAN_STILL_LINE (at most MAX_STILL_RESTARTS times; scanHold.ts).
//   end    good or fair: "Got it, I can see you clearly." Poor, with a retry left: the advice (or the screen's look,
//          `lookFor`), then `RETRY_MS` and, once placed again, the scan once more (ask again). Poor with no retry: taken.
// The reps stay held (`holdReps`) until the goal is reached. Events tell the screen when to draw the scan and what
// it found (`scan_start`, `scan_end`). Pure; tested by scan.test.ts and the simulator.
// ============================================================

import type { Goal } from "../goal";
import type { CoachLine, CoachMove, MoveEvent } from "../move";
import type { SessionState } from "../state";
import { SCAN_AGAIN_LINE, SCAN_DONE_LINE, SCAN_START_LINE, ScanQuality, type ScanSummary } from "@/lib/session/scanQuality";
import { SCAN_STILL_AGAIN_LINE, SCAN_STILL_LINE, ScanStill } from "@/lib/session/scanHold";
import type { ScanGroup } from "@/lib/session/scanPlan";

export const SCAN = "scan";
export const SCAN_MS = 3000;        // the scan itself (the same as the overlay's SCAN_MS)
export const ASK_MAX_MS = 9000;     // the scan starts by this long after asking, even if the voice is still busy
export const RETRY_MS = 7000;       // after a poor scan's advice, before scanning again

type Phase = "ask" | "asking" | "scan" | "wait" | "done";

export type ScanOptions = {
  group: ScanGroup;
  /** Why (for the log): "placed, side:right (exercise 3)". */
  why: string;
  aspect?: number;
  ms?: number;
  /** A poor scan may be scanned again (ScanPlan.retryPoor: once per station). Asked when a scan is poor. */
  retryPoor?: () => boolean;
  /** The screen takes over the words for a poor scan (a look at the room); false: the goal says the advice. */
  lookFor?: (s: ScanSummary) => boolean;
};

export class ScanGoal implements Goal {
  readonly id = SCAN;
  readonly priority = 55;
  private phase: Phase = "ask";
  private askedAt = 0;
  private scanAt = 0;
  private waitFrom = 0;
  private q: ScanQuality;
  private still = new ScanStill();
  private results: ScanSummary[] = [];
  private why: string;
  private asks = 0;

  constructor(readonly o: ScanOptions) {
    this.why = o.why;
    this.q = new ScanQuality(o.group, o.why, o.aspect);
    this.still.reset();
  }

  get ms() { return this.o.ms ?? SCAN_MS; }
  /** Every scan this goal ran (a retry adds one). */
  get summaries(): ScanSummary[] { return this.results; }
  get stage(): Phase { return this.phase; }

  step(s: SessionState): CoachMove {
    const move: CoachMove = { holdReps: true, caption: this.caption() };
    const events: MoveEvent[] = [];
    switch (this.phase) {
      case "ask": {
        if (s.held) break;
        this.askedAt = s.t;
        this.phase = "asking";
        move.say = this.line(this.asks++ ? SCAN_AGAIN_LINE : SCAN_START_LINE, "scan_ask", true);
        break;
      }
      case "asking": {
        // Scan once the ask has been said (the voice quiet), or ASK_MAX_MS on.
        if (s.voice.busy && s.t - this.askedAt < ASK_MAX_MS) break;
        this.begin(s.t, events);
        break;
      }
      case "scan": {
        if (this.still.add(s.arm.metric)) {
          // Moved: say so and scan again from now.
          move.say = this.line(this.still.restartCount > 1 ? SCAN_STILL_AGAIN_LINE : SCAN_STILL_LINE, "scan_still", true);
          this.why = `again, kept still (${this.o.why})`;
          this.begin(s.t, events);
          break;
        }
        if (s.t < this.scanAt + this.ms) {
          this.q.addFrame(s.scan?.frame ?? null);
          this.q.addLighting(s.scan?.lighting ?? null);
          break;
        }
        const sum = this.q.summary();
        this.results.push(sum);
        if (sum.rating === "poor" && sum.advice && (this.o.retryPoor?.() ?? false)) {
          events.push({ kind: "scan_end", summary: sum, next: "retry" });
          if (!this.o.lookFor?.(sum)) move.say = { text: sum.advice, source: "system", kind: "scan_advice" };
          this.phase = "wait";
          this.waitFrom = s.t;
        } else {
          events.push({ kind: "scan_end", summary: sum, next: "done" });
          move.say = { text: SCAN_DONE_LINE, source: "system", kind: "scan_done" };
          this.phase = "done";
        }
        break;
      }
      case "wait": {
        // After the advice: a while to fix it, and placed again, then ask once more.
        if (s.t - this.waitFrom >= RETRY_MS && s.placed !== false && !s.voice.busy) {
          this.why = `again after a poor scan (${this.o.why})`;
          this.still.reset();
          this.phase = "ask";
        }
        break;
      }
    }
    if (events.length) move.events = events;
    return move;
  }

  done(): boolean { return this.phase === "done"; }

  /** v0.99.0 (docs/LEENA.md Part 7 A2): the start budget ran out: the scan ends with what it has. False if already done. */
  timeUp(): boolean {
    if (this.phase === "done") return false;
    this.phase = "done";
    this.outOfTime = true;
    return true;
  }
  private outOfTime = false;

  outcome(): string {
    const r = this.results[this.results.length - 1];
    if (this.outOfTime) return `ended by the start's time limit${r ? ` (last scan ${r.rating})` : ""}`;
    return r ? `${r.rating} · seen ${r.seenPct}% · lighting ${r.lighting}${this.results.length > 1 ? ` (${this.results.length} scans)` : ""}` : "no scan";
  }

  caption(): string {
    return this.phase === "scan" ? "Scanning · keep still" : this.phase === "wait" ? "Let's fix that, then scan again" : "Calibration · hold still";
  }

  private begin(t: number, events: MoveEvent[]) {
    this.phase = "scan";
    this.scanAt = t;
    this.q = new ScanQuality(this.o.group, this.why, this.o.aspect);
    this.still.start(); // the range starts again (a restart for moving keeps ScanStill's restart count)
    events.push({ kind: "scan_start", ms: this.ms, why: this.why });
  }

  private line(text: string, kind: string, urgent: boolean): CoachLine {
    // "Hold still" and "keep still" fit only while the scan hasn't ended.
    return { text, source: "system", kind, urgent, validWhile: () => this.phase === "asking" || this.phase === "scan" };
  }
}
