// ============================================================
// lib/session/stuckExplain.ts
// ============================================================
// v0.127.0 (the owner, 19 Dec: "if Leena is not able to get the exercise started, having trouble, I need it to be
// able to explain and make a record and say it"). Until now a hold that kept a trying patient from being counted
// (placement, calibration, the reps held while she talks...) was silent, and so was an exercise where nothing was
// ever counted: the patient kept trying, and nobody knew why.
//
// Two moments, always recorded; one explanation at a time (at most every EXPLAIN_EVERY_MS, the most basic hold first,
// `HOLD_ORDER`), and each line said at most SAY_MAX times an exercise:
//   - a hold: the patient has tried STUCK_TRIED_MS while one hold held the reps (since it was last explained):
//     Leena says why she isn't counting and what she needs (`HOLD_LINES`). Holds whose own flow already says it
//     (standing in a seated exercise, safety) are recorded, not said twice.
//   - nothing counted: the reps open (no hold on) for NOT_STARTED_MS before any rep is counted or missed: she says so and
//     asks for one slowly; the record says why (the movement's highest reading against the start line).
// Pure: stuckExplain.test.ts. SessionRunner says the line and logs the record (NOT COUNTING; STUCK is the set-up's own look, lib/setup/stuck.ts), which the setup report shows.
// ============================================================

import { HOLD_WORDS, type HoldReason } from "@/lib/session/stallWatch";
import { TUNING, TUNING_DEFAULTS } from "@/lib/coach/tuning";

/** Defaults; the live values are the Coach Lab's (lib/coach/tuning.ts). */
export const STUCK_TRIED_MS = TUNING_DEFAULTS.stuckTriedMs;
export const NOT_STARTED_MS = TUNING_DEFAULTS.notStartedMs;
export const EXPLAIN_EVERY_MS = TUNING_DEFAULTS.explainEveryMs;
/** Each line is said at most this often in an exercise; after that it is only recorded. */
export const SAY_MAX = TUNING_DEFAULTS.sayMax;
/** With several holds on, the most basic is explained (out of view first: nothing else matters until they're seen). */
export const HOLD_ORDER: HoldReason[] = ["safety", "away", "standing", "people", "reposition", "placement", "scan", "setup", "calibration", "restFirst", "breather", "repHold"];

/** What Leena says for a hold, or null where the hold's own flow already says it. */
export const HOLD_LINES: Record<HoldReason, string | null> = {
  placement: "I'm not counting yet, because I can't see you well enough. Let's get your position right first.",
  calibration: "I'm not counting yet. I'm still learning how you move; it only takes a few seconds.",
  repHold: "I'll start counting in a moment, as soon as I've finished explaining.",
  setup: "Hold on, I'm checking the set-up for this one, then I'll count.",
  scan: "Hold still a moment, I'm checking your position, then I'll count.",
  people: "I'm not counting yet, because I'm not sure which person is you. Please raise a hand.",
  restFirst: "Rest it all the way down first, then start again, and I'll count.",
  breather: "Take a short rest first, then we'll carry on.",
  standing: null,   // "This one is done sitting down..." every 10 s already
  away: "I've lost sight of you, so I'm not counting at the moment. Come back to where I can see you.",
  reposition: "Hold on, I'm checking your position again, then I'll count.",
  safety: null,     // the fall / stop check
};
export const NOT_STARTED_LINE = "I haven't been able to count one yet. Let's try one together: slowly, all the way, and hold it there.";

export type Explain = { why: HoldReason | "nothing_counted"; say: string | null; record: string };

export type StuckInput = {
  /** Time tried while held, per hold, this exercise so far (ms; StallWatch.triedTotals). */
  tried: Partial<Record<HoldReason, number>>;
  /** Holds on now (none: the reps are open). */
  holds: HoldReason[];
  /** A rep counted or missed this frame (after one, "nothing counted" is never said again in this exercise). */
  judged: boolean;
  /** The highest reading of the movement since the reps opened, and the start line. */
  peak: number | null;
  start: number;
  target: number;
};

export class StuckExplainer {
  private explainedAt: number | null = null;
  private said = new Map<string, number>();
  private triedAt: Partial<Record<HoldReason, number>> = {};
  private openMs = 0;
  private started = false;
  private last: number | null = null;

  /** A new exercise. */
  reset() { this.explainedAt = null; this.said.clear(); this.triedAt = {}; this.openMs = 0; this.started = false; this.last = null; }

  update(now: number, s: StuckInput): Explain | null {
    if (!TUNING.stuckOn) return null;
    const dt = this.last === null ? 0 : Math.max(0, Math.min(500, now - this.last));
    this.last = now;
    if (s.judged) this.started = true;
    if (!s.holds.length && !this.started) this.openMs += dt;
    // One explanation at a time, at most every EXPLAIN_EVERY_MS.
    if (this.explainedAt !== null && now - this.explainedAt < TUNING.explainEveryMs) return null;
    const speak = (k: string, line: string | null) => {
      const n = (this.said.get(k) ?? 0) + 1;
      this.said.set(k, n);
      return n <= TUNING.sayMax ? line : null;
    };
    // A hold that keeps a trying patient from being counted: the most basic one on.
    const stuck = HOLD_ORDER.filter((h) => s.holds.includes(h) && (s.tried[h] ?? 0) - (this.triedAt[h] ?? 0) >= TUNING.stuckTriedMs);
    if (stuck.length) {
      const h = stuck[0];
      const ms = (s.tried[h] ?? 0) - (this.triedAt[h] ?? 0);
      this.explainedAt = now;
      for (const k of s.holds) this.triedAt[k] = s.tried[k] ?? 0; // the others were part of the same moment
      const say = speak(h, HOLD_LINES[h]);
      const also = s.holds.filter((k) => k !== h).map((k) => HOLD_WORDS[k]);
      return { why: h, say, record: `the patient tried ${Math.round(ms / 1000)} s while the reps were held by ${HOLD_WORDS[h]}`
        + (also.length ? ` (also on: ${also.join(", ")})` : "") + (HOLD_LINES[h] && !say ? ` (not said again: said ${TUNING.sayMax} times already)` : "") };
    }
    // The reps open, nothing counted or missed.
    if (this.openMs >= TUNING.notStartedMs) {
      this.explainedAt = now;
      this.openMs = 0;
      const p = s.peak;
      const why = p === null ? "the movement was never read (nothing measurable in view)"
        : p < s.start ? `the movement never reached the start line (highest ${p.toFixed(0)}°, start ${s.start.toFixed(0)}°)`
        : `the movement passed the start line (highest ${p.toFixed(0)}°) but no attempt was finished (target ${s.target.toFixed(0)}°)`;
      return { why: "nothing_counted", say: speak("nothing_counted", NOT_STARTED_LINE), record: `nothing counted or missed in ${Math.round(TUNING.notStartedMs / 1000)} s with the reps open: ${why}` };
    }
    return null;
  }
}

/** The log line (category STUCK). */
export function stuckRecord(e: Explain): string {
  return `Couldn't get going: ${e.record}${e.say ? ` — said: "${e.say}"` : /not said again/.test(e.record) ? "" : " (already being told by its own lines)"}`;
}
