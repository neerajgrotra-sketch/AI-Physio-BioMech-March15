// ============================================================
// lib/playbook/playbook.ts
// ============================================================
// The Situation Playbook, S3 (docs/LEENA.md Part 4; v0.49.0): one manager that knows every situation the session is
// in, which one is in charge, and how long each lasted. This first step moves today's situations in as DETECTORS over
// one snapshot of the session (`PlaybookSnapshot`, built once a frame in SessionRunner from the parts that already
// decide them: the flow, presence, the away watcher, placement, the stand question, the rep coach, the ceiling). It
// changed nothing Leena says or does. It gives:
//   - SITUATION log entries: start, in charge, end, each with its timing;
//   - `inCharge`, the highest-priority situation going on (TRACE `sit=`), for the next steps, where the ladders move in
//     and the brain may act only when nothing is in charge;
//   - `summary()`, how often and how long each happened (logged at the end of the session).
// Each situation has a priority (safety and system highest), the stages it may start in, a detector, and how long it
// must last to start (`startMs`) and to end (`endMs`), so one frame's flicker neither starts nor ends it.
// Ladders (v0.50.0, S3 step 2): a situation may carry its response as steps (`ladder`, each due on the snapshot and
// the time in the situation, run once) and a step when it ends by itself (`onEnd`). The manager says which step is
// due ("step" events); SessionRunner carries it out. The first one moved in is walking away (`walked_away`, which
// replaced the old away watcher's effect): pause the coaching and say so, the countdown, save and close, welcome back.
// Pure: playbook.test.ts.
// ============================================================

export type SituationGroup = "safety" | "system" | "people" | "presence" | "framing" | "body" | "tracking" | "movement" | "coaching";

/** One frame of the session, as the parts already see it. */
export type PlaybookSnapshot = {
  now: number;
  /** The voice stage (flow.voiceStage): idle, greeting, positioning, reach, exercise, rest, away, paused, done. */
  stage: string;
  /** The flow's phase: idle, greeting, placing, running, paused, ending, done. */
  phase: string;
  hidden: boolean;
  /** The patient seen (PresenceTracker). */
  seen: boolean;
  /** The walk-away watcher: present, paused, countdown, end. */
  away: string;
  placed: boolean;
  /** The placement's first problem (the prerequisite failure id) while not placed. */
  issue: string | null;
  handsCut: boolean;
  /** The rep engine's phase (ready, lifting, top, holding, lowering, complete). */
  repPhase: string | null;
  /** The rep coach's wrong arm or leg call is live. */
  wrongLimb: boolean;
  /** The lift path is wrong (out to the side in a forward raise, in front in abduction). */
  wrongMove: boolean;
  /** Past the precaution's ceiling in this rep (v0.48.0). */
  overCeiling: boolean;
  /** v0.50.0: the walk-away watch is on (running, not paused, no rest screen, no summary), the time since the patient
   *  was last seen, and the Coach Lab's away times (seconds). */
  watchAway?: boolean;
  unseenMs?: number;
  awayTimes?: { pause: number; countdown: number; end: number };
  /** v0.51.0: the rep loop's prerequisite gate is holding the reps (placement isn't met); the placement ladder speaks
   *  only then, as the gate's own voice did. */
  gateHolding?: boolean;
  /** v0.52.0: the coaching moments the brain watches for (lib/brain/situations.ts kinds: tiring, struggling,
   *  recurring_fault, stopped_short, hesitating, doing_well, back_after_away), read between reps. */
  coaching?: string[];
  /** v0.61.0: the person lock isn't sure which person is the patient (lib/people/personLock.ts); reps are frozen. */
  peopleUnsure?: boolean;
  /** v0.79.0: the person lock is asking the patient to raise a hand (why), or null. */
  peopleAsk?: string | null;
  /** v0.82.0: the fall check is open (lib/conductor/goals/fall.ts): she is asking after a possible fall. */
  fall?: boolean;
  /** v0.83.0: the stop check is open (lib/conductor/goals/stop.ts): crossed arms, she is asking if they want to stop. */
  stop?: boolean;
};

/** A step: due on the snapshot and the time in the situation; run once, or again every `every` ms while still due. */
export type LadderStep = { id: string; due: (s: PlaybookSnapshot, inMs: number) => boolean; every?: number;
  /** Only once another step has run, at least `ms` ago. */
  after?: { step: string; ms: number } };

export type SituationDef = {
  id: string;
  group: SituationGroup;
  priority: number;
  /** Voice stages it may start in (it ends wherever it is). Empty: any. */
  stages: string[];
  detect: (s: PlaybookSnapshot) => boolean;
  startMs: number;
  endMs: number;
  /** What it means, for the log and the physio. */
  words: string;
  /** Its response, step by step (each run once per time it happens), and the step when it ends by itself. */
  ladder?: LadderStep[];
  onEnd?: string;
  /** What the situation is about now (the placement problem's id): when it changes, the ladder starts again. */
  key?: (s: PlaybookSnapshot) => string | null;
};

/** The placement ladder (v0.51.0, was the rep loop's prerequisite gate voice): the problem's message, then its short
 *  repeat every 8 s while it lasts; again from the start when the problem changes; only while the gate holds. */
const PLACEMENT_LADDER: LadderStep[] = [
  { id: "say", due: (s) => !!s.gateHolding },
  { id: "retry", due: (s) => !!s.gateHolding, after: { step: "say", ms: 8000 }, every: 8000 },
];

/** The away times in force (the Coach Lab's, else the defaults: 10 s, 60 s, 90 s). */
export const awayTimesOf = (s: PlaybookSnapshot) => s.awayTimes ?? { pause: 10, countdown: 60, end: 90 };

/** The placement's question moments: the stand question and the first look are their own situation. */
const QUESTION_SET = new Set(["stand_choice", "stand_wait", "looking", "look_close", "stand_close", "look_nobody"]);
/** v0.96.0: the set-up goal's failures are all `setup_…` (it speaks for itself). */
const QUESTION_ISSUES = { has: (id: string) => QUESTION_SET.has(id) || id.startsWith("setup_") };
const REP_MOVING = new Set(["lifting", "top", "holding", "lowering"]);

/** Today's situations (docs/LEENA.md Part 3), highest priority first. */
export const SITUATIONS: SituationDef[] = [
  // v0.82.0 (S4): a possible fall. The fall check (a conductor goal) asks and listens; the Playbook logs it and puts it
  // in charge, so the brain and every lower ladder keep quiet meanwhile.
  { id: "possible_fall", group: "safety", priority: 98, stages: [], startMs: 0, endMs: 0,
    detect: (s) => !!s.fall, words: "a possible fall: asking if they're all right" },
  // v0.83.0 (S4): the stop signal. The stop check (a conductor goal) asks and listens; the Playbook logs it, in charge.
  { id: "stop_signal", group: "safety", priority: 97, stages: [], startMs: 0, endMs: 0,
    detect: (s) => !!s.stop, words: "arms crossed: asking if they want to stop" },
  { id: "tab_hidden", group: "system", priority: 90, stages: [], startMs: 0, endMs: 0,
    detect: (s) => s.hidden, words: "the page was hidden (another tab or app)" },
  // Walking away (v0.50.0, was the away watcher's effect in SessionRunner): unseen for the pause time while the watch
  // is on -> "pause" (coaching off, "I can't see you…"); the countdown time -> "countdown"; the end time -> "end"
  // (saved as paused, the session ends); seen again (or "I'm back") -> "back" (coaching on, "Welcome back").
  { id: "walked_away", group: "presence", priority: 82, stages: [], startMs: 0, endMs: 0,
    detect: (s) => !!s.watchAway && (s.unseenMs ?? 0) >= awayTimesOf(s).pause * 1000, words: "away long enough to pause the session",
    ladder: [
      { id: "pause", due: () => true },
      { id: "countdown", due: (s) => (s.unseenMs ?? 0) >= awayTimesOf(s).countdown * 1000 },
      { id: "end", due: (s) => (s.unseenMs ?? 0) >= awayTimesOf(s).end * 1000 },
    ],
    onEnd: "back" },
  { id: "left_frame", group: "presence", priority: 80, stages: ["exercise", "reach", "rest", "away", "positioning"], startMs: 0, endMs: 0,
    detect: (s) => s.phase === "running" && !s.seen, words: "left the picture" },
  { id: "not_seen_yet", group: "presence", priority: 78, stages: ["positioning"], startMs: 1000, endMs: 0,
    detect: (s) => s.phase === "placing" && !s.seen, words: "not in view yet" },
  // v0.61.0 (S5, the owner's decision 3): someone else where the patient is, or a sudden jump to another person.
  // The reps are already frozen by the loop; after a second she says she'll wait, again every 15 s.
  { id: "not_just_you", group: "people", priority: 74, stages: ["exercise", "reach", "positioning"], startMs: 1000, endMs: 500,
    detect: (s) => !!s.peopleUnsure && (s.phase === "running" || s.phase === "placing") && s.seen,
    words: "not sure which person is the patient (someone else close by, or the tracking jumped)",
    // v0.79.0: asking for a raised hand starts the ladder again with the ask.
    key: (s) => s.peopleAsk ?? "wait",
    ladder: [
      { id: "say", due: () => true },
      { id: "retry", due: () => true, after: { step: "say", ms: 15000 }, every: 15000 },
    ] },
  { id: "hands_cut", group: "framing", priority: 70, stages: [], startMs: 0, endMs: 0,
    detect: (s) => s.handsCut, words: "raised hands out of the top of the picture" },
  // The first look and the stand question: the ask and its short repeat go through the placement ladder (the first
  // look's empty messages say nothing; its own lines are still FirstLook's).
  { id: "question", group: "body", priority: 66, stages: [], startMs: 0, endMs: 0,
    detect: (s) => !!s.issue && QUESTION_ISSUES.has(s.issue), words: "looking at them, or asking to sit or stand",
    ladder: PLACEMENT_LADDER, key: (s) => s.issue },
  // Not placed (v0.51.0: it carries the placement ladder, so it starts at once and in any stage, as the gate's voice did).
  { id: "not_placed", group: "framing", priority: 64, stages: [], startMs: 0, endMs: 0,
    detect: (s) => !s.placed && !!s.issue && !QUESTION_ISSUES.has(s.issue) && (s.phase === "placing" || s.phase === "running"),
    words: "not placed where the camera can measure", ladder: PLACEMENT_LADDER, key: (s) => s.issue },
  { id: "past_ceiling", group: "movement", priority: 50, stages: ["exercise"], startMs: 0, endMs: 0,
    detect: (s) => s.overCeiling && !!s.repPhase && REP_MOVING.has(s.repPhase), words: "past the physio's precaution ceiling" },
  { id: "wrong_limb", group: "movement", priority: 48, stages: ["exercise", "reach"], startMs: 0, endMs: 300,
    detect: (s) => s.wrongLimb, words: "moving the wrong arm or leg" },
  { id: "wrong_move", group: "movement", priority: 46, stages: ["exercise"], startMs: 300, endMs: 300,
    detect: (s) => s.wrongMove && !!s.repPhase && REP_MOVING.has(s.repPhase), words: "the wrong movement (forward instead of out to the side, or the reverse)" },
  // The bottom of the stack (v0.52.0, S3 step 4): the coaching moments Leena's brain answers. They never stop the brain;
  // anything above them does (`mayCoach`).
  { id: "coaching", group: "coaching", priority: 10, stages: ["exercise"], startMs: 0, endMs: 0,
    detect: (s) => !!s.coaching?.length, words: "a coaching moment (tiring, struggling, a repeated fault, hesitating, doing well…)",
    key: (s) => (s.coaching?.length ? [...s.coaching].sort().join("+") : null) },
];

const GROUP = new Map(SITUATIONS.map((d) => [d.id, d.group]));

/** May Leena's brain act now? Only when nothing is in charge, or only a coaching moment (the brain's own business). */
export const mayCoach = (inCharge: string | null) => inCharge === null || GROUP.get(inCharge) === "coaching";

export type SituationEvent =
  | { type: "start"; id: string; at: number }
  | { type: "step"; id: string; step: string; at: number }
  | { type: "change"; id: string; key: string | null; from: string | null; at: number }
  | { type: "end"; id: string; at: number; ms: number }
  | { type: "charge"; id: string | null; from: string | null; at: number };

type State = { active: boolean; since: number; pendingSince: number | null; count: number; totalMs: number;
  /** When each step last ran in this occurrence (or since the key changed), and the key. */
  done: Map<string, number>; key: string | null; keySince: number };
const fresh = (): State => ({ active: false, since: 0, pendingSince: null, count: 0, totalMs: 0, done: new Map(), key: null, keySince: 0 });

export class Playbook {
  private s = new Map<string, State>();
  private _inCharge: string | null = null;
  constructor(private defs: SituationDef[] = SITUATIONS) {
    for (const d of defs) this.s.set(d.id, fresh());
  }

  get inCharge(): string | null { return this._inCharge; }
  isActive(id: string): boolean { return this.s.get(id)?.active ?? false; }
  active(): string[] { return this.defs.filter((d) => this.s.get(d.id)!.active).map((d) => d.id); }

  /** One frame: update every detector, then who is in charge. Returns what changed. */
  update(snap: PlaybookSnapshot): SituationEvent[] {
    const ev: SituationEvent[] = [];
    const now = snap.now;
    for (const d of this.defs) {
      const st = this.s.get(d.id)!;
      const on = d.detect(snap);
      if (!st.active) {
        const may = on && (!d.stages.length || d.stages.includes(snap.stage));
        if (!may) { st.pendingSince = null; continue; }
        if (st.pendingSince === null) st.pendingSince = now;
        if (now - st.pendingSince >= d.startMs) {
          st.active = true; st.since = st.pendingSince; st.pendingSince = null; st.count += 1; st.done = new Map();
          st.key = d.key ? d.key(snap) : null; st.keySince = st.since;
          ev.push({ type: "start", id: d.id, at: now });
          this.steps(d, st, snap, ev);
        }
      } else {
        if (on) {
          st.pendingSince = null;
          if (d.key) {
            const k = d.key(snap);
            if (k !== st.key) { ev.push({ type: "change", id: d.id, key: k, from: st.key, at: now }); st.key = k; st.keySince = now; st.done = new Map(); }
          }
          this.steps(d, st, snap, ev);
          continue;
        }
        if (st.pendingSince === null) st.pendingSince = now;
        if (now - st.pendingSince >= d.endMs) {
          const ms = st.pendingSince - st.since;
          st.active = false; st.totalMs += ms; st.pendingSince = null;
          ev.push({ type: "end", id: d.id, at: now, ms });
          if (d.onEnd) ev.push({ type: "step", id: d.id, step: d.onEnd, at: now });
        }
      }
    }
    const top = this.defs.filter((d) => this.s.get(d.id)!.active).sort((a, b) => b.priority - a.priority)[0]?.id ?? null;
    if (top !== this._inCharge) { ev.push({ type: "charge", id: top, from: this._inCharge, at: now }); this._inCharge = top; }
    return ev;
  }

  private steps(d: SituationDef, st: State, snap: PlaybookSnapshot, ev: SituationEvent[]) {
    for (const step of d.ladder ?? []) {
      const last = st.done.get(step.id);
      if (last !== undefined && (step.every === undefined || snap.now - last < step.every)) continue;
      if (step.after) { const a = st.done.get(step.after.step); if (a === undefined || snap.now - a < step.after.ms) continue; }
      if (!step.due(snap, snap.now - st.keySince)) continue;
      st.done.set(step.id, snap.now);
      ev.push({ type: "step", id: d.id, step: step.id, at: snap.now });
    }
  }

  /** Close whatever is going on (the session ended): no end steps. */
  close(now: number): SituationEvent[] {
    const ev: SituationEvent[] = [];
    for (const d of this.defs) {
      const st = this.s.get(d.id)!;
      if (!st.active) continue;
      const ms = now - st.since;
      st.active = false; st.totalMs += ms; st.pendingSince = null;
      ev.push({ type: "end", id: d.id, at: now, ms });
    }
    if (this._inCharge !== null) { ev.push({ type: "charge", id: null, from: this._inCharge, at: now }); this._inCharge = null; }
    return ev;
  }

  /** How often and how long each situation happened. */
  summary(): { id: string; count: number; totalMs: number }[] {
    return this.defs.map((d) => ({ id: d.id, ...this.s.get(d.id)! })).filter((x) => x.count > 0)
      .map(({ id, count, totalMs }) => ({ id, count, totalMs }));
  }

  reset() { for (const d of this.defs) this.s.set(d.id, fresh()); this._inCharge = null; }
}

const DEF = new Map(SITUATIONS.map((d) => [d.id, d]));

/** One SITUATION log line for an event. */
export function eventLine(e: SituationEvent): string {
  if (e.type === "start") return `start ${e.id} (${DEF.get(e.id)?.words ?? e.id})`;
  if (e.type === "end") return `end ${e.id} after ${(e.ms / 1000).toFixed(1)} s`;
  if (e.type === "step") return `step ${e.id}: ${e.step}`;
  if (e.type === "change") return `${e.id} now ${e.key ?? "?"} (was ${e.from ?? "?"})`;
  return `in charge: ${e.id ?? "nothing"}${e.from ? ` (was ${e.from})` : ""}`;
}

/** The summary in one line, for the end of the session. */
export function summaryLine(sum: { id: string; count: number; totalMs: number }[]): string {
  if (!sum.length) return "no situations";
  return sum.map((x) => `${x.id} ×${x.count} (${Math.round(x.totalMs / 1000)} s)`).join(", ");
}
