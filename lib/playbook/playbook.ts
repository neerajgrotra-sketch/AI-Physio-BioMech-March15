// ============================================================
// lib/playbook/playbook.ts
// ============================================================
// The Situation Playbook, S3 (docs/LEENA.md Part 4; v0.49.0): one manager that knows every situation the session is
// in, which one is in charge, and how long each lasted. This first step moves today's situations in as DETECTORS over
// one snapshot of the session (`PlaybookSnapshot`, built once a frame in SessionRunner from the parts that already
// decide them: the flow, presence, the away watcher, placement, the stand question, the rep coach, the ceiling). It
// changes nothing Leena says or does: the modules keep their ladders for now. It gives:
//   - SITUATION log entries: start, in charge, end, each with its timing;
//   - `inCharge`, the highest-priority situation going on (TRACE `sit=`), for the next steps, where the ladders move in
//     and the brain may act only when nothing is in charge;
//   - `summary()`, how often and how long each happened (logged at the end of the session).
// Each situation has a priority (safety and system highest), the stages it may start in, a detector, and how long it
// must last to start (`startMs`) and to end (`endMs`), so one frame's flicker neither starts nor ends it.
// Pure: playbook.test.ts.
// ============================================================

export type SituationGroup = "safety" | "system" | "people" | "presence" | "framing" | "body" | "tracking" | "movement";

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
};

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
};

/** The placement's question moments: the stand question and the first look are their own situation. */
const QUESTION_ISSUES = new Set(["stand_choice", "stand_wait", "looking", "look_close", "look_nobody"]);
const REP_MOVING = new Set(["lifting", "top", "holding", "lowering"]);

/** Today's situations (docs/LEENA.md Part 3), highest priority first. */
export const SITUATIONS: SituationDef[] = [
  { id: "tab_hidden", group: "system", priority: 90, stages: [], startMs: 0, endMs: 0,
    detect: (s) => s.hidden, words: "the page was hidden (another tab or app)" },
  { id: "away_long", group: "presence", priority: 82, stages: [], startMs: 0, endMs: 0,
    detect: (s) => s.away === "paused" || s.away === "countdown" || s.away === "end", words: "away long enough to pause the session" },
  { id: "left_frame", group: "presence", priority: 80, stages: ["exercise", "reach", "rest", "away", "positioning"], startMs: 0, endMs: 0,
    detect: (s) => s.phase === "running" && !s.seen, words: "left the picture" },
  { id: "not_seen_yet", group: "presence", priority: 78, stages: ["positioning"], startMs: 1000, endMs: 0,
    detect: (s) => s.phase === "placing" && !s.seen, words: "not in view yet" },
  { id: "hands_cut", group: "framing", priority: 70, stages: [], startMs: 0, endMs: 0,
    detect: (s) => s.handsCut, words: "raised hands out of the top of the picture" },
  { id: "question", group: "body", priority: 66, stages: [], startMs: 0, endMs: 300,
    detect: (s) => !!s.issue && QUESTION_ISSUES.has(s.issue), words: "looking at them, or asking to sit or stand" },
  { id: "not_placed", group: "framing", priority: 64, stages: ["positioning", "exercise", "reach"], startMs: 500, endMs: 300,
    detect: (s) => s.seen && !s.placed && !!s.issue && !QUESTION_ISSUES.has(s.issue) && (s.phase === "placing" || s.phase === "running"),
    words: "not placed where the camera can measure" },
  { id: "past_ceiling", group: "movement", priority: 50, stages: ["exercise"], startMs: 0, endMs: 0,
    detect: (s) => s.overCeiling && !!s.repPhase && REP_MOVING.has(s.repPhase), words: "past the physio's precaution ceiling" },
  { id: "wrong_limb", group: "movement", priority: 48, stages: ["exercise", "reach"], startMs: 0, endMs: 300,
    detect: (s) => s.wrongLimb, words: "moving the wrong arm or leg" },
  { id: "wrong_move", group: "movement", priority: 46, stages: ["exercise"], startMs: 300, endMs: 300,
    detect: (s) => s.wrongMove && !!s.repPhase && REP_MOVING.has(s.repPhase), words: "the wrong movement (forward instead of out to the side, or the reverse)" },
];

export type SituationEvent =
  | { type: "start"; id: string; at: number }
  | { type: "end"; id: string; at: number; ms: number }
  | { type: "charge"; id: string | null; from: string | null; at: number };

type State = { active: boolean; since: number; pendingSince: number | null; count: number; totalMs: number };

export class Playbook {
  private s = new Map<string, State>();
  private _inCharge: string | null = null;
  constructor(private defs: SituationDef[] = SITUATIONS) {
    for (const d of defs) this.s.set(d.id, { active: false, since: 0, pendingSince: null, count: 0, totalMs: 0 });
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
          st.active = true; st.since = st.pendingSince; st.pendingSince = null; st.count += 1;
          ev.push({ type: "start", id: d.id, at: now });
        }
      } else {
        if (on) { st.pendingSince = null; continue; }
        if (st.pendingSince === null) st.pendingSince = now;
        if (now - st.pendingSince >= d.endMs) {
          const ms = st.pendingSince - st.since;
          st.active = false; st.totalMs += ms; st.pendingSince = null;
          ev.push({ type: "end", id: d.id, at: now, ms });
        }
      }
    }
    const top = this.defs.filter((d) => this.s.get(d.id)!.active).sort((a, b) => b.priority - a.priority)[0]?.id ?? null;
    if (top !== this._inCharge) { ev.push({ type: "charge", id: top, from: this._inCharge, at: now }); this._inCharge = top; }
    return ev;
  }

  /** Close whatever is going on (the session ended). */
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

  reset() { for (const d of this.defs) this.s.set(d.id, { active: false, since: 0, pendingSince: null, count: 0, totalMs: 0 }); this._inCharge = null; }
}

const DEF = new Map(SITUATIONS.map((d) => [d.id, d]));

/** One SITUATION log line for an event. */
export function eventLine(e: SituationEvent): string {
  if (e.type === "start") return `start ${e.id} (${DEF.get(e.id)?.words ?? e.id})`;
  if (e.type === "end") return `end ${e.id} after ${(e.ms / 1000).toFixed(1)} s`;
  return `in charge: ${e.id ?? "nothing"}${e.from ? ` (was ${e.from})` : ""}`;
}

/** The summary in one line, for the end of the session. */
export function summaryLine(sum: { id: string; count: number; totalMs: number }[]): string {
  if (!sum.length) return "no situations";
  return sum.map((x) => `${x.id} ×${x.count} (${Math.round(x.totalMs / 1000)} s)`).join(", ");
}
