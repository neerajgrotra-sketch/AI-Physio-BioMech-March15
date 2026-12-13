// ============================================================
// lib/coach/planTrack.ts
// ============================================================
// How the plan is going, live (docs/COACH_PLAN.md C3, v0.86.0). For each exercise with a plan (C2), `PlanTracker`
// follows the plan's focus faults rep by rep: seen (from the rep's failure reason, where the camera measures the fault),
// cued (a line Leena said that carries one of the fault's cues, a correction said within `FOLLOW_MS` of a rep that
// showed it, or a correction said during the attempt that then showed it: run A-25DE63B1's "That's out to the side…"
// came mid-lift, before the miss was judged, and was not counted, v0.87.2), and fixed (the next rep after a cue was clean of it). It notes each ease against the plan's order, and
// keeps a running verdict (`assess`: on track / working on it / off track) with the reason, an event when it changes.
//
// The brain reads `brainLines` (what to correct first, how it is going, the plan's next ease); the run keeps `record()`
// (session_results.plan_cycle.track) for the physio's full-cycle view and for the review after the session (C4).
// Words only: it never changes what counts. Pure: planTrack.test.ts.
// ============================================================

import { WATCH } from "@/lib/brief/watchFor";
import type { CoachingSpec } from "@/lib/coach/coachingSpec";
import { EASE_WORDS, type EaseStep, type ExercisePlan } from "@/lib/coach/planFacts";

export const FOLLOW_MS = 6000;      // a correction said this soon after a rep that showed the fault counts as its cue
export const OFF_AFTER_CUES = 2;    // the first focus fault still there after this many cues = off track
export const MISS_RUN = 3;          // this many misses in a row = off track
export const FIX_WITHIN = 2;        // the scoreboard counts a cue as working when the fault is gone within this many reps
const CORRECTING = new Set(["correction", "coach", "ai", "rep", "wrapup"]);

export type Verdict = "on_track" | "working" | "off_track";
export const VERDICT_WORDS: Record<Verdict, string> = { on_track: "On track", working: "Working on it", off_track: "Off track" };

export type TrackEvent = {
  /** ms since the exercise started */
  t: number;
  kind: "start" | "seen" | "cue" | "fixed" | "still" | "ease" | "assess" | "end";
  fault?: string;
  text: string;
};

/** `tried`: cue windows that reached a rep (a cue, then the next `FIX_WITHIN` reps); `fixed2`: those where a rep in the
 *  window was clean of the fault (the scoreboard's cue-to-fix rate, C5). `fixed`: the very next rep was clean. */
export type FocusCount = { faultId: string; label: string; measured: boolean; seen: number; cued: number; planCue: number; fixed: number; tried: number; fixed2: number };

export type ExerciseTrack = {
  index: number; slug: string; name: string;
  startedAt: number; endedAt: number | null;
  reps: number; counted: number; misses: number;
  focus: FocusCount[];
  eases: { step: EaseStep; asPlanned: boolean; detail: string }[];
  verdict: Verdict; why: string;
  events: TrackEvent[];
  ended: "done" | "moved_on" | "stopped" | null;
};

type Live = ExerciseTrack & {
  plan: ExercisePlan; spec: CoachingSpec | null;
  missRun: number;
  lastRepAt: number | null; lastRepFaults: string[];
  cuePending: Set<string>;      // faults cued since their last showing, waiting for the next rep
  cuesSinceFix: Map<string, number>;
  window: Map<string, { left: number; counted: boolean }>; // the scoreboard's window after a cue
  midRep: { text: string; at: number }[]; // corrections said during the attempt, not yet tied to a fault
};

const norm = (s: string) => s.toLowerCase().replace(/[^a-z ]+/g, " ").replace(/\s+/g, " ").trim();

function detectOf(faultId: string): string[] {
  return WATCH.find((w) => w.id === faultId)?.detect ?? [];
}

export class PlanTracker {
  private ex = new Map<number, Live>();
  private cur: number | null = null;

  start(index: number, slug: string, name: string, plan: ExercisePlan, spec: CoachingSpec | null, at: number): void {
    const focus: FocusCount[] = plan.focus.map((f) => ({ faultId: f.faultId, label: f.label, measured: detectOf(f.faultId).length > 0, seen: 0, cued: 0, planCue: 0, fixed: 0, tried: 0, fixed2: 0 }));
    const live: Live = {
      index, slug, name, startedAt: at, endedAt: null, reps: 0, counted: 0, misses: 0, focus, eases: [],
      verdict: "on_track", why: "Just started.", events: [{ t: 0, kind: "start", text: `Plan: "${plan.aim}" First: ${plan.focus.map((f) => f.label.toLowerCase()).join(", then ")}.` }],
      ended: null, plan, spec, missRun: 0, lastRepAt: null, lastRepFaults: [], cuePending: new Set(), cuesSinceFix: new Map(), window: new Map(), midRep: [],
    };
    this.ex.set(index, live);
    this.cur = index;
  }

  /** The exercise under way, if it has a plan. */
  get current(): ExerciseTrack | null { return this.cur === null ? null : this.ex.get(this.cur) ?? null; }

  rep(r: { ok: boolean; reason: string | null; at: number }): void {
    const e = this.live();
    if (!e || e.endedAt) return;
    e.reps++;
    if (r.ok) { e.counted++; e.missRun = 0; } else { e.misses++; e.missRun++; }
    const showed: string[] = [];
    for (const f of e.focus) {
      if (!f.measured) continue;
      const shows = !!r.reason && detectOf(f.faultId).includes(r.reason);
      const wasCued = e.cuePending.has(f.faultId);
      if (shows) {
        f.seen++; showed.push(f.faultId);
        e.events.push({ t: r.at - e.startedAt, kind: wasCued ? "still" : "seen", fault: f.faultId,
          text: wasCued ? `Rep ${e.reps}: ${f.label.toLowerCase()} still there after the cue` : `Rep ${e.reps}: ${f.label.toLowerCase()}` });
      } else if (wasCued) {
        f.fixed++;
        e.cuesSinceFix.set(f.faultId, 0);
        e.events.push({ t: r.at - e.startedAt, kind: "fixed", fault: f.faultId, text: `Rep ${e.reps}: ${f.label.toLowerCase()} fixed after the cue` });
      }
      e.cuePending.delete(f.faultId);
      const w = e.window.get(f.faultId);
      if (w) {
        if (!w.counted) { f.tried++; w.counted = true; }
        if (!shows) { f.fixed2++; e.window.delete(f.faultId); }
        else if (--w.left <= 0) e.window.delete(f.faultId);
      }
    }
    // A correction said during this attempt is the cue for the fault the attempt then showed.
    const mid = e.midRep[e.midRep.length - 1];
    if (mid) for (const id of showed) {
      const f = e.focus.find((x) => x.faultId === id);
      if (f && !e.cuePending.has(id)) this.cue(e, f, mid.text, mid.at, false, false);
    }
    e.midRep = [];
    e.lastRepAt = r.at; e.lastRepFaults = showed;
    this.assess(e, r.at);
  }

  /** Every line Leena said (the voice's log). */
  said(text: string, source: string, at: number): void {
    const e = this.live();
    if (!e || e.endedAt) return;
    const n = norm(text);
    if (!n) return;
    let tied = false;
    for (const f of e.focus) {
      const planCue = e.plan.focus.find((x) => x.faultId === f.faultId)?.cue ?? "";
      const specCues = e.spec?.faults.find((x) => x.id === f.faultId)?.cues ?? [];
      const isPlan = !!planCue && n.includes(norm(planCue));
      const carries = isPlan || specCues.some((c) => norm(c) && n.includes(norm(c)));
      const follows = !carries && CORRECTING.has(source) && source !== "rep" && e.lastRepAt !== null && at - e.lastRepAt <= FOLLOW_MS
        && e.lastRepFaults.includes(f.faultId) && !e.cuePending.has(f.faultId);
      if (!carries && !follows) continue;
      tied = true;
      this.cue(e, f, text, at, isPlan, carries);
    }
    if (!tied && source === "correction") e.midRep.push({ text, at });
  }

  private cue(e: Live, f: FocusCount, text: string, at: number, isPlan: boolean, carries: boolean): void {
    f.cued++;
    if (isPlan) f.planCue++;
    e.cuePending.add(f.faultId);
    const open = e.window.get(f.faultId);
    if (open) open.left = FIX_WITHIN; else e.window.set(f.faultId, { left: FIX_WITHIN, counted: false });
    e.cuesSinceFix.set(f.faultId, (e.cuesSinceFix.get(f.faultId) ?? 0) + 1);
    e.events.push({ t: at - e.startedAt, kind: "cue", fault: f.faultId,
      text: `Cue for ${f.label.toLowerCase()}${isPlan ? " (the plan's)" : carries ? " (from the spec)" : " (a correction)"}: "${text.slice(0, 120)}"` });
  }

  /** The brain's moves that ease the exercise, against the plan's order. */
  adapt(action: { type: string; target?: number | null; reps?: number | null; holdS?: number | null }, at: number): void {
    const e = this.live();
    if (!e || e.endedAt) return;
    const steps: { step: EaseStep; detail: string }[] = [];
    if (action.type === "demonstrate_again") steps.push({ step: "demonstrate", detail: "showed the movement again" });
    if (action.type === "ease") {
      if (action.holdS != null) steps.push({ step: "hold", detail: `hold to ${action.holdS} s` });
      if (action.reps != null) steps.push({ step: "reps", detail: `reps to ${action.reps}` });
      if (action.target != null) steps.push({ step: "target", detail: "a lower target" });
    }
    for (const s of steps) {
      const used = new Set(e.eases.map((x) => x.step));
      const expected = e.plan.ease.find((x) => !used.has(x)) ?? null;
      const asPlanned = expected === null || expected === s.step;
      e.eases.push({ step: s.step, asPlanned, detail: s.detail });
      e.events.push({ t: at - e.startedAt, kind: "ease", text: `Eased: ${s.detail}${asPlanned ? " (as planned)" : expected ? ` (the plan said ${EASE_WORDS[expected]} first)` : ""}` });
    }
  }

  finish(at: number, how: "done" | "moved_on" | "stopped" = "done"): void {
    const e = this.live();
    if (!e || e.endedAt) return;
    e.endedAt = at; e.ended = how;
    e.events.push({ t: at - e.startedAt, kind: "end", text: `${how === "done" ? "Finished" : how === "moved_on" ? "Moved on" : "Stopped"}: ${e.counted} counted of ${e.reps} tried. ${VERDICT_WORDS[e.verdict]}: ${e.why}` });
    this.cur = null;
  }

  /** For the brain's view (C3): what to correct first, how it is going, and the plan's next ease. */
  brainLines(): string[] {
    const e = this.live();
    if (!e) return [];
    const used = new Set(e.eases.map((x) => x.step));
    const next = e.plan.ease.find((x) => !used.has(x));
    const lines = [
      `Aim said to the patient: "${e.plan.aim}"`,
      `Correct in the plan's order: ${e.plan.focus.map((f, i) => `${i + 1}. ${f.label.toLowerCase()} (start with "${f.cue}")`).join("; ")}. Correct the first one before the second.`,
      ...e.focus.map((f) => `  - ${f.label}: ${f.measured ? `seen in ${f.seen} of ${e.reps} reps` : "not measured by the camera"}, cued ${f.cued} time${f.cued === 1 ? "" : "s"}${f.measured ? `, fixed after a cue ${f.fixed} time${f.fixed === 1 ? "" : "s"}` : ""}.`),
      `How the plan is going: ${VERDICT_WORDS[e.verdict]} (${e.why})`,
      next ? `If you need to ease, the plan's next step: ${EASE_WORDS[next]}.` : "Every step of the plan's easing has been used.",
    ];
    if (e.plan.success) lines.push(`Success today: ${e.plan.success}`);
    return lines;
  }

  record(): ExerciseTrack[] {
    return Array.from(this.ex.values()).sort((a, b) => a.startedAt - b.startedAt).map(({ plan: _p, spec: _s, missRun: _m, lastRepAt: _l, lastRepFaults: _f, cuePending: _c, cuesSinceFix: _x, window: _w, midRep: _mr, ...t }) => ({
      ...t, focus: t.focus.map((f) => ({ ...f })), eases: t.eases.map((x) => ({ ...x })), events: t.events.slice(0, 200),
    }));
  }

  private live(): Live | null { return this.cur === null ? null : this.ex.get(this.cur) ?? null; }

  private assess(e: Live, at: number): void {
    const first = e.focus.find((f) => f.measured) ?? null;
    let v: Verdict = "on_track", why = `${e.counted} of ${e.reps} counted`;
    const stuck = first ? (e.cuesSinceFix.get(first.faultId) ?? 0) >= OFF_AFTER_CUES && e.lastRepFaults.includes(first.faultId) : false;
    if (e.missRun >= MISS_RUN) { v = "off_track"; why = `${e.missRun} misses in a row`; }
    else if (stuck && first) { v = "off_track"; why = `${first.label.toLowerCase()} still there after ${e.cuesSinceFix.get(first.faultId)} cues`; }
    else if (e.lastRepFaults.length) {
      const f = e.focus.find((x) => x.faultId === e.lastRepFaults[0])!;
      v = "working"; why = `${f.label.toLowerCase()} in the last rep${f.fixed ? `, fixed after a cue before` : ""}`;
    } else if (e.focus.some((f) => f.fixed > 0)) why += `; ${e.focus.filter((f) => f.fixed > 0).map((f) => f.label.toLowerCase()).join(", ")} fixed after cues`;
    if (v !== e.verdict) e.events.push({ t: at - e.startedAt, kind: "assess", text: `${VERDICT_WORDS[v]}: ${why}` });
    e.verdict = v; e.why = why;
  }
}

/** The run's tracks, cleaned on the server (session_results.plan_cycle.track). */
export function cleanTracks(raw: unknown): ExerciseTrack[] | null {
  if (!Array.isArray(raw)) return null;
  const s = (v: unknown, n: number) => (typeof v === "string" ? v.slice(0, n) : "");
  const i = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.round(v) : 0);
  const verdicts: Verdict[] = ["on_track", "working", "off_track"];
  const kinds: TrackEvent["kind"][] = ["start", "seen", "cue", "fixed", "still", "ease", "assess", "end"];
  const out: ExerciseTrack[] = [];
  for (const t of raw.slice(0, 30)) {
    if (!t || typeof t !== "object" || !s((t as any).slug, 80)) continue;
    const x = t as any;
    out.push({
      index: i(x.index), slug: s(x.slug, 80), name: s(x.name, 120), startedAt: i(x.startedAt), endedAt: x.endedAt == null ? null : i(x.endedAt),
      reps: i(x.reps), counted: i(x.counted), misses: i(x.misses),
      focus: (Array.isArray(x.focus) ? x.focus : []).slice(0, 3).map((f: any) => ({ faultId: s(f?.faultId, 60), label: s(f?.label, 80), measured: !!f?.measured,
        seen: i(f?.seen), cued: i(f?.cued), planCue: i(f?.planCue), fixed: i(f?.fixed),
        tried: f?.tried == null ? Math.min(i(f?.cued), i(f?.fixed) + i(f?.seen)) : i(f?.tried), fixed2: f?.fixed2 == null ? i(f?.fixed) : i(f?.fixed2) })),
      eases: (Array.isArray(x.eases) ? x.eases : []).slice(0, 8).filter((e: any) => ["demonstrate", "hold", "reps", "target"].includes(e?.step))
        .map((e: any) => ({ step: e.step, asPlanned: !!e.asPlanned, detail: s(e.detail, 80) })),
      verdict: verdicts.includes(x.verdict) ? x.verdict : "on_track", why: s(x.why, 200),
      events: (Array.isArray(x.events) ? x.events : []).slice(0, 200).filter((e: any) => kinds.includes(e?.kind))
        .map((e: any) => ({ t: i(e.t), kind: e.kind, ...(e.fault ? { fault: s(e.fault, 60) } : {}), text: s(e.text, 240) })),
      ended: ["done", "moved_on", "stopped"].includes(x.ended) ? x.ended : null,
    });
  }
  return out.length ? out : null;
}
