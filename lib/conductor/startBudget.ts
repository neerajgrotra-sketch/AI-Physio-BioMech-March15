// ============================================================
// lib/conductor/startBudget.ts
// ============================================================
// v0.99.0 (docs/LEENA.md Part 7, step A2): one place that times everything holding an exercise's start once the
// patient is placed, each against its limit. "Intelligence advises, never blocks": the footing (not placed: the camera
// can't measure yet) and safety (the fall check, the stop signal) are never timed out; they pause the clock. Every
// other hold (the arm calibration, the station's scan, the closing line and intro after calibration) is released when
// its own time, or the start's total, runs out. The screen carries out a release (ends the check with the usual
// settings, ends the scan, opens the reps) and logs it. Pure: no clock of its own, the caller gives the time.
// ============================================================

export type HoldKind = "calibration" | "scan" | "after_calibration";

/** How long each hold may keep an exercise from starting, counted only while placed and safe. */
export const HOLD_LIMIT_MS: Record<HoldKind, number> = {
  calibration: 90_000,       // explain, demonstrate, rest step, a lift and one more try, a second arm briefly
  // v0.146.0: the set-up check's own limit (30 s) now runs from its first line, after a silent wait of up to 10 s for
  // the room's look: this safety net sits above both, so it never cuts the sweep or the closing line.
  scan: 45_000,              // ask, scan, "keep still", one more try after a poor scan
  after_calibration: 45_000, // the closing line (20 s at most) and the intro (25 s at most)
};
/** All holds together, per exercise. */
export const TOTAL_LIMIT_MS = 120_000;
/** A frame gap longer than this (a hidden tab, a stall) counts as this much. */
export const MAX_STEP_MS = 250;

export const HOLD_WORDS: Record<HoldKind, string> = {
  calibration: "the arm calibration",
  scan: "the body scan",
  after_calibration: "the words after calibration",
};

export type BudgetInput = {
  /** The exercise (queue index or id): a new one starts the budget over. */
  key: string;
  /** The patient is placed (the footing holds otherwise: the clock waits). */
  placed: boolean;
  /** A fall check or the stop signal is open (the clock waits). */
  safety: boolean;
  /** The holds active now. */
  holds: HoldKind[];
};

export type BudgetUpdate = {
  /** Holds whose time ran out on this frame (each once per exercise). */
  release: HoldKind[];
  /** Holds released earlier this exercise that are still active (the release didn't take: keep enforcing). */
  overdue: HoldKind[];
};

export class StartBudget {
  private key: string | null = null;
  private last: number | null = null;
  private spent: Record<HoldKind, number> = { calibration: 0, scan: 0, after_calibration: 0 };
  private total = 0;
  private released = new Set<HoldKind>();
  private why = new Map<HoldKind, "own" | "total">();
  private atRelease = new Map<HoldKind, number>();

  update(now: number, s: BudgetInput): BudgetUpdate {
    if (s.key !== this.key) this.reset(s.key);
    const dt = this.last === null ? 0 : Math.max(0, Math.min(MAX_STEP_MS, now - this.last));
    this.last = now;
    const release: HoldKind[] = [];
    const overdue: HoldKind[] = [];
    const counting = s.placed && !s.safety && s.holds.length > 0;
    if (counting) {
      this.total += dt;
      for (const h of s.holds) this.spent[h] += dt;
    }
    for (const h of s.holds) {
      if (this.released.has(h)) { overdue.push(h); continue; }
      if (!counting) continue;
      const own = this.spent[h] >= HOLD_LIMIT_MS[h];
      if (own || this.total >= TOTAL_LIMIT_MS) {
        this.released.add(h);
        this.why.set(h, own ? "own" : "total");
        this.atRelease.set(h, this.spent[h]);
        release.push(h);
      }
    }
    return { release, overdue };
  }

  /** Time each hold took this exercise (ms). */
  get spentMs(): Readonly<Record<HoldKind, number>> { return this.spent; }
  get totalMs(): number { return this.total; }
  wasReleased(h: HoldKind): boolean { return this.released.has(h); }

  /** For the log, when a hold is released. */
  releaseLine(h: HoldKind): string {
    const why = this.why.get(h) === "total"
      ? `the start's total of ${TOTAL_LIMIT_MS / 1000} s ran out`
      : `its ${HOLD_LIMIT_MS[h] / 1000} s ran out`;
    return `Released ${HOLD_WORDS[h]} after ${((this.atRelease.get(h) ?? this.spent[h]) / 1000).toFixed(1)} s (${why}): the exercise starts`;
  }

  /** One line: what held this exercise's start, and for how long. */
  summary(): string {
    const parts = (Object.keys(this.spent) as HoldKind[]).filter((h) => this.spent[h] > 0)
      .map((h) => `${HOLD_WORDS[h]} ${(this.spent[h] / 1000).toFixed(1)} s${this.released.has(h) ? " (released)" : ""}`);
    return parts.length ? `Held by ${parts.join(", ")}` : "Nothing held the start";
  }

  private reset(key: string) {
    this.key = key;
    this.last = null;
    this.spent = { calibration: 0, scan: 0, after_calibration: 0 };
    this.total = 0;
    this.released.clear();
    this.why.clear();
    this.atRelease.clear();
  }
}
