// ============================================================
// lib/testing/openingSession.ts — a recording replayed through the opening goal (docs/OPENING.md step 2)
// ============================================================
// The recording's frames go through the real placement (placeFrame, the positioning tracker), the opening goal
// (lib/conductor/goals/opening.ts) with its quick check (ReachCheck, the session's own samples), the real voice
// director (a pretend engine at CPS characters a second), and then the real rep machine, held exactly where the
// opening held it. Out comes the patient's timeline in the session check's terms (sessionCheck.ts `Timeline`), so the
// same rules that found the faults in the live logs judge the new opening.
//
// After the reps open, placement lost for RELOCK_MS sends the session back through a re-entry opening (step 4 will
// replace this with the full re-entry watcher). What the patient did is what they did live: this answers "with this
// opening, what would they have heard, and when would the reps have counted", not how they would have reacted.
// No Node imports.
// ============================================================

import { decodeFrames, type Recording } from "./recording";
import { replay, replayRecording } from "./replay";
import { kindOf } from "./calibrationReplay";
import type { TEvent, Timeline } from "./sessionCheck";
import { extractMovementFeatures } from "@/lib/biomechanics/extractMovementFeatures";
import { positionSetupFor, PositionTracker, type PositionSetup } from "@/lib/positioning/positionCoach";
import { placeFrame } from "@/lib/conductor/placement";
import { SessionFlow } from "@/lib/conductor/flow";
import { Conductor } from "@/lib/conductor/conductor";
import { ReentryGoal } from "@/lib/conductor/goals/reentry";
import { OpeningGoal, OPENING } from "@/lib/conductor/goals/opening";
import type { CoachLine } from "@/lib/conductor/move";
import { EMPTY_SAMPLE } from "@/lib/conductor/state";
import { StandInvite, legsOf } from "@/lib/session/standInvite";
import { tooCloseIn } from "@/lib/session/firstLook";
import { gaugeOf } from "@/lib/setup/fitCoach";
import { ReachCheck, type ReachSample } from "@/lib/session/reachCheck";
import { reachSampleOf } from "@/lib/session/reachSample";
import { pathLimit } from "@/lib/interpreter/liftPath";
import { formOf, makeForm } from "@/lib/interpreter/formSettings";
import { SpeechDirector, type VoiceEngine } from "@/lib/voice/director";

export const CPS = 15;
export const LATENCY_MS = 150;
/** After the reps open, placement lost this long: a re-entry. */
export const RELOCK_MS = 1000;
export const SAMPLE_INTRO = "Lift your right arm forward, up to shoulder height, and hold it there for a moment.";

class PretendVoice implements VoiceEngine {
  private timers: { at: number; fn: () => void }[] = [];
  constructor(private clock: () => number, private cps: number) {}
  speak(text: string, onEnd: () => void, onStart?: () => void) {
    const t = this.clock();
    const ms = Math.max(400, (text.length / this.cps) * 1000);
    this.timers.push({ at: t + LATENCY_MS, fn: () => onStart?.() }, { at: t + LATENCY_MS + ms, fn: onEnd });
  }
  cancel() { this.timers = []; }
  run(t: number) {
    const due = this.timers.filter((x) => x.at <= t);
    this.timers = this.timers.filter((x) => x.at > t);
    due.sort((a, b) => a.at - b.at).forEach((x) => x.fn());
  }
}

export type OpeningSession = {
  timeline: Timeline;
  reps: number;
  /** When the reps first opened (ms from the first frame; null: never). */
  openedAt: number | null;
  /** Live: when the reps opened (the recording's own hold) and how many counted. */
  live: { openedAt: number | null; reps: number };
  log: string[];
};

export function replayOpeningSession(rec: Recording, o: {
  invite?: "soft" | "firm" | null; cps?: number; intro?: string | null; calibrate?: boolean;
} = {}): OpeningSession {
  const d = decodeFrames(rec);
  const p = rec.prescription;
  const t0 = d[0]?.frame.timestamp ?? 0;
  const slug = p.id ?? "";
  const kind = kindOf(slug);
  const ps = p.side;
  const side = ps === "right" || ps === "left" ? ps : "both";

  // Pass 1: each frame's measured arm, as the session's quick check reads it.
  const arm: { metric: number | null; sample: ReachSample }[] = d.map(() => ({ metric: null, sample: EMPTY_SAMPLE }));
  if (kind) replayRecording(rec, {
    onFrame: (i, f, ctx) => {
      arm[i] = reachSampleOf({ feats: f as unknown as Record<string, unknown>, frame: d[i].frame, world3d: d[i].world3d, kind, side,
        exerciseSide: ps, target: ctx.p.targetThreshold, exerciseMetric: ctx.metric, baselineReady: ctx.calibrated });
    },
  });

  // Pass 2: placement, the opening and the voice, frame by frame.
  const own0 = positionSetupFor(p);
  const invite = o.invite === null ? null : new StandInvite(o.invite ?? "soft", null);
  const own: PositionSetup = invite ? { ...own0, posture: "either" } : own0;
  const flow = new SessionFlow();
  flow.setPhase?.("placing" as never);
  const tracker = new PositionTracker();
  let t = 0;
  const clock = () => t;
  const engine = new PretendVoice(clock, o.cps ?? CPS);
  const events: TEvent[] = [{ t: 0, kind: "camera" }];
  const log: string[] = [];
  const voice = new SpeechDirector(engine, clock, (event, source, text, why) => {
    if (event === "said") events.push({ t, kind: "say", source, text });
    else if (event === "ended") events.push({ t, kind: "end", source, text });
    else if (event === "cut") events.push({ t, kind: "cut", source, text, by: why ?? "" });
    else if (event === "dropped") events.push({ t, kind: "drop", source, text, why: why ?? "" });
  });
  voice.setStage("exercise");
  const conductor = new Conductor((w) => log.push(`${(t / 1000).toFixed(1)} ${w}`));
  let checkGiven = false;
  const nextCheck = (now: number) => {
    if (!kind || o.calibrate === false || checkGiven) return null;
    checkGiven = true;
    events.push({ t: now, kind: "calibration", done: false });
    return new ReachCheck({ side, kind, start: p.startThreshold ?? 50, target: p.targetThreshold ?? 110, nowMs: now,
      brief: false, pathLimit: pathLimit(formOf({ ...p, form: makeForm(rec.settings) } as never).maxPlaneDeg) });
  };
  const intro = o.intro === undefined ? SAMPLE_INTRO : o.intro;
  let goal = new OpeningGoal({ invite, nextCheck, intro: intro !== null });
  conductor.open(goal);
  const hold: boolean[] = [], positioned: boolean[] = [];
  let open = false, openedAt: number | null = null, openedOnce = false;
  let placedNow = false, lostSince: number | null = null, lastVoiceTick = -Infinity;
  let reentry: ReentryGoal | null = null;
  let calibDone = false;

  d.forEach((x, i) => {
    t = x.frame.timestamp - t0;
    engine.run(t);
    if (t - lastVoiceTick >= 100) { voice.tick(); lastVoiceTick = t; }
    const frame = x.frame.personDetected ? x.frame : null;
    const f = extractMovementFeatures(x.frame);
    const { tracked } = placeFrame(flow, tracker, frame, own, p.id, t);
    const locked = tracked.state === "locked";
    if (locked !== placedNow) {
      placedNow = locked;
      events.push(locked ? { t, kind: "placed" } : { t, kind: "unplaced", why: tracked.issue?.id ?? tracked.state });
    }
    const seen = !!frame && tracked.issue?.id !== "no_person";
    const posture = { legs: legsOf(f.posture, frame as never), hipY: f.hipCenterY, torso: f.torsoLength };
    const tooClose = seen && tooCloseIn(frame as never);
    // docs/OPENING.md step 4: placement lost once the reps are open: the re-entry goal (as SessionRunner), at once.
    if (open && !locked && !reentry) {
      open = false;
      events.push({ t, kind: "reps", open: false, why: "placing again" });
      events.push({ t, kind: "unplaced", why: "placement lost" });
      reentry = new ReentryGoal(t, "lost");
    }
    if (reentry) {
      const iss = tracked.issue;
      const rm = reentry.step({ t, voice: { busy: voice.busy() }, arm: arm[i], held: false,
        reentry: { placed: locked, issue: iss ? { id: iss.id, message: iss.say, retry: iss.retry } : null, seen, posture: f.posture === "seated" || f.posture === "standing" ? f.posture : null } });
      for (const ev of rm.events ?? []) {
        if (ev.kind === "setup_log") log.push(`${(t / 1000).toFixed(1)} ${ev.tag} ${ev.text}`);
        else if (ev.kind === "reentry_placed") voice.stopOwn(["position"], "placed again");
      }
      if (rm.say) say(rm.say);
      if (reentry.done()) {
        reentry = null; open = true;
        events.push({ t, kind: "reps", open: true, why: "placed again" });
      }
      hold.push(!open);
      positioned.push(locked);
      return;
    }
    void lostSince; void RELOCK_MS;
    const move = conductor.tick({
      t, voice: { busy: voice.busy() }, arm: arm[i], held: false,
      setup: { frame, seen, tooClose, posture, tracked, want: invite ? "either" : own.posture, gauge: gaugeOf(frame as never) },
      opening: { intro },
    });
    for (const ev of move?.events ?? []) {
      if (ev.kind === "setup_restart") tracker.reset();
      else if (ev.kind === "setup_log") log.push(`${(t / 1000).toFixed(1)} ${ev.tag} ${ev.text}`);
    }
    if (move?.say) say(move.say);
    if (!calibDone && goal.stepNow !== "calibrate" && goal.stepNow !== "find" && goal.stepNow !== "place" && checkGiven
      && !goal.calibration) { calibDone = true; events.push({ t, kind: "calibration", done: true }); }
    if (!conductor.has(OPENING) && !open && !openedOnce) {
      open = true; openedOnce = true; openedAt ??= t;
      events.push({ t, kind: "reps", open: true, why: "opening done" });
    }
    hold.push(!open);
    positioned.push(locked);
  });

  function say(line: CoachLine) {
    if (line.source === "intro") events.push({ t, kind: "intro" });
    voice.say({ source: line.source, text: line.text, key: line.key, interrupt: line.urgent, cutOwn: line.urgent,
      maxWaitMs: line.maxWaitMs, stillWanted: reentry ? undefined : conductor.stillValid(line) });
  }
  void openedOnce;

  // Pass 3: the rep machine, held where the opening held it (before the first rep and, after it, frozen).
  const prescription = { ...p, form: makeForm(rec.settings) };
  let opened = false;
  const out = replay(prescription, d.map((x) => x.frame), {
    positioned: (i) => positioned[i],
    repHold: (i) => hold[i],
    frozen: (i) => { if (!hold[i]) opened = true; return d[i].frozen || (opened && hold[i]); },
    world3d: (i) => d[i].world3d,
  });
  let n = 0;
  for (const e of out.events) if (e.kind === "rep") events.push({ t: e.t - t0, kind: "rep", n: ++n });
  events.sort((a, b) => a.t - b.t);
  const liveI = d.findIndex((x) => x.positioned && !x.repHold && x.frame.personDetected);
  const live = { openedAt: liveI < 0 ? null : d[liveI].frame.timestamp - t0, reps: rec.live.repCount };
  return { timeline: { events, app: "opening replay" }, reps: out.repCount, openedAt, live, log };
}
