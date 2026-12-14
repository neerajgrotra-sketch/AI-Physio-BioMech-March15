// ============================================================
// lib/voice/director.ts
// ============================================================
// The session director's voice: the one place that decides what is said,
// when, and what is not said at all (v0.14.0, step 2 of the rebuild).
//
// Before this, six parts of the app each spoke on their own (the screen, the
// AI coach, the framing check, the positioning voice in the rep loop, the rep
// coach, the guide's narration), each cancelling or checking
// `speechSynthesis.speaking` in its own way. They talked over each other,
// carried on after the session ended, and repeated themselves whenever the
// patient moved about (the owner's runs).
//
// Now every part asks: `say({ source, text })`. The director:
//   - lets a line through only in the stages it belongs to (no rep coaching
//     while being placed, nothing but "welcome back" style lines while away,
//     silence after the session is done),
//   - speaks one line at a time; a waiting line expires if it can't be said
//     soon enough (a stale "a little higher" is worse than nothing),
//   - lets only corrections and safety lines interrupt, and only lower ones,
//   - drops a line said by the same part in the last few seconds,
//   - keeps a short gap between lines,
//   - logs every line said, cut or dropped, with the reason.
// Pure (no browser): the engine and the clock are passed in. Tested by
// director.test.ts; lib/voice/voice.ts connects it to the browser.
// ============================================================

/** Who is asking to speak. */
export type VoiceSource =
  | "test"        // the Test sound button
  | "system"      // away / back / closing / pause: about the session itself
  | "greeting"    // the spoken welcome before the camera starts
  | "position"    // getting placed in front of the camera
  | "reach"       // the range check before an arm's first exercise
  | "intro"       // an exercise's spoken introduction
  | "correction"  // wrong arm, out to the side: said over anything else
  | "rep"         // a rep counted or failed
  | "hold"        // "hold it there"
  | "count"       // the hold's last seconds, "3, 2, 1"
  | "coach"       // the rep coach's cues ("a little higher", "and again")
  | "celebrate"   // the last rep of an exercise, the end of the session
  | "wrapup"      // the AI's word on a finished exercise, before the next
  | "ai"          // the AI coach's other remarks
  | "guide";      // the guide's demonstration narration

/** What the session is doing, which decides who may speak. */
export type VoiceStage =
  | "idle" | "greeting" | "positioning" | "reach" | "exercise" | "rest" | "away" | "paused" | "done";

export type SayRequest = {
  source: VoiceSource;
  text: string;
  /** Cut a lower-priority line that is being said (default: corrections, system, test). */
  interrupt?: boolean;
  /** Longest it may wait to be said, ms (default per source). */
  maxWaitMs?: number;
  /** v0.76.1: its sound must start within this many ms of being asked for, else it is stopped (default per source,
   *  `START_BY`). Counts the queue AND the time the engine takes to make the audio. */
  startByMs?: number;
  /** Cut this part's own line being said (`interrupt` alone only cuts lower parts). v0.45.0. */
  cutOwn?: boolean;
  /** Asked again right before speaking; false drops it (e.g. the patient has started moving). */
  stillWanted?: () => boolean;
  /** Lines with the same key count as the same line for repeats (two parts saying one instruction in other words). */
  key?: string;
  /** Called once: true when it was said to the end, false when dropped or cut. */
  onDone?: (said: boolean) => void;
};

/** v0.76.1: how long the engine may take before the sound starts, and what to call if it can't make it. */
export type StartLimit = { withinMs: number; onLate: (waitedMs: number) => void };

export interface VoiceEngine {
  /** onStart, where the engine knows it: when sound actually began (online voices start late). `limit`: an engine
   *  that has to make the audio first (the natural voice) skips the line, calling `limit.onLate`, if the sound can't
   *  start within `withinMs`; one that speaks at once may ignore it. */
  speak(text: string, onEnd: () => void, onStart?: () => void, limit?: StartLimit): void;
  cancel(): void;
}

export type VoiceLog = (event: "said" | "sound" | "cut" | "dropped" | "ended", source: VoiceSource, text: string, why?: string) => void;

// v0.14.1 (the owner's run A-A8452F67): "hold it there" and the rep's praise
// were dropped behind a long intro or "and again", so a hold went unannounced
// and the first rep unpraised. What the patient is doing now outranks what
// was being said about it: hold > rep > count > intro > the rest, and hold and
// rep cut anything lower.
export const PRIORITY: Record<VoiceSource, number> = {
  test: 100, system: 90, correction: 80, celebrate: 75, greeting: 70, position: 65, reach: 60,
  hold: 58, rep: 55, count: 54, intro: 50, wrapup: 45, coach: 40, ai: 30, guide: 20,
};

/** How long a line may wait before it is stale (ms). */
export const MAX_WAIT: Record<VoiceSource, number> = {
  test: 3000, system: 5000, correction: 1500, greeting: 15000, position: 3000, reach: 6000, intro: 15000, // intro: v0.25.2, it expired behind the quick check's closing lines
  rep: 2500, hold: 1500, count: 700, coach: 1500, ai: 4000, guide: 600, celebrate: 8000, wrapup: 6000,
};

/**
 * v0.76.1 (the architecture review): a line's sound must START within this long of it being asked for (ms), or it is
 * stopped. MAX_WAIT only covered the queue; once a line had left it, a natural-voice line whose audio wasn't made yet
 * could wait up to 7-14 s (naturalEngine.ts `giveUpAfter`) and then be heard after its moment ("That's out to the
 * side" with the arm already down). Infinity: no deadline (the greeting, intros, the finale: late is better than never).
 */
export const START_BY: Record<VoiceSource, number> = {
  test: Infinity, system: Infinity, greeting: Infinity, intro: Infinity, celebrate: Infinity, wrapup: Infinity,
  correction: 3000, hold: 2500, count: 1500, rep: 4000, coach: 3500, guide: 2000, position: 8000, reach: 8000, ai: 9000,
};

/** The same line from the same part is not said again within this (ms). */
export const REPEAT_MS: Record<VoiceSource, number> = {
  test: 0, system: 20000, correction: 2000, greeting: 0, position: 6000, reach: 0, intro: 0,
  rep: 0, hold: 0, count: 0, coach: 3000, ai: 8000, guide: 0, celebrate: 0, wrapup: 0,
};

const INTERRUPTS: VoiceSource[] = ["test", "system", "correction", "hold", "rep"];

/** Who may speak in each stage. Anything else is dropped. */
// A line that has started may finish in the next stage when it belongs there
// too: the greeting while the camera starts, the range check's "now the
// exercise" as the exercise begins, the last rep's praise as the session ends.
export const ALLOWED: Record<VoiceStage, VoiceSource[]> = {
  idle: ["test", "greeting"],
  greeting: ["test", "greeting"],
  positioning: ["test", "system", "greeting", "position", "intro", "celebrate", "wrapup"],
  reach: ["test", "system", "position", "reach", "correction", "celebrate", "wrapup"], // correction: the wrong arm
  exercise: ["test", "system", "position", "reach", "intro", "correction", "rep", "hold", "count", "coach", "ai", "guide",
    "celebrate", "wrapup"],
  rest: ["test", "system", "celebrate", "wrapup"],
  away: ["test", "system", "position"], // "step back in front of the camera"
  paused: ["test"],
  done: ["test", "celebrate"],
};

export const GAP_MS = 350;              // silence between two lines
const WATCHDOG_MIN_MS = 4000;          // if the engine never says it ended
const MS_PER_CHAR = 90;                // ~11 characters a second, generous
/** v0.42.4: before any sound, the engine may still be making the line (the natural voice waits for slow audio
 *  rather than switching to the robotic voice), so the watchdog allows this much more until the sound starts. */
export const FETCH_GRACE_MS = 15000;

type Queued = SayRequest & { at: number; prio: number };
type Current = { req: SayRequest; prio: number; endBy: number; token: number; at: number; soundAt: number | null };

export class SpeechDirector {
  stage: VoiceStage = "idle";
  private muted = false;
  private current: Current | null = null;
  private queue: Queued[] = [];
  private lastSaid = new Map<string, number>(); // source|text -> when
  private quietSince = -Infinity;
  private token = 0;
  private reserved: { source: VoiceSource; until: number } | null = null;
  private vary: ((text: string) => string) | null = null;

  constructor(
    private engine: VoiceEngine,
    private now: () => number,
    private log: VoiceLog = () => {},
  ) {}

  setLogger(log: VoiceLog) { this.log = log; }
  setEngine(engine: VoiceEngine) { this.engine = engine; }
  /** v0.42.4: other wordings for lines said again and again (lineVariants.ts); applied as a line starts. */
  setVariety(vary: ((text: string) => string) | null) { this.vary = vary; }

  /** Muted: only the Test sound button speaks. */
  setMuted(muted: boolean) {
    if (muted === this.muted) return;
    this.muted = muted;
    if (muted) this.clear("muted", (s) => s === "test");
  }

  /** Moves the session on; lines that don't belong to the new stage stop. */
  setStage(stage: VoiceStage) {
    if (stage === this.stage) return;
    this.stage = stage;
    this.clear(`stage ${stage}`, (s) => ALLOWED[stage].includes(s));
  }

  /** Stop everything (rest screens, pause, end). */
  stopAll(why = "stopped") { this.clear(why, () => false); }

  /** Stop only these parts' lines (one part resetting itself). */
  stopOwn(sources: VoiceSource[], why = "stopped", cutCurrent = true) {
    this.clear(why, (s) => !sources.includes(s), cutCurrent);
  }

  /**
   * A line is on its way (the AI is writing the exercise intro): others that
   * check busy() wait for it, so the guide's "watch me first" comes after the
   * intro, not before. Ends when that source speaks, or after `ms`.
   */
  reserve(source: VoiceSource, ms: number) { this.reserved = { source, until: this.now() + ms }; }

  /** Something is being said, waiting to be said, or on its way. */
  busy(): boolean {
    if (this.reserved && this.now() > this.reserved.until) this.reserved = null;
    return this.current !== null || this.queue.length > 0 || this.reserved !== null;
  }
  speaking(): boolean { return this.current !== null; }
  /** v0.109.1: this part's line is the one being said now (not only waiting). */
  saying(source: VoiceSource): boolean { return this.current !== null && this.current.req.source === source; }
  /** This part's line (with this key, if given) is being said or waits to be said. */
  has(source: VoiceSource, key?: string): boolean {
    const m = (r: SayRequest) => r.source === source && (key === undefined || r.key === key);
    return (this.current !== null && m(this.current.req)) || this.queue.some(m);
  }

  say(req: SayRequest): boolean {
    const text = req.text.replace(/\s+/g, " ").trim();
    if (!text) return false;
    const r = { ...req, text };
    const t = this.now();
    if (this.muted && r.source !== "test") return this.drop(r, "muted");
    if (!ALLOWED[this.stage].includes(r.source)) return this.drop(r, `not in ${this.stage}`);
    const key = `${r.source}|${r.key ?? text}`;
    const last = this.lastSaid.get(key);
    if (REPEAT_MS[r.source] > 0 && last !== undefined && t - last < REPEAT_MS[r.source]) return this.drop(r, "repeat", false);
    if (this.current?.req.source === r.source && (this.current.req.key ?? this.current.req.text) === (r.key ?? text)) return this.drop(r, "already saying", false);

    if (this.reserved?.source === r.source) this.reserved = null;
    const prio = PRIORITY[r.source];
    const interrupt = r.interrupt ?? INTERRUPTS.includes(r.source);
    // One waiting line per part: the newer one replaces it.
    this.queue = this.queue.filter((q) => {
      if (q.source !== r.source) return true;
      this.finish(q, false, "dropped", "replaced");
      return false;
    });
    this.queue.push({ ...r, at: t, prio });
    this.queue.sort((a, b) => b.prio - a.prio || a.at - b.at);
    // v0.45.0 (the session simulator): a part may also cut its own earlier line when it asks to (`cutOwn`).
    // The quick check's "hold it there" was meant to come over the rest of its own explanation (v0.28.6), but the two
    // have the same priority, so a patient who lifted during it heard nothing until the hold line had expired.
    const cutsOwn = r.cutOwn === true && this.current?.req.source === r.source;
    if (this.current && interrupt && (prio > this.current.prio || cutsOwn)) {
      const c = this.current;
      this.current = null;
      this.engine.cancel();
      this.finish(c.req, false, "cut", `by ${r.source}`);
      this.quietSince = t - GAP_MS; // say the correction at once
    }
    this.tick();
    return true;
  }

  /** Called often (the browser adapter runs it every 100 ms): starts the next line. */
  tick(): void {
    const t = this.now();
    if (this.current && t > this.current.endBy) this.ended(this.current.token); // the engine lost it
    // Stale lines go.
    this.queue = this.queue.filter((q) => {
      if (t - q.at <= (q.maxWaitMs ?? MAX_WAIT[q.source])) return true;
      this.finish(q, false, "dropped", "waited too long");
      return false;
    });
    if (this.current || !this.queue.length || t - this.quietSince < GAP_MS) return;
    const next = this.queue.shift()!;
    if (next.stillWanted && !next.stillWanted()) { this.finish(next, false, "dropped", "no longer wanted"); return this.tick(); }
    const token = ++this.token;
    const spoken = this.vary ? this.vary(next.text) : next.text;
    const length = () => Math.max(WATCHDOG_MIN_MS, spoken.length * MS_PER_CHAR * 2);
    this.current = { req: next, prio: next.prio, endBy: t + FETCH_GRACE_MS + length(), token, at: t, soundAt: null };
    this.lastSaid.set(`${next.source}|${next.key ?? next.text}`, t);
    this.log("said", next.source, spoken);
    // v0.76.1: what is left of the line's start deadline (counted from when it was asked for) goes to the engine.
    const startBy = next.at + this.startByOf(next);
    const limit: StartLimit | undefined = Number.isFinite(startBy) ? {
      withinMs: Math.max(0, startBy - t),
      onLate: (waited) => {
        if (this.current?.token !== token) return;
        const c = this.current;
        this.current = null;
        this.quietSince = this.now() - GAP_MS;
        this.finish(c.req, false, "cut", `too late to start (${Math.round(this.now() - next.at)} ms after asked, audio not ready after ${Math.round(waited)} ms)`);
        this.tick();
      },
    } : undefined;
    this.engine.speak(spoken, () => this.ended(token), () => {
      if (this.current?.token !== token) return;
      this.current.soundAt = this.now();
      this.current.endBy = this.current.soundAt + length(); // the sound has started: the usual watchdog from here
      this.log("sound", next.source, spoken); // v0.72.0: when it was heard (lib/replay/sessionTrack.ts)
    }, limit);
  }

  private ended(token: number) {
    if (!this.current || this.current.token !== token) return;
    const c = this.current;
    this.current = null;
    this.quietSince = this.now();
    // How long it really took, and how late the sound began (v0.16.1: the
    // owner's run had praise heard well after the moment).
    this.log("ended", c.req.source, c.req.text,
      `${this.quietSince - c.at} ms${c.soundAt !== null ? `, sound after ${c.soundAt - c.at} ms` : ""}`);
    c.req.onDone?.(true);
    this.tick();
  }

  private clear(why: string, keep: (s: VoiceSource) => boolean, cutCurrent = true) {
    this.queue = this.queue.filter((q) => {
      if (keep(q.source)) return true;
      this.finish(q, false, "dropped", why);
      return false;
    });
    if (cutCurrent && this.current && !keep(this.current.req.source)) {
      const c = this.current;
      this.current = null;
      this.engine.cancel();
      this.quietSince = this.now();
      this.finish(c.req, false, "cut", why);
    }
  }

  /** A line allowed to wait longer in the queue (`maxWaitMs`, e.g. the calibration's corrections, 10 s) keeps that
   *  allowance plus the usual time to make its audio. */
  private startByOf(r: SayRequest): number {
    if (r.startByMs !== undefined) return r.startByMs;
    const base = START_BY[r.source];
    return r.maxWaitMs !== undefined && Number.isFinite(base) ? Math.max(base, r.maxWaitMs + (base - MAX_WAIT[r.source])) : base;
  }

  private drop(r: SayRequest, why: string, logIt = true): false {
    this.finish(r, false, logIt ? "dropped" : null, why);
    return false;
  }

  private finish(r: SayRequest, said: boolean, event: "cut" | "dropped" | null, why: string) {
    if (event) this.log(event, r.source, r.text, why);
    r.onDone?.(said);
  }
}
