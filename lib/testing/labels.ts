// ============================================================
// lib/testing/labels.ts
// ============================================================
// Ground truth for the rep engine (docs/ARCHITECTURE.md, "Proof first: shoulder abduction").
//
// Labels record OBSERVATIONS, not verdicts (the owner: "we are dealing with patients, old people, rehabs, non fit
// people… ROM will be different"). For each attempt: did it reach the PATIENT'S OWN target (the one set in that
// recording's prescription, e.g. 65° for a stiff shoulder), was it held, and which faults were present. Whether it should
// count follows from those, for that patient (`expectedOf`): reached, held and no faults. So the same labels judge
// measurement (did the system see what was done?) without baking one fit person's idea of a "good rep" into them.
// Whether a physio would count it is a separate check, physio agreement, done later with real patients.
//
// The scoreboard (scoreboard.test.ts) lines the engine's events up with the labelled attempts and scores it: attempts
// found, clean attempts failed, flawed attempts passed, and each fault caught.
// Labels live next to the recordings (`lib/testing/recordings/<recording>.labels.json`) and are never committed.
// Pure. Tested by labels.test.ts.
// ============================================================

import type { RecEvent } from "@/lib/testing/recording";

/** What can be wrong with an attempt. */
export type Fault =
  | "in_front"        // abduction: lifted forward instead of out to the side
  | "bent_elbow"
  | "too_low"         // short of the patient's own target
  | "hold"            // reached it, but not held
  | "other_arm"       // the other arm lifted too (one-arm exercises)
  | "one_side"        // both-arms exercise done with one side
  | "trunk_lean"      // leaning the body to get the arm higher (a common compensation)
  | "shoulder_hitch"  // shrugging the shoulder up to get the arm higher
  | "other";

/** One attempt, as it was done. */
export type Attempt = {
  /** Reached the patient's own target (the recording's prescription), not a textbook height. */
  reached: boolean;
  held: boolean;
  faults: Fault[];
  /** Roughly how high, if known (degrees, the exercise's scale). For the angle check once the engine reports peaks. */
  approxPeakDeg?: number;
  note?: string;
};

export type Labels = {
  /** The recording's file name, e.g. "A-51BBDC07-3-shoulder_abduction_left.json.gz". */
  recording: string;
  /** "script": the owner's scripted run; "review": watched and marked. */
  source: "script" | "review";
  attempts: Attempt[];
  note?: string;
};

export type Expected = { kind: "counted" } | { kind: "missed"; faults: Fault[] };

/** Whether an attempt should count for THIS patient, from what was done. */
export function expectedOf(a: Attempt): Expected {
  const faults: Fault[] = [...a.faults];
  if (!a.reached && !faults.includes("too_low")) faults.push("too_low");
  if (a.reached && !a.held && !faults.includes("hold")) faults.push("hold");
  return faults.length ? { kind: "missed", faults } : { kind: "counted" };
}

/** The engine's failure reasons, as the faults they mean. */
export const REASON_FAULT: Record<string, Fault> = {
  failed_form: "in_front",            // abduction: lifted forward instead of out to the side
  failed_straight_arm: "bent_elbow",
  failed_height: "too_low",
  failed_hold: "hold",
  failed_isolation: "other_arm",
  failed_bilateral_participation: "one_side",
  failed_balance: "trunk_lean",
};

const clean = (o: Partial<Attempt> = {}): Attempt => ({ reached: true, held: true, faults: [], ...o });

/**
 * The owner's scripted runs (docs/ARCHITECTURE.md). "Normal": moving freely, the default target. "Limited": simulating a
 * stiff, weak shoulder (the protocol assigned with a lower target, about 65°): slow, a little shaky, the compensations
 * patients use. Rep 7 (the other arm) is skipped on both-arms runs.
 */
export const SCRIPTS: Record<"abduction" | "abduction_limited", Attempt[]> = {
  abduction: [
    clean(),
    clean({ faults: ["in_front"], note: "lifted forward instead of out to the side" }),
    clean(),
    clean({ faults: ["bent_elbow"] }),
    clean({ reached: false, note: "only half way" }),
    clean({ held: false, note: "reached it, dropped straight away" }),
    clean({ faults: ["other_arm"] }),
    clean(),
  ],
  abduction_limited: [
    clean({ note: "slow, to the personal target" }),
    clean({ faults: ["trunk_lean"], note: "leaning the body away to get higher" }),
    clean({ note: "a little shaky, held" }),
    clean({ reached: false, note: "well short, about 40°" }),
    clean({ held: false, note: "reached it, couldn't hold" }),
    clean({ note: "slow" }),
    clean({ faults: ["shoulder_hitch"], note: "shrugging the shoulder up" }),
    clean(),
  ],
};

export function labelsFromScript(recording: string, script: keyof typeof SCRIPTS, both: boolean): Labels {
  const attempts = SCRIPTS[script].filter((a) => !(both && a.faults.includes("other_arm")));
  return { recording, source: "script", attempts: attempts.map((a) => ({ ...a, faults: [...a.faults] })) };
}

/** What the engine decided for one attempt: counted, missed (with its fault), or nothing at all. */
export type Outcome = { kind: "counted" } | { kind: "missed"; fault: Fault } | { kind: "none" };

const outcomeOf = (e: RecEvent): Outcome =>
  e.kind === "rep" ? { kind: "counted" } : { kind: "missed", fault: REASON_FAULT[e.reason ?? ""] ?? "other" };

/**
 * Line the engine's events up with the labelled attempts, in order (an edit-distance alignment: an attempt the engine
 * said nothing about is "none"; an event no attempt explains is an extra). A counted event pairs best with an attempt
 * that should count, a miss with one that should be missed (best of all when the reason is one of its faults).
 */
export function align(attempts: Attempt[], events: RecEvent[]): { pairs: Array<{ attempt: Attempt; got: Outcome }>; extras: Outcome[] } {
  const exp = attempts.map(expectedOf);
  const got = events.map(outcomeOf);
  const n = exp.length, m = got.length;
  // One event per attempt: pair them in order. (A best-fit alignment would shift a run with many wrong verdicts so that
  // it looks better than it is.)
  if (n === m) return { pairs: attempts.map((attempt, k) => ({ attempt, got: got[k] })), extras: [] };
  const cost = (e: Expected, g: Outcome) => (e.kind !== g.kind ? 1
    : e.kind === "missed" && g.kind === "missed" && !e.faults.includes(g.fault) ? 0.3 : 0);
  // An attempt with no event, or an event with no attempt. Dearer than one mismatch, so when the counts agree each
  // attempt is paired with an event in order (a forward lift wrongly counted is a mismatch, not a skip and an extra).
  const SKIP = 1.2;
  const d: number[][] = Array.from({ length: n + 1 }, (_, i) => Array.from({ length: m + 1 }, (_, j) => (i + j) * SKIP));
  for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++) {
    d[i][j] = Math.min(d[i - 1][j - 1] + cost(exp[i - 1], got[j - 1]), d[i - 1][j] + SKIP, d[i][j - 1] + SKIP);
  }
  const pairs: Array<{ attempt: Attempt; got: Outcome }> = [];
  const extras: Outcome[] = [];
  let i = n, j = m;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && Math.abs(d[i][j] - (d[i - 1][j - 1] + cost(exp[i - 1], got[j - 1]))) < 1e-9) {
      pairs.unshift({ attempt: attempts[i - 1], got: got[j - 1] }); i--; j--;
    } else if (i > 0 && Math.abs(d[i][j] - (d[i - 1][j] + SKIP)) < 1e-9) {
      pairs.unshift({ attempt: attempts[i - 1], got: { kind: "none" } }); i--;
    } else { extras.unshift(got[j - 1]); j--; }
  }
  return { pairs, extras };
}

export type FaultScore = { n: number; caught: number; named: number };
export type Score = {
  attempts: number;
  /** The engine did something with the attempt (counted it, or missed it): it saw it. */
  found: number;
  /** Counted exactly when it should have been, for this patient. */
  correct: number;
  cleanAttempts: number;
  cleanFailed: number;     // clean attempts (reached the patient's target, held, no faults) not counted
  flawed: number;
  flawedPassed: number;    // attempts with a fault the engine counted
  /** Per fault: how many attempts had it, how many were not counted (caught), how many named this fault. */
  byFault: Partial<Record<Fault, FaultScore>>;
  extras: number;          // events no attempt explains
};

const empty = (): Score => ({ attempts: 0, found: 0, correct: 0, cleanAttempts: 0, cleanFailed: 0, flawed: 0, flawedPassed: 0, byFault: {}, extras: 0 });

export function score(labels: Labels, events: RecEvent[]): Score {
  const { pairs, extras } = align(labels.attempts, events);
  const s = empty();
  s.attempts = pairs.length;
  s.extras = extras.length;
  for (const { attempt, got } of pairs) {
    if (got.kind !== "none") s.found++;
    const e = expectedOf(attempt);
    if (e.kind === "counted") {
      s.cleanAttempts++;
      if (got.kind === "counted") s.correct++; else s.cleanFailed++;
      continue;
    }
    s.flawed++;
    if (got.kind === "counted") s.flawedPassed++; else s.correct++;
    for (const f of e.faults) {
      const fs = (s.byFault[f] ??= { n: 0, caught: 0, named: 0 });
      fs.n++;
      if (got.kind !== "counted") fs.caught++;
      if (got.kind === "missed" && got.fault === f) fs.named++;
    }
  }
  return s;
}

/** Add scores up (several recordings, one exercise). */
export function total(scores: Score[]): Score {
  const t = empty();
  for (const s of scores) {
    for (const k of ["attempts", "found", "correct", "cleanAttempts", "cleanFailed", "flawed", "flawedPassed", "extras"] as const) t[k] += s[k];
    for (const [f, v] of Object.entries(s.byFault) as Array<[Fault, FaultScore]>) {
      const x = (t.byFault[f] ??= { n: 0, caught: 0, named: 0 });
      x.n += v.n; x.caught += v.caught; x.named += v.named;
    }
  }
  return t;
}

/**
 * The proof's measurement criteria (docs/ARCHITECTURE.md), on a total. Relative to each patient's own target, so a slow,
 * limited but clean rep must count. Shoulder hitch is reported, without a bar yet (it is hard to see from the front).
 */
export function passCriteria(t: Score): Array<{ name: string; ok: boolean | null; detail: string }> {
  const pct = (a: number, b: number) => (b ? Math.round((100 * a) / b) : 100);
  const fault = (f: Fault, min: number | null, name: string) => {
    const v = t.byFault[f];
    return { name, ok: !v ? true : min === null ? null : v.caught / v.n >= min,
      detail: v ? `${v.caught}/${v.n} caught (${pct(v.caught, v.n)}%), named ${v.named}` : "no attempts" };
  };
  return [
    { name: "attempts found 19 in 20", ok: !t.attempts || t.found / t.attempts >= 0.95, detail: `${t.found}/${t.attempts}` },
    { name: "clean attempts failed under 1 in 20 (each patient's own target)", ok: !t.cleanAttempts || t.cleanFailed / t.cleanAttempts < 0.05, detail: `${t.cleanFailed}/${t.cleanAttempts} failed` },
    fault("in_front", 0.9, "lifted forward caught 9 in 10"),
    fault("bent_elbow", 0.8, "bent elbow caught 8 in 10"),
    fault("too_low", 0.8, "short of the target caught 8 in 10"),
    fault("other_arm", 0.8, "other arm caught 8 in 10"),
    fault("trunk_lean", 0.8, "trunk lean caught 8 in 10"),
    fault("shoulder_hitch", null, "shoulder hitch (reported, no bar yet)"),
  ];
}
