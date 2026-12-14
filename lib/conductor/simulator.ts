// ============================================================
// lib/conductor/simulator.ts
// ============================================================
// The session simulator (docs/LEENA.md S3, "Testing the Playbook"): the real conductor and the real voice director
// (lib/voice/director.ts) on a pretend clock, with a scripted patient who reacts to what Leena says, at human speeds.
// It gives a transcript (each line chosen, started, finished or dropped, with where the arm was), so tests can say
// "the thanks never starts before the arm is down" across many kinds of patient, without a camera.
//
// The voice speaks at `CPS` characters a second after `LATENCY_MS` (the natural voice's lines made ahead). A patient
// is a list of reactions: lift on hearing a line (or straight away), hold, lower on hearing a line or by themselves.
// Pure; used by simulator.test.ts.
// ============================================================

import { SpeechDirector, type VoiceEngine, type VoiceSource } from "@/lib/voice/director";
import { Conductor } from "./conductor";
import type { Goal } from "./goal";
import type { CoachLine, MoveEvent } from "./move";
import { EMPTY_SAMPLE, type SessionState } from "./state";

export const CPS = 15;          // characters a second, about Marin at the session's pace
export const LATENCY_MS = 150;  // from the line starting to the sound
export const FRAME_MS = 33;     // the camera's frame rate

/** One patient: how they move and what they react to (all times ms). */
export type PatientScript = {
  rest: number;               // the arm's resting reading
  peak: number;               // how high they lift
  /** Lift when this line kind is heard (from its start, or its end with `afterEnd`), at a time, or never. */
  liftOn: { kind: string; afterEnd?: boolean } | { atMs: number } | "never";
  reactMs: number;            // how long after the cue they start moving
  liftMs: number;             // rest to peak
  /** Lower when this line kind starts being heard (+ reactMs), or after holding this long, whichever comes first. */
  lowerOn?: string;
  holdMaxMs: number;
  lowerMs: number;            // peak to rest
  /** Lift again (a second try) when this line kind is heard, once. */
  againOn?: string;
};

export type SimEvent = {
  t: number;
  event: "chosen" | "started" | "ended" | "dropped" | "cut";
  kind: string;
  text: string;
  arm: number;
  why?: string;
};

export type SimResult = {
  events: SimEvent[];
  /** What the conductor logged. */
  log: string[];
  /** The arm over time, every frame. */
  arm: { t: number; v: number }[];
  /** Lines in the order they started. */
  heard: string[];
  /** What the goals told the screen (v0.80.0: the scan's start and end), with when. */
  moves: { t: number; ev: MoveEvent }[];
};

const ease = (x: number) => 0.5 - 0.5 * Math.cos(Math.PI * Math.max(0, Math.min(1, x)));

/** The patient's arm, moving by the script and reacting to what is heard. */
class SimPatient {
  private liftAt: number | null = null;
  private topAt: number | null = null;
  private lowerAt: number | null = null;
  private triedAgain = false;

  constructor(private p: PatientScript) {
    if (typeof p.liftOn === "object" && "atMs" in p.liftOn) this.liftAt = p.liftOn.atMs;
  }

  heard(kind: string, t: number, ended: boolean) {
    const on = this.p.liftOn;
    if (this.liftAt === null && typeof on === "object" && "kind" in on && on.kind === kind && !!on.afterEnd === ended) {
      this.liftAt = t + this.p.reactMs;
    }
    if (!ended && this.p.lowerOn === kind && this.topAt !== null && this.lowerAt === null) this.lowerAt = t + this.p.reactMs;
    if (!ended && this.p.againOn === kind && !this.triedAgain && this.lowerAt !== null) {
      this.triedAgain = true;
      this.liftAt = t + this.p.reactMs; this.topAt = null; this.lowerAt = null;
    }
  }

  arm(t: number): number {
    const { rest, peak, liftMs, lowerMs, holdMaxMs } = this.p;
    if (this.liftAt === null || t < this.liftAt) return rest;
    const up = t - this.liftAt;
    if (up < liftMs) return rest + (peak - rest) * ease(up / liftMs);
    this.topAt ??= this.liftAt + liftMs;
    if (this.lowerAt === null && t - this.topAt >= holdMaxMs) this.lowerAt = this.topAt + holdMaxMs;
    if (this.lowerAt === null || t < this.lowerAt) return peak;
    return peak - (peak - rest) * ease((t - this.lowerAt) / lowerMs);
  }
}

/** A voice that takes as long as real speech, on the simulator's clock. */
class SimVoice implements VoiceEngine {
  private timers: { at: number; fn: () => void }[] = [];
  constructor(private clock: () => number) {}
  speak(text: string, onEnd: () => void, onStart?: () => void) {
    const t = this.clock();
    const ms = Math.max(400, (text.length / CPS) * 1000);
    this.timers.push({ at: t + LATENCY_MS, fn: () => onStart?.() }, { at: t + LATENCY_MS + ms, fn: onEnd });
  }
  cancel() { this.timers = []; }
  run(t: number) {
    const due = this.timers.filter((x) => x.at <= t);
    this.timers = this.timers.filter((x) => x.at > t);
    due.sort((a, b) => a.at - b.at).forEach((x) => x.fn());
  }
}

/**
 * Plays `goals` against a patient until every goal is reached (and the voice has gone quiet) or `maxMs`.
 * `onTick` lets a test change things mid-run (another line, a reflex holding the floor).
 */
export function simulate(goals: Goal[], patient: PatientScript, o: {
  maxMs?: number;
  held?: (t: number) => boolean;
  onTick?: (t: number, voice: SpeechDirector) => void;
  /** v0.80.0: the camera's view for the scan goal (body points and lighting), and whether the patient is placed. */
  scan?: (t: number) => SessionState["scan"];
  placed?: (t: number) => boolean;
  /** v0.81.0: the camera's view for the set-up goal (`busy`: the voice is speaking now). */
  setup?: (t: number, busy: boolean) => SessionState["setup"];
  /** v0.82.0: the fall check's input. */
  fall?: (t: number) => SessionState["fall"];
  /** v0.83.0: the stop check's input. */
  stop?: (t: number) => SessionState["stop"];
  /** docs/OPENING.md: the opening goal's input (the intro once written). */
  opening?: (t: number) => SessionState["opening"];
} = {}): SimResult {
  let t = 0;
  const clock = () => t;
  const engine = new SimVoice(clock);
  const events: SimEvent[] = [];
  const log: string[] = [];
  const armTrace: { t: number; v: number }[] = [];
  const heard: string[] = [];
  const moves: { t: number; ev: MoveEvent }[] = [];
  const who = new SimPatient(patient);
  const kinds = new Map<string, string>();     // text -> kind, for the patient and the transcript
  let armNow = patient.rest;
  const kindOf = (text: string) => kinds.get(text) ?? "?";

  const voice = new SpeechDirector(engine, clock, (event, _source: VoiceSource, text, why) => {
    const kind = kindOf(text);
    if (event === "said" || event === "sound") return; // "started" is logged when the sound begins (below)
    if (event === "ended") { who.heard(kind, t, true); events.push({ t, event: "ended", kind, text, arm: armNow }); return; }
    events.push({ t, event, kind, text, arm: armNow, why });
  });
  voice.setStage("reach");
  const conductor = new Conductor((w) => log.push(`${t} ${w}`));
  goals.forEach((g) => conductor.open(g));

  const say = (line: CoachLine) => {
    kinds.set(line.text, line.kind ?? "?");
    events.push({ t, event: "chosen", kind: line.kind ?? "?", text: line.text, arm: armNow });
    const wanted = conductor.stillValid(line);
    voice.say({
      source: line.source, text: line.text, key: line.key, interrupt: line.urgent, cutOwn: line.urgent, maxWaitMs: line.maxWaitMs,
      stillWanted: wanted,
    });
  };

  // The engine's "started" goes to the transcript and the patient.
  const speak = engine.speak.bind(engine);
  engine.speak = (text, onEnd, onStart) => speak(text, onEnd, () => {
    const kind = kindOf(text);
    heard.push(kind);
    events.push({ t, event: "started", kind, text, arm: armNow });
    who.heard(kind, t, false);
    onStart?.();
  });

  const maxMs = o.maxMs ?? 90000;
  let lastVoiceTick = -Infinity;
  for (; t <= maxMs; t += FRAME_MS) {
    engine.run(t);
    if (t - lastVoiceTick >= 100) { voice.tick(); lastVoiceTick = t; }
    armNow = who.arm(t);
    armTrace.push({ t, v: armNow });
    o.onTick?.(t, voice);
    const s: SessionState = {
      t, voice: { busy: voice.busy() }, arm: { metric: armNow, sample: EMPTY_SAMPLE }, held: o.held?.(t) ?? false,
      placed: o.placed?.(t), scan: o.scan?.(t), setup: o.setup?.(t, voice.busy()), fall: o.fall?.(t), stop: o.stop?.(t), opening: o.opening?.(t),
    };
    const move = conductor.tick(s);
    move?.events?.forEach((ev) => moves.push({ t, ev }));
    if (move?.say) say(move.say);
    if (!conductor.current && !voice.busy()) break;
  }
  return { events, log, arm: armTrace, heard, moves };
}

/** A patient who does as asked: lifts a moment after "now you" ends, holds until told to come down. */
export const COOPERATIVE: PatientScript = {
  rest: 20, peak: 135, liftOn: { kind: "invite", afterEnd: true }, reactMs: 700, liftMs: 1500,
  lowerOn: "down", holdMaxMs: 8000, lowerMs: 1400,
};
