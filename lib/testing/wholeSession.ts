// ============================================================
// lib/testing/wholeSession.ts
// ============================================================
// v0.126.0, step 2 of the plan to get one session to run start to end (the owner, 19 Dec: "we can't seem to have a
// single session ... that actually runs properly from start to the end"). Each fix was checked against the last run's
// failure, one exercise at a time; a fix for one exercise could break another, found only in the next live run.
//
// The whole-session check replays every recorded exercise, grouped into the sessions they came from, in order, and reports
// per exercise: reps counted of the target, the misses, whether it finished, the time the patient tried while held
// (per hold) and the longest such stretch. wholeSession.test.ts compares the whole report with the last accepted one
// (wholeSessionBaseline.json, counts only: no movement data), so any change to how any recorded session plays out fails
// until it is looked at and accepted (UPDATE_WHOLE_SESSION=1), and it names exercises left stuck.
//
// Limits: the recordings keep the gates the live session had (placed, reps held, paused, the person check), which
// the replay can't work out again; the session's talk and timing (SessionRunner) aren't replayed. Recordings are
// local only (never committed), so the check runs where they have been pulled.
// ============================================================

import { readdirSync } from "node:fs";
import { join } from "node:path";
import { loadRecording } from "@/lib/testing/loadRecording";
import { replayRecording } from "@/lib/testing/replay";
import type { HoldReason } from "@/lib/session/stallWatch";

/** An exercise is stuck when the patient tried this long, held, in one stretch. */
export const STUCK_MS = 20000;

export type ExerciseCheck = {
  file: string;
  index: number;
  slug: string;
  target: number;
  reps: number;
  fails: string[];
  finished: boolean;
  /** Seconds tried while held, per hold (rounded). */
  heldTrying: Partial<Record<HoldReason, number>>;
  /** The longest stretch tried while held, seconds (rounded). */
  stuckS: number;
};

export type SessionCheck = { session: string; exercises: ExerciseCheck[] };

const s1 = (ms: number) => Math.round(ms / 1000);

export function checkFile(dir: string, file: string): ExerciseCheck & { session: string } {
  const rec = loadRecording(join(dir, file));
  const r = replayRecording(rec);
  const held: Partial<Record<HoldReason, number>> = {};
  for (const [k, v] of Object.entries(r.heldTrying) as Array<[HoldReason, number]>) if (s1(v) > 0) held[k] = s1(v);
  return {
    session: rec.sessionId ?? file.split("-").slice(0, 2).join("-"),
    file, index: rec.index, slug: rec.slug, target: rec.prescription.repTarget,
    reps: r.repCount, fails: r.events.filter((e) => e.kind === "fail").map((e) => e.reason ?? "?"),
    finished: r.phase === "complete", heldTrying: held, stuckS: s1(r.longestStuckMs),
  };
}

/** Every recording in `dir`, as the sessions they came from, each exercise in order. */
export function checkAll(dir: string): SessionCheck[] {
  const files = readdirSync(dir).filter((f) => f.endsWith(".json.gz") || f.endsWith(".json") && !f.endsWith(".labels.json")).sort();
  const by = new Map<string, ExerciseCheck[]>();
  for (const f of files) {
    const { session, ...c } = checkFile(dir, f);
    if (!by.has(session)) by.set(session, []);
    by.get(session)!.push(c);
  }
  return [...by.entries()].map(([session, ex]) => ({ session, exercises: ex.sort((a, b) => a.index - b.index || a.file.localeCompare(b.file)) }));
}

/** Why an exercise is stuck, or null. */
export function stuckWhy(c: ExerciseCheck): string | null {
  if (c.stuckS * 1000 < STUCK_MS) return null;
  const top = (Object.entries(c.heldTrying) as Array<[string, number]>).sort((a, b) => b[1] - a[1])[0];
  return `tried ${c.stuckS} s in a row while held${top ? ` (mostly by ${top[0]}, ${top[1]} s)` : ""}`;
}

/** The report as lines, one per exercise. */
export function reportLines(all: SessionCheck[]): string[] {
  const out: string[] = [];
  for (const s of all) {
    out.push(`session ${s.session.slice(0, 8)}: ${s.exercises.length} recordings, ${s.exercises.filter((e) => e.finished).length} finished`);
    for (const e of s.exercises) {
      const why = stuckWhy(e);
      out.push(`  ${e.file.padEnd(54)} ${String(e.reps).padStart(2)}/${e.target} ${e.finished ? "done" : "    "} ${e.fails.length} missed${why ? `  STUCK: ${why}` : ""}`);
    }
  }
  return out;
}

/** The baseline kept: per file, what the replay gives (no movement data). */
export type Baseline = Record<string, { reps: number; fails: string[]; finished: boolean; stuckS: number }>;
export function baselineOf(all: SessionCheck[]): Baseline {
  const b: Baseline = {};
  for (const s of all) for (const e of s.exercises) b[e.file] = { reps: e.reps, fails: e.fails, finished: e.finished, stuckS: e.stuckS };
  return b;
}

/** What changed from the baseline, in words (empty: nothing). Files only one side has are left out (pulled or not). */
export function changes(was: Baseline, now: Baseline): string[] {
  const out: string[] = [];
  for (const [f, n] of Object.entries(now)) {
    const w = was[f];
    if (!w) continue;
    const bits: string[] = [];
    if (w.reps !== n.reps) bits.push(`reps ${w.reps} -> ${n.reps}`);
    if (w.fails.join(",") !== n.fails.join(",")) bits.push(`misses [${w.fails.join(", ")}] -> [${n.fails.join(", ")}]`);
    if (w.finished !== n.finished) bits.push(n.finished ? "now finishes" : "NO LONGER FINISHES");
    if (Math.abs(w.stuckS - n.stuckS) > 2) bits.push(`stuck ${w.stuckS} s -> ${n.stuckS} s`);
    if (bits.length) out.push(`${f}: ${bits.join("; ")}`);
  }
  return out;
}
