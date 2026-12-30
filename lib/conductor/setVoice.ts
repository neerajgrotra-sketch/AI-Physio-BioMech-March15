// ============================================================
// lib/conductor/setVoice.ts
// ============================================================
// The conductor's say during a set (docs/OPENING.md "after step 4", the owner: "Leena is firing voice which does not
// match what the user is doing"). Every part that coaches during a set (the rep coach, the hold count, praise, the
// struggle watch, side bends, the AI's remarks, the brain, the guide's narration) PROPOSES a line here with the moment
// it is for. Each frame `step` picks at most one to say, by rank, only while it still fits what the patient is doing,
// and the voice asks again (`fits`) right before it starts. Nothing about counting changes: only who speaks, and when.
//
// Rules (pure, tested in setVoice.test.ts):
//  - while the reps are held by something else (placing again, a safety check, the opening, a calibration) nothing
//    from the set is said, unless the line is about that hold (`whileHeld`: the breather, "please sit back down");
//  - a line is for phases of the rep (`phases`): "a little higher" while lifting, the hold count while holding, "and
//    again" at rest; it waits for its phase up to `maxWaitMs`, and is dropped if the phase has gone when it would start;
//  - one waiting line per kind (the newest); the highest rank that fits goes first; corrections, the hold count and
//    praise may cut a lower line, the rest wait for quiet;
//  - a rep counted or missed ends the attempt's own lines (the hold count, cues for the lift), a count still being said
//    included (v0.120.0), though a counted rep's count may finish its last number first (HOLD_FINISH_MS, v0.128.0);
//  - a remark (the AI, the brain) isn't said within `REMARK_AFTER_MS` of a correction or cue (it said the same fault
//    again in other words), and the guide's narration only when nothing else from the set is waiting or just said.
// ============================================================

import type { VoiceSource } from "@/lib/voice/director";
import { TUNING, TUNING_DEFAULTS } from "@/lib/coach/tuning";

/** What the line is, which sets its rank and what may cut what. */
export type SetKind =
  | "correction" // a wrong move or a safety word: wrong arm, out to the side, past the ceiling, a breather, sit back down
  | "hold"       // the hold's count
  | "praise"     // a rep counted (eased, a personal best), a miss explained
  | "cue"        // during the lift or at the top: "a little higher", "keep your arm straight", "and down"
  | "again"      // between reps: "and again", "now lean to your right", "rest your foot down", fewer reps
  | "wrapup"     // moving on from the exercise
  | "remark"     // the AI's or the brain's word between reps
  | "guide";     // the guide narrating its demonstration

export const RANK: Record<SetKind, number> = { correction: 7, hold: 6, praise: 5, wrapup: 4, cue: 3, again: 2, remark: 1, guide: 0 };
/** Kinds that may cut a lower line being said. */
const CUTS: ReadonlySet<SetKind> = new Set(["correction", "hold", "praise"]);

export type RepPhase = "ready" | "lifting" | "top" | "holding" | "lowering" | "complete";
export const ANY_PHASE: readonly RepPhase[] = ["ready", "lifting", "top", "holding", "lowering", "complete"];

/** Default moments per kind; a proposer may narrow them. */
const PHASES: Record<SetKind, readonly RepPhase[]> = {
  correction: ANY_PHASE,
  hold: ["holding", "top"],
  praise: ["top", "holding", "lowering", "ready", "complete"],
  cue: ["lifting", "top", "holding", "lowering"],
  again: ["ready"],
  wrapup: ANY_PHASE,
  remark: ["ready"],
  guide: ["ready"],
};
const MAX_WAIT: Record<SetKind, number> = { correction: 1500, hold: 600, praise: 4000, cue: 1500, again: 4000, wrapup: 6000, remark: 15000, guide: 600 };

export const REMARK_AFTER_MS = 6000;
/** A remark waits until the patient has been at rest this long (it was NOTE_PAUSE_MS in useCoachingBrain). */
export const REMARK_PAUSE_MS = 1200;
export const GUIDE_AFTER_MS = 3000;
/** The latest a remark may start after the rep before it, so it is about that rep (praise rides on the count). */
export const PRAISE_WITHIN_MS = 4000;

export type SetLine = {
  kind: SetKind;
  text: string;
  /** The voice it speaks with (the log and the director's own rules). Default per kind. */
  source?: VoiceSource;
  key?: string;
  /** The moments it is for (default per kind). */
  phases?: readonly RepPhase[];
  /** Said even while the reps are held (a line about the hold itself). */
  whileHeld?: boolean;
  maxWaitMs?: number;
  /** Join the line of the same kind still waiting instead of replacing it. */
  join?: boolean;
  /** v0.165.1 (run A-38ECBED2, the owner: "leena understanding of left and right was messed up"): a line that must be
   *  said (the side changing in an alternating exercise). A newer line of its kind doesn't replace it: a word or two
   *  ("Down.") goes in front of it, anything longer is dropped; the next lift doesn't drop or cut it. Twice "Now lean
   *  to your left" was lost (replaced by "Let's go again", then dropped as the next lean began), so the patient kept
   *  leaning the old way and was told "Other way!". */
  keep?: boolean;
  /** Short name for the log ("higher", "wrongArm", "count"). */
  tag?: string;
  /** Extra condition, asked with the latest moment (e.g. the arm still up for "and down"). */
  still?: (s: SetMoment) => boolean;
  /** v0.108.3: the line is over once this holds (steady `OVER_STEADY_MS`), even while it is being said: it is cut. */
  over?: (s: SetMoment) => boolean;
  /** Told once whether it was handed to the voice (true) or dropped here (false, with why). */
  onDone?: (handed: boolean, why?: string) => void;
};

/** The moment, as the screen sees it each frame. */
export type SetMoment = {
  now: number;
  /** In an exercise's set (the reps open or about to): the set may speak at all. */
  inSet: boolean;
  phase: RepPhase;
  /** The reps are held by something else (placing again, safety, the opening, a calibration, standing up). */
  held: boolean;
  voiceBusy: boolean;
  /** The exercise (queue index): lines for the last one go when it changes, but its wrap-up. */
  exercise?: number;
  /** The rep coach sees the wrong arm or leg moving, or a lean the wrong way, right now. */
  wrongLimb?: boolean;
};

/** v0.108.3 (run A-66952209, the owner: "Leena keeps delivering the full voice notes … it should adapt fast"): how long
 *  a line's `over` must hold before it is cut (a flicker of the reading doesn't cut it). */
export const OVER_STEADY_MS = 400;

/** v0.128.0 (run A-E8A38423, the owner: "still said 3, 2 but one was missing"): the browser's voice queues each number
 *  of the count behind the last, so "1" of a 3 s hold starts at about 2.6-3 s and the rep's end cut it, every rep. A
 *  counted rep's count may finish: it is cut only this long after the rep was counted, and the praise waits for it. */
export const HOLD_FINISH_MS = TUNING_DEFAULTS.holdFinishMs; // the default; live: TUNING.holdFinishMs (the Coach Lab)

type Waiting = SetLine & { at: number; id: number };
export type SetEvent = { what: "said" | "dropped"; kind: SetKind; tag?: string; text: string; why?: string };

export const DEFAULT_SOURCE: Record<SetKind, VoiceSource> = {
  correction: "correction", hold: "hold", praise: "rep", cue: "coach", again: "coach", wrapup: "wrapup", remark: "ai", guide: "guide",
};

export class SetVoice {
  private waiting = new Map<SetKind, Waiting>();
  private lastSaid: Partial<Record<SetKind, number>> = {};
  private lastCount = -Infinity;
  private ids = 0;
  private events: SetEvent[] = [];
  private latest: SetMoment | null = null;
  private readySince: number | null = null;
  /** Attempts ended so far (counted or missed), and the last line handed to the voice with the attempt it was for. */
  private attempt = 0;
  private endedAt = -Infinity;
  private endedCounted = false;
  private playing: { kind: SetKind; source: VoiceSource; attempt: number; text: string; whileHeld?: boolean; keep?: boolean; over?: (s: SetMoment) => boolean; overSince: number | null } | null = null;
  private exercise: number | undefined = undefined;

  /** A part asks to say something. The newest of a kind replaces the one waiting. */
  propose(line: SetLine, now: number): void {
    const old = this.waiting.get(line.kind);
    if (old && line.join) {
      // Added to the line waiting (a personal best after the rep's praise), said together.
      this.waiting.set(line.kind, { ...old, text: `${old.text} ${line.text}`, tag: [old.tag, line.tag].filter(Boolean).join("+") || undefined });
      return;
    }
    if (old?.keep && !line.keep) {
      if (line.text.trim().split(/\s+/).length <= 2) this.waiting.set(line.kind, { ...old, text: `${line.text} ${old.text}` });
      else this.drop({ ...line, at: now, id: ++this.ids }, "a line that must be said is waiting");
      return;
    }
    if (old) this.drop(old, "replaced by a newer line");
    this.waiting.set(line.kind, { ...line, at: now, id: ++this.ids });
  }

  /** A rep was counted (or missed): lines for that attempt are over. */
  attemptEnded(now: number, counted: boolean): void {
    if (counted) this.lastCount = now;
    this.attempt += 1;
    this.endedAt = now; this.endedCounted = counted;
    // v0.108.1: a correction still waiting was about that attempt too (unless it is about a hold: a breather, sit back).
    for (const k of ["hold", "cue", "correction"] as SetKind[]) {
      const w = this.waiting.get(k);
      if (w && !w.keep && !(k === "correction" && w.whileHeld)) { this.waiting.delete(k); this.drop(w, counted ? "rep counted" : "rep missed"); }
    }
  }

  /** Everything waiting goes (a new exercise, the set over, the session ending). */
  clear(why: string): void {
    for (const w of this.waiting.values()) this.drop(w, why);
    this.waiting.clear();
  }

  /** Does the line still fit the moment? Asked when choosing and again right before it plays. */
  fits(line: SetLine, s: SetMoment): boolean {
    if (!s.inSet) return false;
    if (s.held && !line.whileHeld) return false;
    if (!(line.phases ?? PHASES[line.kind]).includes(s.phase)) return false;
    if (line.still && !line.still(s)) return false;
    if (line.kind === "remark") {
      if (this.readySince === null || s.now - this.readySince < REMARK_PAUSE_MS) return false;
      const recent = Math.max(this.lastSaid.correction ?? -Infinity, this.lastSaid.cue ?? -Infinity);
      if (s.now - recent < REMARK_AFTER_MS) return false;
    }
    return true;
  }

  /** One frame: drop what can no longer be said, and pick at most one line to say now. */
  step(s: SetMoment): { line: SetLine; stillWanted: () => boolean; stop?: VoiceSource[] } | null {
    this.latest = s;
    this.readySince = s.phase === "ready" ? (this.readySince ?? s.now) : null;
    if (s.exercise !== this.exercise) {
      if (this.exercise !== undefined) for (const w of [...this.waiting.values()]) if (w.kind !== "wrapup") { this.waiting.delete(w.kind); this.drop(w, "a new exercise"); }
      this.exercise = s.exercise;
    }
    for (const w of [...this.waiting.values()]) {
      // Praise and a word between reps are about the rep before: once the next lift starts they are late.
      if (s.phase === "lifting" && !w.keep && (w.kind === "praise" || w.kind === "again" || w.kind === "remark") && !(w.phases ?? PHASES[w.kind]).includes("lifting")) {
        this.waiting.delete(w.kind); this.drop(w, "the next lift started"); continue;
      }
      const wait = w.maxWaitMs ?? MAX_WAIT[w.kind];
      if (!s.inSet) { this.waiting.delete(w.kind); this.drop(w, "the set isn't running"); }
      else if (s.now - w.at > wait) { this.waiting.delete(w.kind); this.drop(w, this.fits(w, s) ? "waited too long" : "its moment passed"); }
    }
    // v0.128.0: a counted rep's count still finishing: nothing cuts it but a correction.
    const finishing = this.countFinishing(s);
    const order = [...this.waiting.values()].sort((a, b) => RANK[b.kind] - RANK[a.kind] || b.id - a.id);
    for (const w of order) {
      if (!this.fits(w, s)) continue;
      if (s.voiceBusy && !CUTS.has(w.kind)) return null; // the best that fits waits for quiet
      if (finishing && w.kind !== "correction") return null;
      if (w.kind === "guide") {
        const other = [...this.waiting.values()].some(o => o.kind !== "guide");
        const lastAny = Math.max(...(Object.entries(this.lastSaid).filter(([k]) => k !== "guide").map(([, t]) => t as number)), -Infinity);
        if (other || s.now - lastAny < GUIDE_AFTER_MS) return null;
      }
      this.waiting.delete(w.kind);
      this.lastSaid[w.kind] = s.now;
      // v0.108.1 (run A-84145236 round 6): a correction about the last attempt was still playing through the next one's
      // hold ("That's out to the side…" over a good lift), and the count waited behind it and expired. The count is about
      // now: it stops a correction from an earlier attempt.
      const p = this.playing;
      // v0.152.0 (the run on 2026-12-24: "Just your left arm. Rest your right arm down." cut by the next hold's word,
      // with both arms still up): a wrong movement still held (whileHeld) is about now, and is not stopped.
      const stop = w.kind === "hold" && s.voiceBusy && p && p.kind === "correction" && !p.whileHeld && p.attempt < this.attempt ? [p.source] : undefined;
      if (stop) this.events.push({ what: "dropped", kind: "correction", text: "(the one still playing)", why: "about the last attempt; the next one's hold started" });
      this.playing = { kind: w.kind, source: w.source ?? DEFAULT_SOURCE[w.kind], attempt: this.attempt, text: w.text, whileHeld: w.whileHeld, keep: w.keep, over: w.over, overSince: null };
      this.events.push({ what: "said", kind: w.kind, tag: w.tag, text: w.text });
      w.onDone?.(true);
      return { line: w, stillWanted: () => this.latest === null || this.fits(w, this.latest), stop };
    }
    return null;
  }

  /** v0.108.3 (run A-66952209): each frame, before `step`: is the line being said no longer true? A wrong-arm
   *  correction went on for 5 s after the patient had already switched arms, and the good lift's hold count waited
   *  behind it and expired, three times. Cut: a line whose `over` has held `OVER_STEADY_MS`; a correction once a hold has
   *  started (the patient is doing it right now), unless it is about the hold itself (`whileHeld`). */
  stale(s: SetMoment): { source: VoiceSource; why: string } | null {
    const p = this.playing;
    if (!p) return null;
    if (!s.voiceBusy) { this.playing = null; return null; }
    let why: string | null = null;
    if (p.over) {
      if (p.over(s)) { p.overSince ??= s.now; if (s.now - p.overSince >= OVER_STEADY_MS) why = "no longer true"; }
      else p.overSince = null;
    }
    if (!why && p.kind === "correction" && !p.whileHeld && s.phase === "holding") why = "they are doing it right: the hold started";
    // v0.147.0 (the run on 2026-12-22: the rep's line was still being said as the next lift began): the patient starting
    // the next rep stops the last rep's line (spec R4: a line is cut by the patient starting).
    if (!why && p.kind === "praise" && !p.keep && p.attempt === this.attempt && s.phase === "lifting") why = "the next lift started";
    // v0.120.0 (run A-635414C9: the browser's voice takes 4.2 s for "Hold… 2… 1.", the hold 2 s): the count went on past
    // the counted rep, and the praise waited behind it and expired, six times ("That's your best yet!" among them). The
    // attempt it counted for is over: it stops, and the praise is said.
    if (!why && p.kind === "hold" && p.attempt < this.attempt && !this.countFinishing(s)) why = "the hold is over: the rep ended";
    if (!why) return null;
    this.playing = null;
    this.events.push({ what: "dropped", kind: p.kind, text: p.text, why: `cut while being said: ${why}` });
    return { source: p.source, why };
  }

  /** v0.128.0: the count being said is for the rep just counted, and may still finish (HOLD_FINISH_MS). */
  private countFinishing(s: SetMoment): boolean {
    const p = this.playing;
    return !!p && s.voiceBusy && p.kind === "hold" && p.attempt === this.attempt - 1 && this.endedCounted && s.now - this.endedAt < TUNING.holdFinishMs;
  }

  /** Is a line of this kind waiting? */
  has(kind: SetKind): boolean { return this.waiting.has(kind); }
  /** When a kind was last handed to the voice. */
  saidAt(kind: SetKind): number | null { return this.lastSaid[kind] ?? null; }
  /** When the last rep was counted. */
  countedAt(): number { return this.lastCount; }
  takeEvents(): SetEvent[] { const e = this.events; this.events = []; return e; }

  private drop(w: Waiting, why: string): void {
    this.events.push({ what: "dropped", kind: w.kind, tag: w.tag, text: w.text, why });
    w.onDone?.(false, why);
  }
}

/** The rep coach's cue kinds (lib/coaching/repCoach.ts) as set lines: what they are and the moments they are for. */
export function repCueOf(k: string | null): { kind: SetKind; phases?: readonly RepPhase[] } {
  switch (k) {
    case "wrongArm": case "wrongWay": case "otherUp": case "held": case "both": return { kind: "correction" };
    // v0.108.1 (round 6: "Bring your arm in front of you" cut the count of a rep that then counted): a form fault isn't
    // said while the hold is still running inside its grace (phase holding; the rep may yet count). Once the hold
    // pauses for it the phase is top, and it is said.
    case "plane": return { kind: "correction", phases: ["ready", "lifting", "top"] };
    case "straight": case "upright": return { kind: "cue", phases: ["lifting", "top"] };
    case "better": return { kind: "cue", phases: ["lifting", "top", "holding"] };
    case "higher": return { kind: "cue", phases: ["lifting", "top"] };
    case "down": return { kind: "cue", phases: ["top", "holding", "lowering"] };
    case "slower": case "again": return { kind: "again" };
    default: return { kind: "cue" };
  }
}

/** A log line for an event. */
export function setEventLine(e: SetEvent): string {
  const name = e.tag ? `${e.kind}/${e.tag}` : e.kind;
  return e.what === "said" ? `Said [${name}] "${e.text}"` : `Not said [${name}] (${e.why}): "${e.text}"`;
}
