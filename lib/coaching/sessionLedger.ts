// ============================================================
// lib/coaching/sessionLedger.ts
// ============================================================
// What the AI coach knows about the session (v0.15.0, the rebuild's step 3).
//
// Before this, the AI was asked one question at a time ("a rep failed:
// failed_form") with a thin context, so it guessed: a side raise got "keep
// your arm straight" (run A-A8452F67). Now the screen records every rep as
// it happens (how high, how long held, why it failed, in plain words), the
// range check, and what the coach last said; every AI prompt carries this
// summary, and the AI is asked for a remark between reps only when the record
// shows something worth saying (tiring, only just making it, a pattern of
// misses, halfway). The voice (lib/voice) still decides when anything is said.
// Pure: tested by sessionLedger.test.ts.
// ============================================================

import type { PatientHistory } from "@/lib/patient/history";
import { heightPhrase, targetPhrase } from "@/lib/coaching/plainHeight";
import { exerciseFacts, sessionFacts, type BriefExercise, type SessionBrief } from "@/lib/brief/brief";

export type RepRecord = {
  n: number;               // 1-based, counting passes and fails
  ok: boolean;
  reason: string | null;   // failed_* code
  peak: number | null;     // highest measured angle this rep (degrees)
  heldMs: number | null;   // time held at the target
  at: number;              // ms
  /** v0.48.0: went past the physio's precaution ceiling (still counted; flagged for the physio). */
  overCeiling?: boolean;
};

export type ExerciseRecord = {
  index: number;           // 0-based in the run
  total: number;
  name: string;
  slug: string;
  side: string | null;
  target: number | null;   // degrees
  holdMs: number;
  repTarget: number;
  startedAt: number;
  range: number | null;    // comfortable range from the range check
  reps: RepRecord[];
  doneAt: number | null;
  /** v0.47.0: the Session Brief's part for this exercise (why, the physio's note, the stretch). */
  brief?: BriefExercise | null;
};

export type NoteWhy = "tiring" | "just_making_it" | "repeat_misses" | "halfway" | "above_target";

/** A failure code in the words a physio would use. */
export function explainFailure(reason: string | null, slug = ""): string {
  const arm = slug.startsWith("shoulder");
  switch (reason) {
    case "failed_height": return arm ? "did not lift the arm as high as the target" : slug.startsWith("standing_side_bend") ? "did not lean over as far as the target" : "did not reach the target";
    case "failed_hold": return slug.startsWith("standing_side_bend") ? "came back up before the hold was finished" : "came down before the hold was finished";
    case "failed_form":
      return slug.startsWith("shoulder_flexion")
        ? "lifted the arm out to the side instead of forward, in front of the body"
        : slug.startsWith("shoulder_abduction")
        ? "lifted the arm forward, in front of the body, instead of out to the side"
        : slug.startsWith("standing_side_bend")
        ? "leaned without reaching the other arm up and over the head"
        : "the movement was not in the right direction";
    case "failed_straight_arm": return "bent the elbow instead of keeping the arm straight";
    case "failed_isolation": return "the other arm lifted as well";
    case "failed_balance": return slug.startsWith("knee_extension") ? "leaned the body back instead of sitting upright" : "lost balance";
    case "failed_bilateral_participation": return "only one side did the movement";
    default: return reason ? reason.replace(/^failed_/, "").replace(/_/g, " ") : "unknown";
  }
}

const deg = (x: number | null) => (x === null ? "?" : `${Math.round(x)}°`);
const secs = (ms: number | null) => (ms === null ? "?" : `${(ms / 1000).toFixed(1)}s`);

export class SessionLedger {
  exercises: ExerciseRecord[] = [];
  private said: { text: string; source: string; at: number }[] = [];
  private lastNoteRep = 0;
  private pendingRange: Record<string, number> = {};

  /** v0.23.0: the patient's earlier sessions (lib/patient/history.ts), so the AI can speak to progress. */
  private history: PatientHistory | null = null;
  setHistory(h: PatientHistory | null) { this.history = h && h.sessions ? h : null; }

  /** v0.47.0: the Session Brief (lib/brief/brief.ts): the goal, the objective, the physio's coaching brief. */
  private brief: SessionBrief | null = null;
  setBrief(b: SessionBrief | null) { this.brief = b; }
  /** v0.95.0: a line about the whole session (an extra round), given to every prompt. */
  private extra: string | null = null;
  setSessionNote(note: string | null) { this.extra = note; }

  get current(): ExerciseRecord | null { return this.exercises[this.exercises.length - 1] ?? null; }

  startExercise(e: Omit<ExerciseRecord, "reps" | "doneAt" | "range" | "startedAt"> & { at: number }) {
    const { at, ...rest } = e;
    // The same exercise started again (a repeated intro) keeps its record.
    if (this.current && this.current.index === e.index && this.current.slug === e.slug && !this.current.doneAt) return;
    this.exercises.push({ ...rest, startedAt: at, range: null, reps: [], doneAt: null });
    this.lastNoteRep = 0;
    if (e.side && this.pendingRange[e.side] !== undefined) this.current!.range = this.pendingRange[e.side];
  }

  /** The range check's peak; it runs before the exercise is started, so it is kept by side. */
  setRange(side: string, peak: number) {
    this.pendingRange[side] = peak;
    if (this.current && this.current.side === side && !this.current.doneAt) this.current.range = peak;
  }

  addRep(r: Omit<RepRecord, "n">) {
    const ex = this.current;
    if (!ex) return;
    ex.reps.push({ ...r, n: ex.reps.length + 1 });
  }

  finishExercise(at: number) { if (this.current) this.current.doneAt = at; }

  noteSaid(text: string, source: string, at: number) {
    this.said = [...this.said, { text, source, at }].slice(-6);
  }

  private passes(ex = this.current) { return ex ? ex.reps.filter((r) => r.ok) : []; }

  /**
   * After a rep: is there something an AI remark should be about? At most one
   * remark every two reps, never on the last rep (the celebration covers it).
   */
  noteDue(): NoteWhy | null {
    const ex = this.current;
    if (!ex || !ex.reps.length) return null;
    const passed = this.passes(ex).length;
    const last = ex.reps[ex.reps.length - 1];
    if (passed >= ex.repTarget) return null;
    if (ex.reps.length - this.lastNoteRep < 2) return null;
    const why = this.why(ex, last);
    if (why) this.lastNoteRep = ex.reps.length;
    return why;
  }

  private why(ex: ExerciseRecord, last: RepRecord): NoteWhy | null {
    const tail = ex.reps.slice(-3);
    if (tail.length >= 2 && tail.slice(-2).every((r) => !r.ok)) return "repeat_misses";
    const peaks = this.passes(ex).slice(-3).map((r) => r.peak).filter((p): p is number => p !== null);
    if (peaks.length === 3 && peaks[0] > peaks[1] && peaks[1] > peaks[2] && peaks[0] - peaks[2] >= 12) return "tiring";
    if (ex.target !== null && last.ok && last.peak !== null) {
      const near = this.passes(ex).slice(-2).filter((r) => r.peak !== null && r.peak - ex.target! < 5);
      if (near.length === 2) return "just_making_it";
    }
    const passed = this.passes(ex).length;
    if (last.ok && passed === Math.ceil(ex.repTarget / 2)) return "halfway";
    // v0.19.1: no remark for lifting well above the target. Asked for "brief praise", the AI said
    // "That's plenty of height. Ease back to just above your shoulder." (run A-121F5771): it must
    // never ask a rehab patient to move less than they comfortably can.
    return null;
  }

  /** The current exercise, for every coaching prompt. */
  summary(now: number): string {
    const ex = this.current;
    if (!ex) return "No exercise started yet.";
    const passed = this.passes(ex).length;
    const lines = [
      `Exercise ${ex.index + 1} of ${ex.total}: ${ex.name}${ex.side ? ` (${ex.side})` : ""}. ` +
        `Target ${deg(ex.target)}${ex.holdMs ? `, hold ${secs(ex.holdMs)}` : ""}, ${ex.repTarget} repetitions.`,
      // v0.17.0: the height in the words the patient hears everywhere else, so
      // the AI never guesses ("to shoulder height" for a 110° target).
      ...(ex.target !== null && ex.slug.startsWith("shoulder")
        ? [`Say the target height as "${heightPhrase(ex.target)}" (never in degrees).`] : []),
      // v0.19.0: legs in the same plain words as the screens.
      ...(ex.target !== null && ex.slug.startsWith("knee_extension")
        ? [`Say the target as "${targetPhrase("kneeAngleRight", ex.target)}" (never in degrees).`]
        : ex.slug === "sit_to_stand" ? ["The target is standing up fully, tall, then sitting down with control (never in degrees)."]
        : ex.slug === "standing_side_bend_alternating" ? [`Side bends to the left and right in turn: the other arm reaches up and over, the trunk leans sideways, held, then back up slowly, then the other side. It starts on the left and switches after each attempt; Leena says "Now lean to your right/left". Say it as "lean over to your left" or "a little further, if it's comfortable" (never in degrees, never push past comfort).`]
        : ex.slug.startsWith("standing_side_bend") ? [`A side bend to the ${ex.slug.endsWith("left") ? "left" : "right"}: the other arm reaches up and over, the trunk leans sideways, held, then back up slowly. Say it as "lean over to your ${ex.slug.endsWith("left") ? "left" : "right"}" or "a little further, if it's comfortable" (never in degrees, never push past comfort).`] : []),
      `Done: ${passed} of ${ex.repTarget} counted, ${ex.reps.length - passed} missed.`,
      ...exerciseFacts(ex.brief),
      ...(this.brief ? sessionFacts(this.brief) : []),
      ...(this.extra ? [this.extra] : []),
    ];
    if (ex.range !== null) lines.push(`Comfortable range today (range check): ${deg(ex.range)}.`);
    if (ex.reps.length) {
      lines.push("Repetitions so far (most recent last):");
      for (const r of ex.reps.slice(-6)) {
        lines.push(`  ${r.n}. ${r.ok ? "counted" : `missed: ${explainFailure(r.reason, ex.slug)}`}; highest ${deg(r.peak)}` +
          `${r.heldMs !== null && ex.holdMs ? `, held ${secs(r.heldMs)}` : ""}` +
          `${r.overCeiling ? "; WENT PAST the physio's precaution ceiling (already told it was high enough; do not encourage higher)" : ""}`);
      }
      const gaps = ex.reps.slice(1).map((r, i) => r.at - ex.reps[i].at);
      if (gaps.length) lines.push(`Pace: about ${secs(gaps.reduce((a, b) => a + b, 0) / gaps.length)} a repetition.`);
      lines.push(`Since the last repetition: ${secs(now - ex.reps[ex.reps.length - 1].at)}.`);
    } else {
      lines.push(`No repetitions yet (${secs(now - ex.startedAt)} since the exercise started).`);
    }
    const past = this.history?.exercises[ex.slug];
    if (past) {
      lines.push(`Earlier sessions (use for encouragement, compare in plain words, never in degrees): ` +
        `done ${past.times} time${past.times === 1 ? "" : "s"} before; last time averaged ${deg(past.lastAvg)}; best repetition ever ${deg(past.best)}` +
        `${past.trend !== null && Math.abs(past.trend) >= 3 ? (past.trend > 0 ? "; it has been improving" : "; a little lower lately") : ""}.`);
    }
    const prev = this.exercises[this.exercises.length - 2];
    if (prev) lines.push(`Previous exercise: ${prev.name}, ${this.passes(prev).length} of ${prev.repTarget} counted.`);
    if (this.said.length) {
      lines.push("Recently said to the patient (do not repeat these):");
      for (const s of this.said.slice(-4)) lines.push(`  "${s.text}"`);
    }
    return lines.join("\n");
  }

  /** The whole session, for the finale. */
  sessionSummary(): string {
    if (!this.exercises.length) return "No exercises were done.";
    return this.exercises.map((ex) => {
      const p = this.passes(ex);
      const peaks = p.map((r) => r.peak).filter((x): x is number => x !== null);
      const misses = ex.reps.filter((r) => !r.ok).map((r) => explainFailure(r.reason, ex.slug));
      return `${ex.name}: ${p.length} of ${ex.repTarget} counted` +
        (peaks.length ? `, highest ${deg(Math.max(...peaks))} against a target of ${deg(ex.target)}` : "") +
        (ex.range !== null ? `, comfortable range ${deg(ex.range)}` : "") +
        (misses.length ? `; missed ${misses.length} (${[...new Set(misses)].join("; ")})` : "; none missed") +
        this.compare(ex, peaks);
    }).join("\n") + (this.history ? `\n${this.history.streak >= 2 ? `The patient is on a ${this.history.streak}-day streak.` : `Sessions in the last 7 days before today: ${this.history.thisWeek}.`}` : "");
  }

  /** Today against earlier sessions, for the finale. */
  private compare(ex: ExerciseRecord, peaks: number[]): string {
    const past = this.history?.exercises[ex.slug];
    if (!past || !peaks.length) return "";
    const top = Math.max(...peaks);
    const avgToday = peaks.reduce((a, b) => a + b, 0) / peaks.length;
    const bits = [
      past.best !== null && top >= past.best + 2 ? "a NEW PERSONAL BEST today" : null,
      past.lastAvg !== null ? (avgToday >= past.lastAvg + 3 ? "higher on average than last time" : avgToday <= past.lastAvg - 3 ? "a little lower than last time" : "about the same as last time") : null,
    ].filter(Boolean);
    return bits.length ? ` (compared with earlier sessions: ${bits.join(", ")})` : "";
  }
}

/** What to ask the AI between reps, for each reason. */
export const NOTE_ASK: Record<NoteWhy, string> = {
  tiring: "The patient's lifts are getting lower rep by rep: they may be tiring. Encourage them, and remind them quality matters more than speed.",
  just_making_it: "The patient is only just reaching the target. A short nudge to lift a little higher next time.",
  repeat_misses: "The last two repetitions were missed. One short, specific tip for the reason they were missed; be kind.",
  halfway: "The patient is halfway through. A short, specific word of encouragement based on how the repetitions have gone.",
  above_target: "The patient is lifting well above the target. Brief praise only. Never ask them to lift less or to stop at the target.",
};
