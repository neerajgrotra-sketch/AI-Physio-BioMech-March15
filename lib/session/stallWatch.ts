// ============================================================
// lib/session/stallWatch.ts
// ============================================================
// v0.125.0, the stall watchdog (the owner, 19 Dec: "we can't seem to have a single session ... that actually runs
// properly from start to the end"). The live loop holds the reps for many reasons (placement, calibration, the person
// check, starting from rest, the seated check, a pause...), each added for one bad run, and each one holds when unsure.
// Nothing noticed one staying stuck: in run A-C6F01AAD the person check froze Right Leg Straighten for 80 s while the
// patient straightened the knee past the target again and again, and Leena said nothing.
//
// The watch is told, each frame, which holds are on and whether the patient is trying (the rep counter, left to
// itself, would have moved off "ready"). A hold that is a guess, not a safety or a need (`RELEASABLE`: the person
// check with nobody else in view, starting from rest, the set-up check), when it is all that holds a patient who is
// trying, for STALL_MS within WINDOW_MS, is let go for the rest of the exercise and said in the log. Needed holds
// (placement, calibration, a pause, standing in a seated exercise...) are never let go; while one is on nothing is
// judged (a standing knee reads straight before the patient sits: not trying). The person check comes back the moment
// someone else is in view. Every hold's time held, per exercise, is kept for the physio's report (`totals`).
// Pure: stallWatch.test.ts.
// ============================================================

import { TUNING, TUNING_DEFAULTS } from "@/lib/coach/tuning";

export type HoldReason =
  | "placement" | "repHold" | "setup" | "calibration" | "standing" | "people" | "restFirst"
  | "away" | "reposition" | "scan" | "safety" | "breather";

/** Holds that are a guess (and fail safe), let go after a stall. */
export const RELEASABLE: readonly HoldReason[] = ["people", "restFirst", "setup"];

export const STALL_MS = TUNING_DEFAULTS.stallMs; // the default; live: TUNING.stallMs (the Coach Lab)      // trying this long while held, within the window: a stall
export const WINDOW_MS = 45000;

/** What each hold means, for the log and the report. */
export const HOLD_WORDS: Record<HoldReason, string> = {
  placement: "not placed for the camera",
  repHold: "reps held by the session (talking, a demonstration)",
  setup: "this exercise's set-up not checked on a frame",
  calibration: "calibration not finished",
  standing: "standing in a seated exercise",
  people: "not sure who the patient is",
  restFirst: "waiting to see the limb at rest first",
  away: "the patient out of view",
  reposition: "repositioning",
  scan: "scanning",
  safety: "a safety check (fall or stop sign)",
  breather: "a breather after a struggle",
};

export type StallEvent = { reason: HoldReason; trying: number; action: "released"; words: string };

export class StallWatch {
  private log: Array<{ t: number; dt: number; holds: HoldReason[] }> = [];
  private last: number | null = null;
  private freed = new Set<HoldReason>();
  private total: Partial<Record<HoldReason, number>> = {};
  private tried: Partial<Record<HoldReason, number>> = {};

  /** A new exercise: everything held again, totals from zero. */
  reset() { this.log = []; this.last = null; this.freed.clear(); this.total = {}; this.tried = {}; }

  /** Whether a hold has been let go (the loop then ignores it). */
  released(r: HoldReason): boolean { return this.freed.has(r); }

  /** v0.126.0: time the patient tried while held, per hold, this exercise (ms). */
  triedTotals(): Partial<Record<HoldReason, number>> { return { ...this.tried }; }

  /** Time held, per hold, this exercise (ms). */
  totals(): Partial<Record<HoldReason, number>> { return { ...this.total }; }

  /** `holds`: the holds on this frame (released ones included: they are ignored here); `trying`: the rep counter would
   *  have moved; `others`: people in view besides the patient. */
  update(now: number, holds: HoldReason[], trying: boolean, others: number): StallEvent[] {
    const dt = this.last === null ? 0 : Math.max(0, Math.min(500, now - this.last));
    this.last = now;
    // Someone else in view: the person check counts again.
    if (others > 0) this.freed.delete("people");
    const on = holds.filter((h) => !this.freed.has(h));
    if (dt > 0) for (const h of on) { this.total[h] = (this.total[h] ?? 0) + dt; if (trying) this.tried[h] = (this.tried[h] ?? 0) + dt; }
    // Judged only when guesses alone hold a patient who is trying.
    const guesses = on.filter((h) => RELEASABLE.includes(h) && !(h === "people" && others > 0));
    if (trying && dt > 0 && guesses.length && guesses.length === on.length) this.log.push({ t: now, dt, holds: guesses });
    while (this.log.length && now - this.log[0].t > WINDOW_MS) this.log.shift();
    const cost = new Map<HoldReason, number>();
    for (const e of this.log) for (const h of e.holds) cost.set(h, (cost.get(h) ?? 0) + e.dt);
    const events: StallEvent[] = [];
    for (const [h, ms] of cost) {
      if (ms < TUNING.stallMs || this.freed.has(h)) continue;
      this.freed.add(h);
      events.push({ reason: h, trying: ms, action: "released", words: HOLD_WORDS[h] });
    }
    if (events.length) this.log = [];
    return events;
  }
}

/** One line for the log. */
export function stallLine(e: StallEvent): string {
  return `${(e.trying / 1000).toFixed(0)} s of trying held only by ${e.words}: let go for the rest of this exercise (a guess, not a safety)`;
}

/** v0.126.0 (step 4 of the plan): an exercise's health for the log and the physio's setup report: each hold that held
 *  the reps HEALTH_MIN_S or more, longest first, with how long the patient tried meanwhile; null when nothing did. */
export const HEALTH_MIN_S = 2;
export function healthLine(held: Partial<Record<HoldReason, number>>, tried: Partial<Record<HoldReason, number>>): string | null {
  const rows = (Object.entries(held) as Array<[HoldReason, number]>).filter(([, ms]) => ms >= HEALTH_MIN_S * 1000).sort((a, b) => b[1] - a[1]);
  if (!rows.length) return null;
  return "Reps held: " + rows.map(([h, ms]) => {
    const t = Math.round((tried[h] ?? 0) / 1000);
    return `${HOLD_WORDS[h]} ${Math.round(ms / 1000)} s${t > 0 ? ` (tried ${t} s)` : ""}`;
  }).join("; ");
}
