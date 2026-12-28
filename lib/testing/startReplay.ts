// ============================================================
// lib/testing/startReplay.ts — the whole start of an exercise, replayed from a recording (v0.141.0)
// ============================================================
// The owner (run A-C6F01AAD): fixes kept breaking other parts of the start, and the faults were found in live tests.
// This plays a recording's frames, on one clock, through everything that runs at the start of an exercise in the live
// session (components/session/SessionRunner.tsx), as it is wired there:
//   - placement (placeFrame, the positioning tracker);
//   - the set-up check (lib/conductor/goals/setupCheck.ts) in the conductor, opened when they are first placed, with
//     the AI look at the room out for LOOK_BUSY_MS (no remark: the look itself is not replayed);
//   - the opening (lib/conductor/goals/opening.ts) in external mode, told the check is running;
//   - the exercise announcement (lib/coaching/announce.ts) said when the opening asks for the intro;
//   - the guide's demonstration, held while the check runs (its start is noted);
//   - the rep machine (lib/testing/replay.ts), held until the reps open;
//   - the hold's count, beat by beat as lib/voice/voice.ts `sayBeats` times it (`beatAt`, `nextLag`);
//   - "they've come back" after an absence (lib/session/backWatch.ts).
// Every line goes through the real voice director with a voice like the browser's: each sentence starts after a
// delay (VOICE_LAG_MS, 115-575 ms as measured in run A-C6F01AAD) and is said at CPS characters a second.
//
// Out comes a transcript (what was said and when, what happened) and the faults `startCheck` finds in it, on top of
// the session check's own (sessionCheck.ts). What the patient did is what they did live: it cannot say how they would
// have reacted to different words, and it cannot judge how natural it sounds. No Node imports.
// ============================================================

import { repCountLine } from "@/lib/coaching/repCount";
import { decodeFrames, type Recording } from "./recording";
import { replay, replayRecording } from "./replay";
import { check, type Fault, type TEvent, type Timeline } from "./sessionCheck";
import { extractMovementFeatures } from "@/lib/biomechanics/extractMovementFeatures";
import { positionSetupFor, PositionTracker } from "@/lib/positioning/positionCoach";
import { placeFrame } from "@/lib/conductor/placement";
import { SessionFlow } from "@/lib/conductor/flow";
import { Conductor } from "@/lib/conductor/conductor";
import { OpeningGoal } from "@/lib/conductor/goals/opening";
import { SetupCheckGoal, FIX_LINES, LIGHT_SCORE, SEEN, type SetupCheckTune } from "@/lib/conductor/goals/setupCheck";
import { SCAN } from "@/lib/conductor/goals/scan";
import type { CoachLine } from "@/lib/conductor/move";
import { EMPTY_SAMPLE, type SessionState } from "@/lib/conductor/state";
import { makeForm } from "@/lib/interpreter/formSettings";
import { SpeechDirector, type VoiceEngine } from "@/lib/voice/director";
import { forSpeech, speechChunks } from "@/lib/voice/forSpeech";
import { beatAt, nextLag } from "@/lib/voice/countdown";
import { announceLine } from "@/lib/coaching/announce";
import { BackWatch } from "@/lib/session/backWatch";
import { readBody, type BodyReading } from "@/lib/session/setupWatch";
import { scanGroupOf } from "@/lib/session/scanPlan";

/** The browser voice: characters a second, and its start delay for each sentence (low, high). */
export const CPS = 14;
// v0.146.0: measured in the run on 2026-12-22 (the browser voice all session: sound after 157-869 ms); it was 115-575.
export const VOICE_LAG_MS: [number, number] = [150, 900];
/** v0.147.0: how long the browser voice takes over a short line: a fixed part plus its characters at CPS. Fitted to the
 *  run on 2026-12-22 ("Hold." 2.0 s, "Good, two." 2.0 s, "Four, two more." 2.3 s, "Five, last one." 2.5 s). */
/** A rep line may run this far into the next lift (its last syllable as the arm starts to move). */
export const REPLINE_SLACK_MS = 500;
/** How soon a line stops once cut (the browser voice's cancel). */
export const CUT_MS = 200;
export const SHORT_LINE_FIXED_MS = 1200;
export const shortLineMs = (text: string) => SHORT_LINE_FIXED_MS + (text.length / CPS) * 1000;
/** One spoken count word ("Hold", "3"…) lasts about this long. */
export const BEAT_WORD_MS = 450;
/** The AI look at the room is out this long after they are placed (it is sent on the next frame). */
export const LOOK_BUSY_MS = 4000;
/** As SessionRunner's STARTED_MS: the measured joint past the start line this long = they have started. */
export const STARTED_MS = 500;
/** Placed to the reps open: longer than this is a slow start (the check's own 30 s, the words, the announcement). */
export const START_BUDGET_MS = 60000;
/** A beat heard this long after the hold has ended is a count running on after the rep. */
export const BEAT_SLACK_MS = 250;
/** docs/SESSION_SPEC.md R7: the announcement, as spoken, at most this long. */
export const ANNOUNCE_MAX_MS = 12000;
/** R13: a new patient's set-up check at most this long. */
export const SETUP_MAX_MS = 30000;
/** R13: a returning patient in the same scene, checked quietly, at most this long. */
export const SETUP_RETURNING_MAX_MS = 5000;
/** R1, the app's part: a returning patient at the same position, from placed to the reps open. (R1 itself runs from the
 *  camera on: how long placing takes is the patient's, and the recordings are of first sessions, so it is checked live.) */
export const RETURN_PLACED_MS = 8000;

export type StartEvent =
  | { t: number; kind: "check_open" }
  | { t: number; kind: "check_done"; outcome: string; caveats: string[] }
  | { t: number; kind: "announce"; text: string }
  | { t: number; kind: "demo" }
  | { t: number; kind: "hold"; ms: number }
  | { t: number; kind: "hold_end"; done: boolean }
  | { t: number; kind: "beat"; word: string }
  | { t: number; kind: "repline"; end: number; text: string; n: number; cut: boolean; at: number }
  | { t: number; kind: "lift" }
  | { t: number; kind: "back"; awayMs: number };

export type StartReplay = {
  timeline: Timeline;
  start: StartEvent[];
  faults: Fault[];
  reps: number;
  placedAt: number | null;
  openedAt: number | null;
  firstRepAt: number | null;
  log: string[];
  /** v0.143.0: played as a returning patient (StartOptions.returning), and whether the check was quiet. */
  returning?: "same" | "changed";
  quiet?: boolean;
};

export type StartOptions = {
  /** Where this exercise is in the session (0-based) and how many there are (the announcement's "1 of 12"). */
  index?: number; total?: number;
  /** The set-up check's settings (the Coach Lab's), and whether it runs here at all (once per position). */
  tune?: Partial<SetupCheckTune>; setupCheck?: boolean;
  /** The picture's lighting, as SessionRunner samples it (recordings keep no pixels: none by default). */
  lighting?: { brightness: number; contrast: number; glare?: number } | null;
  cps?: number; seed?: number;
  /** v0.143.0 (step 2, R1 and R13): play it as a returning patient. "same": last session's body at this position is
   *  the one in this recording as placed (the same scene by construction), and its check passed; "changed": that body
   *  but further from the camera (they sit closer today). The announcement is not their first (no proper name). */
  returning?: "same" | "changed";
  /** v0.146.0: the patient does the set-up check's arm sweep when asked (the recordings are older than the sweep, so
   *  nobody in them reaches up): once the ask has been said, their arms go up, out wide and down (`sweepPose`). */
  sweep?: boolean;
  /** v0.146.0: the hold counted in numbers (Coach Lab holdNumbersOn); by default just "Hold.". */
  holdNumbers?: boolean;
  /** v0.147.0: the rep's number said after each rep (Coach Lab repCountOn); by default words only. */
  repNumbers?: boolean;
};

/** A small fixed random stream (the voice's delays), so a replay is the same every time. */
function lcg(seed: number) {
  let x = (seed >>> 0) || 1;
  return () => { x = (Math.imul(x, 1664525) + 1013904223) >>> 0; return x / 2 ** 32; };
}

/** The browser's voice, roughly: sentence by sentence, each after its own start delay. */
class BrowserishVoice implements VoiceEngine {
  private timers: { at: number; fn: () => void }[] = [];
  constructor(private clock: () => number, private cps: number, private lag: () => number) {}
  speak(text: string, onEnd: () => void, onStart?: () => void) {
    let at = this.clock();
    speechChunks(forSpeech(text)).forEach((c, i) => {
      at += this.lag();
      if (i === 0) this.timers.push({ at, fn: () => onStart?.() });
      at += Math.max(300, (c.length / this.cps) * 1000);
    });
    this.timers.push({ at, fn: onEnd });
  }
  cancel() { this.timers = []; }
  run(t: number) {
    const due = this.timers.filter((x) => x.at <= t);
    this.timers = this.timers.filter((x) => x.at > t);
    due.sort((a, b) => a.at - b.at).forEach((x) => x.fn());
  }
}

export function replayStart(rec: Recording, o: StartOptions = {}): StartReplay {
  const d = decodeFrames(rec);
  const p = rec.prescription;
  const t0 = d[0]?.frame.timestamp ?? 0;
  const slug = p.id ?? "";
  const rnd = lcg(o.seed ?? (rec.startedAt % 100000) + rec.index);
  const lagNow = () => VOICE_LAG_MS[0] + rnd() * (VOICE_LAG_MS[1] - VOICE_LAG_MS[0]);

  // Pass 1: the measured joint, frame by frame (has the movement started?).
  const metric: (number | null)[] = d.map(() => null);
  replayRecording(rec, { onFrame: (i, _f, ctx) => { metric[i] = ctx.metric; } });

  // Pass 2: placement, the set-up check, the opening, the announcement and the voice.
  const own = positionSetupFor(p);
  const flow = new SessionFlow();
  flow.setPhase?.("placing" as never);
  const tracker = new PositionTracker();
  let t = 0;
  const clock = () => t;
  const engine = new BrowserishVoice(clock, o.cps ?? CPS, lagNow);
  const events: TEvent[] = [{ t: 0, kind: "camera" }];
  const start: StartEvent[] = [];
  const log: string[] = [];
  const voice = new SpeechDirector(engine, clock, (event, source, text, why) => {
    if (event === "said") events.push({ t, kind: "say", source, text });
    else if (event === "ended") events.push({ t, kind: "end", source, text });
    else if (event === "cut") events.push({ t, kind: "cut", source, text, by: why ?? "" });
    else if (event === "dropped") events.push({ t, kind: "drop", source, text, why: why ?? "" });
  });
  voice.setStage("exercise");
  const conductor = new Conductor((w) => log.push(`${(t / 1000).toFixed(1)} ${w}`));
  const opening = new OpeningGoal({ external: true, confirm: true, reentry: false, openWithIntro: true, announce: true });
  const group = scanGroupOf(slug);
  let check_: SetupCheckGoal | null = null, checkOpened = false, sweepFrom: number | null = null;
  let placedAt: number | null = null, openedAt: number | null = null;
  let placedNow = false, startedSince: number | null = null, demoAt: number | null = null, demoSaid = false;
  const hold: boolean[] = [], positioned: boolean[] = [];
  const say = (line: CoachLine, stillWanted?: () => boolean) => {
    if (line.source === "intro") events.push({ t, kind: "intro" });
    voice.say({ source: line.source, text: line.text, key: line.key, interrupt: line.urgent, cutOwn: line.urgent, maxWaitMs: line.maxWaitMs, stillWanted });
  };
  let lastVoiceTick = -Infinity;

  d.forEach((x, i) => {
    t = x.frame.timestamp - t0;
    engine.run(t);
    if (t - lastVoiceTick >= 100) { voice.tick(); lastVoiceTick = t; }
    const frame = x.frame.personDetected ? x.frame : null;
    const { tracked } = placeFrame(flow, tracker, frame, own, p.id, t);
    const locked = tracked.state === "locked";
    if (locked !== placedNow) {
      placedNow = locked;
      events.push(locked ? { t, kind: "placed" } : { t, kind: "unplaced", why: tracked.issue?.id ?? tracked.state });
    }
    if (locked) placedAt ??= t;
    // The set-up check, once, when first placed (SessionRunner's effect on prerequisiteResult).
    if (o.setupCheck !== false && group && locked && !checkOpened) {
      checkOpened = true;
      const f = extractMovementFeatures(x.frame);
      check_ = new SetupCheckGoal({
        group, why: `placed, ${slug} (replay)`, feet: group === "lower", standing: f.posture === "standing",
        lookExpected: true, tune: o.tune, known: o.returning ? lastTime(d, i, f.posture, o.returning) : null,
      });
      conductor.open(check_);
      start.push({ t, kind: "check_open" });
      events.push({ t, kind: "calibration", done: false });
    }
    if (check_ && conductor.current === SCAN) {
      let seen = frame;
      if (o.sweep && frame && check_.stage === "sweep") {
        if (!voice.busy()) sweepFrom ??= t;
        if (sweepFrom !== null) seen = sweepPose(frame, t - sweepFrom);
      } else sweepFrom = null;
      const move = conductor.tick({
        t, voice: { busy: voice.busy() }, held: false, arm: { metric: metric[i], sample: EMPTY_SAMPLE }, placed: locked,
        scan: { frame: seen as never, lighting: o.lighting ?? null, lookBusy: placedAt !== null && t - placedAt < LOOK_BUSY_MS },
      } as SessionState);
      for (const ev of move?.events ?? []) if (ev.kind === "setup_log") log.push(`${(t / 1000).toFixed(1)} ${ev.tag} ${ev.text}`);
      if (move?.say) say(move.say, conductor.stillValid(move.say));
    }
    const checking = conductor.has(SCAN);
    if (check_ && !checking && !start.some((e) => e.kind === "check_done")) {
      start.push({ t, kind: "check_done", outcome: check_.outcome(), caveats: check_.caveats() });
      events.push({ t, kind: "calibration", done: true });
    }
    // Has the movement started (SessionRunner's startedNow, without the guide's phase)?
    const m = metric[i];
    if (typeof m === "number" && m > p.startThreshold) startedSince ??= t; else startedSince = null;
    if (!opening.done()) {
      const move = opening.step({
        t, voice: { busy: voice.busy() }, arm: { metric: null, sample: EMPTY_SAMPLE }, held: false,
        opening: { placed: locked, calibrating: checking, setupCheck: !!check_, introSaying: voice.saying("intro"),
          started: startedSince !== null && t - startedSince >= STARTED_MS },
      } as SessionState);
      for (const e of move.events ?? []) {
        if (e.kind === "setup_log") log.push(`${(t / 1000).toFixed(1)} OPENING ${e.text}`);
        else if (e.kind === "opening_intro") {
          const text = announceLine({ slug, name: p.name, side: p.side ?? null, index: o.index ?? rec.index, total: o.total ?? Math.max(1, rec.index + 1),
            repTarget: p.repTarget, holdMs: p.hold?.durationMs ?? 0, firstTime: !o.returning });
          start.push({ t, kind: "announce", text });
          say({ text, source: "intro", kind: "intro" } as CoachLine);
          // The guide's demonstration starts with the intro; v0.145.0: not for a returning patient (they know it).
          if (!o.returning) demoAt = t;
        } else if (e.kind === "opening_started") voice.stopOwn(["wrapup", "celebrate", "guide"], "they have started the movement");
      }
      if (move.say) say(move.say);
    }
    // The demonstration is held while the check runs (SessionRunner: ghostReadyStart kept at now).
    if (demoAt !== null && checking) demoAt = t;
    if (demoAt !== null && !demoSaid && !checking) { demoSaid = true; start.push({ t: demoAt, kind: "demo" }); }
    const open = opening.done() && !checking;
    if (open && openedAt === null) { openedAt = t; events.push({ t, kind: "reps", open: true, why: "opening done" }); }
    hold.push(!open || !locked); // placement lost: the reps wait (the session's re-entry)
    positioned.push(locked);
  });

  // Pass 3: the rep machine, held until the reps opened.
  const prescription = { ...p, form: makeForm(rec.settings) };
  let opened = false;
  const out = replay(prescription, d.map((x) => x.frame), {
    positioned: (i) => positioned[i], repHold: (i) => hold[i], world3d: (i) => d[i].world3d,
    // As openingSession.ts: once the reps have opened, a hold (placement lost) drops the rep in progress.
    frozen: (i) => { if (!hold[i]) opened = true; return d[i].frozen || (opened && hold[i]); },
  });
  let n = 0;
  let firstRepAt: number | null = null;
  for (const e of out.events) if (e.kind === "rep") { events.push({ t: e.t - t0, kind: "rep", n: ++n }); firstRepAt ??= e.t - t0; }
  // v0.147.0: the line after each rep (repCount.ts), heard after the voice's delay, and when each next lift starts.
  {
    const held = !!p.hold?.required && (p.hold?.durationMs ?? 0) > 0;
    let k = 0;
    for (const e of out.events) {
      if (e.kind !== "rep") continue;
      k++;
      const text = repCountLine({ n: k, target: p.repTarget, numbers: !!o.repNumbers, held });
      if (!text) continue;
      const heard = e.t - t0 + lagNow();
      start.push({ t: heard, kind: "repline", end: heard + shortLineMs(text), text, n: k, cut: false, at: e.t - t0 });
    }
    let prev = "ready";
    out.coach.forEach((c, i) => {
      const resting = c.phase === "ready" || c.phase === "complete";
      if (!resting && (prev === "ready" || prev === "complete") && !hold[i]) start.push({ t: d[i].frame.timestamp - t0, kind: "lift" });
      prev = c.phase;
    });
    // As setVoice.ts: the next lift starting stops a rep line still being said (after the voice's cancel, CUT_MS).
    for (const e of start) {
      if (e.kind !== "repline") continue;
      // (A lift before the line is heard drops it unsaid, as setVoice drops a waiting rep line when the lift starts.)
      const lift = start.find((x) => x.kind === "lift" && x.t > e.at);
      if (lift && lift.t < e.end && e.n < p.repTarget) { e.end = lift.t < e.t ? lift.t : lift.t + CUT_MS; e.cut = true; }
    }
  }

  // The hold's count, as sayBeats says it: "Hold" at once, beat k asked at beatAt(k, lag), each heard after its delay.
  const holdMs = p.hold?.durationMs ?? 0;
  const secs = Math.floor(holdMs / 1000);
  let lag: number | null = null;
  let holdFrom: number | null = null;
  const doneAt = out.events.filter((e) => e.kind === "hold").map((e) => e.t - t0);
  out.coach.forEach((c, i) => {
    const ti = d[i].frame.timestamp - t0;
    const holding = c.held !== null && !hold[i];
    if (holding && holdFrom === null) {
      holdFrom = ti;
      start.push({ t: ti, kind: "hold", ms: holdMs });
      if (secs >= 2) {
        const words = o.holdNumbers ? ["Hold", ...Array.from({ length: Math.min(secs, 5) }, (_, k) => String(Math.min(secs, 5) - k))] : ["Hold"];
        let free = ti;
        const l0 = lagNow();
        const heard0 = ti + l0;
        lag = nextLag(lag, l0);
        start.push({ t: heard0, kind: "beat", word: words[0] });
        free = heard0 + BEAT_WORD_MS;
        for (let k = 1; k < words.length; k++) {
          const asked = ti + beatAt(k, lag, words.length - 1);
          const lk = lagNow();
          const heard = Math.max(asked + lk, free);
          if (heard === asked + lk) lag = nextLag(lag, lk);
          start.push({ t: heard, kind: "beat", word: words[k] });
          free = heard + BEAT_WORD_MS;
        }
      }
    } else if (!holding && holdFrom !== null) {
      const done = doneAt.some((x) => x >= holdFrom! && x <= ti);
      start.push({ t: ti, kind: "hold_end", done });
      // A broken hold's count is stopped (the voice is cut): its beats still to come are not heard.
      if (!done) for (let k = start.length - 1; k >= 0; k--) { const e = start[k]; if (e.kind === "beat" && e.t > ti) start.splice(k, 1); }
      holdFrom = null;
    }
  });

  // Coming back after being out of the picture, once the set is under way.
  const back = new BackWatch();
  let goneAt: number | null = null;
  d.forEach((x, i) => {
    const ti = x.frame.timestamp - t0;
    const present = x.frame.personDetected;
    if (!present) goneAt ??= ti;
    const reps = out.coach[i]?.reps ?? 0;
    if (back.update(ti, present, reps)) start.push({ t: ti, kind: "back", awayMs: ti - (goneAt ?? ti) });
    if (present) goneAt = null;
  });

  events.sort((a, b) => a.t - b.t);
  start.sort((a, b) => a.t - b.t);
  const timeline: Timeline = { events, app: "start replay" };
  const r: StartReplay = { timeline, start, faults: [], reps: out.repCount, placedAt, openedAt, firstRepAt, log,
    ...(o.returning ? { returning: o.returning, quiet: !!(check_ as SetupCheckGoal | null)?.report(t).quiet } : {}) };
  r.faults = [...check(timeline), ...startCheck(r, d.map((x) => ({ t: x.frame.timestamp - t0, frame: x.frame.personDetected ? x.frame : null })))]
    .sort((a, b) => a.t - b.t);
  return r;
}

/** Last session's body at this position, for a returning replay: the body as placed here (the next 2.5 s of frames,
 *  the middle reading), or for "changed" the same body further away (they sit closer to the camera today). */
function lastTime(d: ReturnType<typeof decodeFrames>, i: number, posture: string | null | undefined, how: "same" | "changed") {
  const from = d[i].frame.timestamp;
  const list = d.slice(i).filter((x) => x.frame.timestamp - from <= 2500)
    .map((x) => readBody(x.frame as never, posture, true)).filter((b): b is BodyReading => !!b)
    .sort((a, b) => (a.torso ?? a.shoulderW) - (b.torso ?? b.shoulderW));
  const body = list[Math.floor(list.length / 2)];
  if (!body) return null;
  const k = how === "changed" ? 0.7 : 1;
  return { body: { ...body, shoulderW: body.shoulderW * k, torso: body.torso === null ? null : body.torso * k }, at: "last session" };
}

/** The recorded frame with the arms moved smoothly as in a sweep `ms` after starting: up high (by 2 s), out wide (by
 *  3.2 s), back down (by 4.8 s). Smooth, as a real body moves: the tracking check counts leaps. */
export function sweepPose<F extends { landmarks: Record<string, { x: number; y: number; score?: number } | undefined> }>(f: F, ms: number): F {
  const L = f.landmarks, ls = L.left_shoulder, rs = L.right_shoulder;
  if (!ls || !rs || ms <= 1000 || ms >= 4800) return f;
  const sw = Math.abs(ls.x - rs.x) || 0.1, top = Math.min(ls.y, rs.y), mid = (ls.x + rs.x) / 2;
  const clamp = (v: number) => Math.min(0.97, Math.max(0.03, v));
  const lerp = (a: { x: number; y: number }, b: { x: number; y: number }, k: number) => ({ x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k });
  const out = { ...L };
  for (const side of ["left", "right"] as const) {
    const sh = side === "left" ? ls : rs, dir = Math.sign(sh.x - mid) || (side === "left" ? 1 : -1);
    for (const [part, reach] of [["wrist", 1.6], ["elbow", 0.8]] as const) {
      const key = `${side}_${part}`, rest = L[key] ?? { x: sh.x, y: sh.y + sw * reach };
      const up = { x: clamp(sh.x + dir * sw * 0.15), y: clamp(top - sw * reach) };
      const wide = { x: clamp(sh.x + dir * sw * reach), y: sh.y };
      const p = ms < 2000 ? lerp(rest, up, (ms - 1000) / 1000) : ms < 2500 ? up : ms < 3200 ? lerp(up, wide, (ms - 2500) / 700)
        : ms < 4000 ? wide : lerp(wide, rest, (ms - 4000) / 800);
      out[key] = { ...p, score: L[key]?.score ?? 0.9 };
    }
  }
  return { ...f, landmarks: out };
}

const POSITIVE = /\b(all set|perfect|i can see you (well|clearly)|that's better)\b/i;
const FIXES = new Set(Object.values(FIX_LINES));
const LIGHT_LINES = new Set([FIX_LINES.dark, FIX_LINES.backlight]);
const KEY_POINTS = ["left_shoulder", "right_shoulder", "left_elbow", "right_elbow", "left_wrist", "right_wrist", "left_hip", "right_hip"];

/** The start's own rules, on top of the session check's. */
export function startCheck(r: StartReplay, frames: { t: number; frame: { landmarks: Record<string, { x: number; y: number; score?: number }> } | null }[] = []): Fault[] {
  const f: Fault[] = [];
  const ev = r.timeline.events;
  const says = ev.filter((e): e is Extract<TEvent, { kind: "say" }> => e.kind === "say");
  const checkOpen = r.start.find((e) => e.kind === "check_open")?.t ?? null;
  const checkDone = r.start.find((e) => e.kind === "check_done")?.t ?? null;
  const during = (t: number) => checkOpen !== null && t >= checkOpen && (checkDone === null || t < checkDone);

  // 1. Talking over: a line cut by anything but the patient starting, the session moving on or an urgent safety line.
  for (const e of ev) if (e.kind === "cut" && !/started the movement|session ended|stage|paused|placed again/i.test(e.by)) {
    f.push({ t: e.t, rule: "talked_over", what: `"${e.text.slice(0, 60)}" cut (${e.by})` });
  }
  // 2. Contradictions: "All set / Perfect" and a fix line for the same moment, within 4 s either way; the opening's
  //    "Perfect" during the check.
  for (const a of says) {
    if (!POSITIVE.test(a.text)) continue;
    const near = says.find((b) => b !== a && FIXES.has(b.text) && Math.abs(b.t - a.t) <= 4000);
    if (near) f.push({ t: a.t, rule: "contradiction", what: `"${a.text}" and "${near.text}"` });
    if (a.source !== "system" && during(a.t)) f.push({ t: a.t, rule: "placed_line_during_check", what: `[${a.source}] "${a.text}"` });
  }
  // 3. The announcement: said, once, and before the reps open or count.
  const ann = says.filter((s) => s.source === "intro");
  const firstAnn = ann[0]?.t ?? null;
  if (r.openedAt !== null && firstAnn === null) f.push({ t: r.openedAt, rule: "no_announcement", what: "the reps opened and the exercise was never announced" });
  if (r.openedAt !== null && firstAnn !== null && r.openedAt < firstAnn) f.push({ t: r.openedAt, rule: "reps_before_announcement", what: `reps open at ${(r.openedAt / 1000).toFixed(1)} s, announced at ${(firstAnn / 1000).toFixed(1)} s` });
  if (r.firstRepAt !== null && (firstAnn === null || r.firstRepAt < firstAnn)) f.push({ t: r.firstRepAt, rule: "rep_before_announcement", what: "a rep counted before the exercise was announced" });
  if (ann.length > 1) f.push({ t: ann[1].t, rule: "announced_twice", what: `${ann.length} announcements` });
  // 4. The demonstration never runs during the check.
  for (const e of r.start) if (e.kind === "demo" && during(e.t)) f.push({ t: e.t, rule: "demo_during_check", what: "the guide's demonstration started while the set-up check ran" });
  // 5. The count: no number heard after the hold has ended.
  let lastHold: { from: number } | null = null;
  for (const e of r.start) {
    if (e.kind === "hold") lastHold = { from: e.t };
    if (e.kind === "hold_end" && lastHold && e.done) {
      const beats = r.start.filter((b) => b.kind === "beat" && b.t >= lastHold!.from && b.t < e.t + 5000 && !r.start.some((h) => h.kind === "hold" && h.t > lastHold!.from && h.t <= b.t));
      const late = beats.filter((b) => b.t > e.t + BEAT_SLACK_MS);
      if (late.length) f.push({ t: late[0].t, rule: "count_after_hold", what: `"${late.map((b) => (b as { word: string }).word).join(" ")}" heard ${((late.at(-1)!.t - e.t) / 1000).toFixed(1)} s after the hold ended` });
      lastHold = null;
    }
  }
  // 5b. v0.147.0 (R17): the rep's line is over before the next lift starts (the run on 2026-12-22: "One." still being said
  //     as the next rep began).
  for (const e of r.start) {
    if (e.kind !== "repline") continue;
    const lift = r.start.find((x) => x.kind === "lift" && x.t > e.at);
    if (lift && e.end > lift.t + REPLINE_SLACK_MS) {
      f.push({ t: lift.t, rule: "rep_line_late", what: `"${e.text}" (rep ${e.n}) still being said ${((e.end - lift.t) / 1000).toFixed(1)} s into the next lift` });
    }
  }
  // 6. A light warning while every point is seen clearly.
  for (const s of says) {
    if (!LIGHT_LINES.has(s.text)) continue;
    const near = frames.filter((x) => x.t <= s.t && x.t >= s.t - 3000 && x.frame);
    const scores = near.flatMap((x) => KEY_POINTS.map((k) => x.frame!.landmarks[k]?.score ?? 0));
    const mean = scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : 0;
    if (scores.length && mean >= LIGHT_SCORE && scores.every((v) => v >= SEEN)) f.push({ t: s.t, rule: "light_false_alarm", what: `"${s.text}" with every point seen (mean ${mean.toFixed(2)})` });
  }
  // 7. "Back" only after a real absence (the session's BackWatch).
  for (const e of r.start) if (e.kind === "back" && e.awayMs < 20000) f.push({ t: e.t, rule: "back_after_short_absence", what: `away ${(e.awayMs / 1000).toFixed(1)} s` });
  // 8. A number split across two spoken sentences ("2." then "5 feet").
  for (const s of says) {
    const c = speechChunks(forSpeech(s.text));
    for (let k = 1; k < c.length; k++) if (/\d[.!?]?\s*$/.test(c[k - 1]) && /^\s*\d/.test(c[k])) f.push({ t: s.t, rule: "number_split", what: `"${c[k - 1].slice(-12)}" | "${c[k].slice(0, 12)}"` });
  }
  // 9. Placed to the reps open within the start's budget.
  // v0.159.0 (the owner's run on 2026-12-28, A-DEB0A357-0c: placed, then out of the picture for 35 s): only the time
  // they were placed counts; time spent getting back into place is the patient's, not the start's.
  if (r.placedAt !== null && r.openedAt !== null) {
    let unplaced = 0, since: number | null = null;
    for (const e of ev) {
      if (e.t < r.placedAt || e.t > r.openedAt) continue;
      if (e.kind === "unplaced" && since === null) since = e.t;
      else if (e.kind === "placed" && since !== null) { unplaced += e.t - since; since = null; }
    }
    if (since !== null) unplaced += r.openedAt - since;
    const ms = r.openedAt - r.placedAt - unplaced;
    if (ms > START_BUDGET_MS) {
      f.push({ t: r.openedAt, rule: "slow_start", what: `placed to reps open ${(ms / 1000).toFixed(1)} s placed (budget ${START_BUDGET_MS / 1000} s${unplaced ? `; ${(unplaced / 1000).toFixed(1)} s not placed left out` : ""})` });
    }
  }
  // 10. The announcement is short (docs/SESSION_SPEC.md R7): from its start to its end, as spoken.
  const first = ann[0];
  if (first) {
    const stop = ev.find((e) => (e.kind === "end" || e.kind === "cut") && e.source === "intro" && e.t >= first.t);
    const ms = (stop?.t ?? first.t) - first.t;
    if (ms > ANNOUNCE_MAX_MS) f.push({ t: first.t, rule: "announcement_long", what: `announcement spoken over ${(ms / 1000).toFixed(1)} s (at most ${ANNOUNCE_MAX_MS / 1000} s)` });
  }
  // 11. The set-up check's length (R13): v0.146.0, from its first line (the wait for the room's look before it is silent,
  //     with its own limit) to its end.
  //     A returning patient in the same scene, checked quietly: 5 s or less.
  const checkMax = r.quiet ? SETUP_RETURNING_MAX_MS : SETUP_MAX_MS;
  const spoke = checkOpen === null ? null : says.find((x) => x.source === "system" && x.t >= checkOpen && (checkDone === null || x.t <= checkDone))?.t ?? checkOpen;
  if (spoke !== null && checkDone !== null && checkDone - spoke > checkMax) {
    f.push({ t: checkDone, rule: "setup_check_long", what: `set-up check took ${((checkDone - spoke) / 1000).toFixed(1)} s from its first line (at most ${checkMax / 1000} s${r.quiet ? ", checked quietly" : ""})` });
  }
  // 12. A returning patient at the same position, checked quietly (R1, the app's part): placed to the reps open.
  if (r.returning === "same" && r.quiet && r.placedAt !== null && r.openedAt !== null && r.openedAt - r.placedAt > RETURN_PLACED_MS) {
    f.push({ t: r.openedAt, rule: "slow_return", what: `returning patient: placed to reps open ${((r.openedAt - r.placedAt) / 1000).toFixed(1)} s (at most ${RETURN_PLACED_MS / 1000} s)` });
  }
  return f;
}

/** The transcript in words: what was said and what happened, with the faults where they fall. */
export function transcript(r: StartReplay): string {
  type Row = { t: number; w: string };
  const rows: Row[] = [];
  for (const e of r.timeline.events) {
    const w = e.kind === "say" ? `[${e.source}] ${e.text}` : e.kind === "cut" ? `  (cut by ${e.by}: "${e.text.slice(0, 40)}")`
      : e.kind === "drop" ? `  (dropped ${e.why}: "${e.text.slice(0, 40)}")` : e.kind === "rep" ? `REP ${e.n}` : e.kind === "reps" ? (e.open ? "reps open" : `reps held: ${e.why}`)
      : e.kind === "placed" ? "PLACED" : e.kind === "unplaced" ? `NOT PLACED (${e.why})` : e.kind === "camera" ? "camera on" : null;
    if (w) rows.push({ t: e.t, w });
  }
  for (const e of r.start) {
    const w = e.kind === "check_open" ? "set-up check starts" : e.kind === "check_done" ? `set-up check done: ${e.outcome}`
      : e.kind === "demo" ? "guide's demonstration starts" : e.kind === "hold" ? `hold starts (${e.ms / 1000} s)` : e.kind === "hold_end" ? (e.done ? "hold done" : "hold broken")
      : e.kind === "beat" ? `  ♪ ${e.word}` : e.kind === "back" ? `back in view after ${(e.awayMs / 1000).toFixed(1)} s` : null;
    if (w) rows.push({ t: e.t, w });
  }
  for (const x of r.faults) rows.push({ t: x.t, w: `  ✗ ${x.rule}: ${x.what}` });
  rows.sort((a, b) => a.t - b.t);
  return rows.map((x) => `${(x.t / 1000).toFixed(1).padStart(6)} s  ${x.w}`).join("\n");
}
