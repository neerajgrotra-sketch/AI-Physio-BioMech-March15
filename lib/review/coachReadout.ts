// ============================================================
// lib/review/coachReadout.ts
// ============================================================
// What the coach is working to, shown beside the measured angles so a physio can check when it fires (v0.75.0, the
// physio's question: "are we also able to show the target for them to verify how the coach is firing and against
// measurements?"). Pure, coachReadout.test.ts. Drawn by lib/review/angleDraw.ts, live (AngleOverlay) and in the replay.
//   The lines the rep counter uses now: start (a lift begins), target (it counts there), finish (back down), plus the
//   physio's stretch and a precaution's ceiling when set; the rep's stage and its hold time against the hold asked
//   for; the last rep's verdict with its peak; and a note whenever a line moves (the resting check sets them, the
//   resting place raises start and finish, Leena's AI or a side bend's near misses ease the target).
// ============================================================

export type Lines = { start: number; target: number; finish: number };

export type RepVerdict = {
  t: number;
  ok: boolean;
  reason: string | null;
  /** The highest counted reading of that attempt. */
  peak: number | null;
  /** The rep count after it. */
  rep: number;
};

export type CoachInfo = {
  phase: string;
  repCount: number;
  repTarget: number;
  lines: Lines;
  stretch: number | null;
  ceiling: number | null;
  /** Hold so far and the hold asked for (ms), while at the top; null otherwise. */
  held: number | null;
  holdNeed: number | null;
  last: RepVerdict | null;
  /** Line changes in the last `CHANGE_SHOW_MS`, newest last. */
  changes: string[];
};

export const CHANGE_SHOW_MS = 10_000;

/** Short words for the rep counter's failure reasons. */
export const SHORT_REASON: Record<string, string> = {
  failed_height: "too low", failed_hold: "not held long enough", failed_form: "wrong direction",
  failed_straight_arm: "bent elbow", failed_isolation: "other arm moved", failed_bilateral_participation: "one side only",
  failed_balance: "leaned",
};

const PHASE_WORDS: Record<string, string> = {
  ready: "Ready", lifting: "Rising", top: "At target", holding: "Holding", lowering: "Coming down", complete: "Set done",
};
export const phaseWord = (phase: string) => PHASE_WORDS[phase] ?? phase;

/** How long the current hold has run (ms): while holding, from when it began (time banked before a form slip
 *  included); while paused at the top, the time banked. Null when not at the top. */
export function heldMs(rep: { phase: string; enteredTopAtMs: number | null; heldBeforeSlipMs?: number | null }, now: number): number | null {
  if (rep.phase === "holding" && rep.enteredTopAtMs !== null) return Math.max(0, now - rep.enteredTopAtMs);
  if (rep.phase === "top") return Math.max(0, rep.heldBeforeSlipMs ?? 0);
  return null;
}

export const deg = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? "—" : `${Math.round(v)}°`);

export function verdictLine(v: RepVerdict, wrong?: Record<string, string>): string {
  const peak = v.peak == null ? "" : ` · peak ${deg(v.peak)}`;
  if (v.ok) return `✓ Rep ${v.rep} counted${peak}`;
  const why = v.reason ? (wrong?.[v.reason] ?? SHORT_REASON[v.reason] ?? v.reason.replace(/^failed_/, "").replace(/_/g, " ")) : "missed";
  return `✕ Missed: ${why}${peak}`;
}

export function stageLine(c: Pick<CoachInfo, "phase" | "held" | "holdNeed" | "repCount" | "repTarget">): string {
  const reps = `rep ${Math.min(c.repCount + (c.phase === "complete" ? 0 : 1), Math.max(1, c.repTarget))} of ${c.repTarget}`;
  if (c.held !== null && c.holdNeed) {
    const s = (ms: number) => (ms / 1000).toFixed(1);
    return `${c.phase === "top" ? "Hold paused" : "Holding"} ${s(Math.min(c.held, c.holdNeed))} / ${s(c.holdNeed)} s · ${reps}`;
  }
  return c.phase === "complete" ? `Set done · ${c.repCount} of ${c.repTarget}` : `${phaseWord(c.phase)} · ${reps}`;
}

/** The lines as one row: "start 38° · target 90° · finish 33°". */
export function linesLine(l: Lines): string {
  return `start ${deg(l.start)} · target ${deg(l.target)} · finish ${deg(l.finish)}`;
}

/** Watches the lines frame by frame and notes each move ("target 90° → 85°"). A move under 1° isn't noted. */
export class LineWatch {
  private prev: Lines | null = null;
  private notes: Array<{ t: number; text: string }> = [];

  update(t: number, l: Lines): void {
    const p = this.prev;
    this.prev = { ...l };
    if (!p) return;
    const moved = (["start", "target", "finish"] as const).filter((k) => Math.round(p[k]) !== Math.round(l[k]));
    if (!moved.length) return;
    this.notes.push({ t, text: moved.map((k) => `${k} ${deg(p[k])} → ${deg(l[k])}`).join(", ") });
    if (this.notes.length > 200) this.notes.shift();
  }

  /** Notes from the last `keepMs`, newest last, at most `max`. */
  recent(t: number, keepMs = CHANGE_SHOW_MS, max = 2): string[] { return recentNotes(this.notes, t, keepMs, max); }

  /** Every note so far (the replay keeps them for the whole recording). */
  all(): Array<{ t: number; text: string }> { return [...this.notes]; }

  reset(): void { this.prev = null; this.notes = []; }
}

export function recentNotes(notes: Array<{ t: number; text: string }>, t: number, keepMs = CHANGE_SHOW_MS, max = 2): string[] {
  return notes.filter((n) => n.t <= t && t - n.t <= keepMs).slice(-max).map((n) => n.text);
}

/** The panel's coach rows, in order, each with a tone: "lines" (the numbers), "stage", "ok", "bad", "change". */
export function coachRows(c: CoachInfo, wrong?: Record<string, string>): Array<{ text: string; tone: "lines" | "extra" | "stage" | "ok" | "bad" | "change" }> {
  const rows: Array<{ text: string; tone: "lines" | "extra" | "stage" | "ok" | "bad" | "change" }> = [
    { text: linesLine(c.lines), tone: "lines" },
  ];
  const extra = [c.stretch != null ? `stretch ${deg(c.stretch)}` : null, c.ceiling != null ? `ceiling ${deg(c.ceiling)}` : null].filter(Boolean);
  if (extra.length) rows.push({ text: extra.join(" · "), tone: "extra" });
  rows.push({ text: stageLine(c), tone: "stage" });
  if (c.last) rows.push({ text: verdictLine(c.last, wrong), tone: c.last.ok ? "ok" : "bad" });
  for (const ch of c.changes) rows.push({ text: `Moved: ${ch}`, tone: "change" });
  return rows;
}

/** Where to put a tick for `value` on a joint's arc: the arc starts at angle `a1` (canvas radians) and its limb is
 *  `d` away (signed); measured values grow in the limb's direction. `fallback` is the direction (+1 / -1) to use
 *  when the limb lies on the reference line and gives none. */
export function tickAngle(a1: number, d: number, value: number, fallback: 1 | -1): number {
  const sign = Math.abs(d) < (5 * Math.PI) / 180 ? fallback : Math.sign(d);
  return a1 + (sign * value * Math.PI) / 180;
}

const RISING = new Set(["lifting", "top", "holding"]);

/** Follows the rep counter frame by frame: the peak of each attempt (from when it starts rising) and each verdict as
 *  it is given. Run in the loop and in the replay, so no verdict is missed between drawn frames. */
export class VerdictWatch {
  private peak: number | null = null;
  private prevPhase = "ready";
  last: RepVerdict | null = null;

  update(t: number, phase: string, value: number | null,
    rep: { justCompletedRep: boolean; justFailedRep: boolean; repCount: number; lastRepEvaluation: { reason: string | null } }): RepVerdict | null {
    const judged = rep.justCompletedRep || rep.justFailedRep;
    if (RISING.has(phase) && !RISING.has(this.prevPhase)) this.peak = value;
    else if ((RISING.has(phase) || judged) && value !== null) this.peak = this.peak === null ? value : Math.max(this.peak, value);
    this.prevPhase = phase;
    if (!judged) return null;
    this.last = { t, ok: rep.justCompletedRep, reason: rep.justCompletedRep ? null : rep.lastRepEvaluation.reason ?? null, peak: this.peak, rep: rep.repCount };
    return this.last;
  }

  reset(): void { this.peak = null; this.prevPhase = "ready"; this.last = null; }
}

/** The form fault's words for this exercise (failed_form is the wrong direction: out to the side in a forward raise,
 *  in front in an arm out to the side). */
export function reasonWordsFor(slug: string): Record<string, string> {
  if (slug.startsWith("shoulder_flexion")) return { failed_form: "out to the side" };
  if (slug.startsWith("shoulder_abduction")) return { failed_form: "in front, not out to the side" };
  if (slug.startsWith("standing_side_bend")) return { failed_height: "not far enough", failed_form: "arm not up and over" };
  if (slug.startsWith("knee_extension")) return { failed_height: "not straight enough", failed_balance: "leaned back" };
  return {};
}

/** The side a side bend is leaning to now, from the metric it counts (null for other exercises). */
export function bendSideOf(metric: string): "left" | "right" | null {
  return metric === "sideBendLeftDeg" ? "left" : metric === "sideBendRightDeg" ? "right" : null;
}
