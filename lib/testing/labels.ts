// ============================================================
// lib/testing/labels.ts
// ============================================================
// Ground truth for the rep engine (docs/ARCHITECTURE.md, "Proof first: shoulder abduction", part 1). A label says,
// attempt by attempt, what SHOULD have happened in a recording: counted, or missed and why. The scoreboard
// (scoreboard.test.ts) lines the engine's events up with the labels and scores it: reps counted correctly, good reps
// failed, bad reps passed, and fault reasons right.
//
// Labels live next to the recordings (`lib/testing/recordings/<recording>.labels.json`) and, like them, are never
// committed. The owner's scripted runs (ABDUCTION_SCRIPT, a fixed 8-rep order of good reps and faults) give labels whose
// answers are known in advance: `labelsFromScript`.
// Pure. Tested by labels.test.ts.
// ============================================================

import type { RecEvent } from "@/lib/testing/recording";

/** Why an attempt should be missed, in the coach's words. */
export type Fault = "in_front" | "bent_elbow" | "too_low" | "hold" | "other_arm" | "one_side" | "other";
export type Expected = { kind: "counted" } | { kind: "missed"; fault: Fault };

export type Labels = {
  /** The recording's file name, e.g. "A-51BBDC07-3-shoulder_abduction_left.json.gz". */
  recording: string;
  /** Who labelled it and how: "script" (the owner's scripted run) or "review" (watched and marked). */
  source: "script" | "review";
  attempts: Expected[];
  note?: string;
};

/** The engine's failure reasons, as the faults they mean. */
export const REASON_FAULT: Record<string, Fault> = {
  failed_form: "in_front",            // abduction: lifted forward instead of out to the side
  failed_straight_arm: "bent_elbow",
  failed_height: "too_low",
  failed_hold: "hold",
  failed_isolation: "other_arm",
  failed_bilateral_participation: "one_side",
};

/**
 * The owner's scripted run for shoulder abduction (docs/ARCHITECTURE.md): 8 attempts, the answer known in advance.
 * Both-arms runs skip rep 7 (the other arm is part of the exercise).
 */
export const ABDUCTION_SCRIPT: Expected[] = [
  { kind: "counted" },
  { kind: "missed", fault: "in_front" },
  { kind: "counted" },
  { kind: "missed", fault: "bent_elbow" },
  { kind: "missed", fault: "too_low" },
  { kind: "missed", fault: "hold" },
  { kind: "missed", fault: "other_arm" },
  { kind: "counted" },
];

export function labelsFromScript(recording: string, both: boolean): Labels {
  const attempts = both ? ABDUCTION_SCRIPT.filter((a) => !(a.kind === "missed" && a.fault === "other_arm")) : ABDUCTION_SCRIPT;
  return { recording, source: "script", attempts: attempts.map((a) => ({ ...a })) };
}

/** What the engine decided for one attempt: counted, missed (with its fault), or nothing at all. */
export type Outcome = { kind: "counted" } | { kind: "missed"; fault: Fault } | { kind: "none" };

const outcomeOf = (e: RecEvent): Outcome =>
  e.kind === "rep" ? { kind: "counted" } : { kind: "missed", fault: REASON_FAULT[e.reason ?? ""] ?? "other" };

/**
 * Line the engine's events up with the labelled attempts, in order (an edit-distance alignment: an attempt the engine
 * said nothing about is "none"; an event no attempt explains is an extra). Matching a counted event to a counted label,
 * or a miss to a miss, is preferred; a miss with the wrong reason still lines up with a miss.
 */
export function align(expected: Expected[], events: RecEvent[]): { pairs: Array<{ expected: Expected; got: Outcome }>; extras: Outcome[] } {
  const got = events.map(outcomeOf);
  const n = expected.length, m = got.length;
  const cost = (e: Expected, g: Outcome) => (e.kind === g.kind ? (e.kind === "missed" && g.kind === "missed" && e.fault !== g.fault ? 0.3 : 0) : 1);
  // An attempt with no event, or an event with no attempt. Dearer than one mismatch, so when the counts agree each
  // attempt is paired with an event in order (a forward lift wrongly counted is a mismatch, not a skip and an extra).
  const SKIP = 1.2;
  const d: number[][] = Array.from({ length: n + 1 }, (_, i) => Array.from({ length: m + 1 }, (_, j) => (i + j) * SKIP));
  for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++) {
    d[i][j] = Math.min(d[i - 1][j - 1] + cost(expected[i - 1], got[j - 1]), d[i - 1][j] + SKIP, d[i][j - 1] + SKIP);
  }
  const pairs: Array<{ expected: Expected; got: Outcome }> = [];
  const extras: Outcome[] = [];
  let i = n, j = m;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && Math.abs(d[i][j] - (d[i - 1][j - 1] + cost(expected[i - 1], got[j - 1]))) < 1e-9) {
      pairs.unshift({ expected: expected[i - 1], got: got[j - 1] }); i--; j--;
    } else if (i > 0 && Math.abs(d[i][j] - (d[i - 1][j] + SKIP)) < 1e-9) {
      pairs.unshift({ expected: expected[i - 1], got: { kind: "none" } }); i--;
    } else { extras.unshift(got[j - 1]); j--; }
  }
  return { pairs, extras };
}

export type Score = {
  attempts: number;
  /** Counted exactly when it should have been (good reps counted, bad reps not counted). */
  correct: number;
  goodReps: number;
  goodFailed: number;      // good reps the engine did not count
  badReps: number;
  badPassed: number;       // bad reps the engine counted
  faultsRight: number;     // bad reps missed for the right reason
  /** Per fault: how many there were, and how many were caught (not counted). */
  byFault: Partial<Record<Fault, { n: number; caught: number; reasonRight: number }>>;
  extras: number;          // events no attempt explains
};

export function score(labels: Labels, events: RecEvent[]): Score {
  const { pairs, extras } = align(labels.attempts, events);
  const s: Score = { attempts: pairs.length, correct: 0, goodReps: 0, goodFailed: 0, badReps: 0, badPassed: 0, faultsRight: 0, byFault: {}, extras: extras.length };
  for (const { expected, got } of pairs) {
    if (expected.kind === "counted") {
      s.goodReps++;
      if (got.kind === "counted") s.correct++; else s.goodFailed++;
    } else {
      s.badReps++;
      const f = (s.byFault[expected.fault] ??= { n: 0, caught: 0, reasonRight: 0 });
      f.n++;
      if (got.kind === "counted") s.badPassed++;
      else {
        s.correct++;
        f.caught++;
        if (got.kind === "missed" && got.fault === expected.fault) { f.reasonRight++; s.faultsRight++; }
      }
    }
  }
  return s;
}

/** Add scores up (several recordings, one exercise). */
export function total(scores: Score[]): Score {
  const t: Score = { attempts: 0, correct: 0, goodReps: 0, goodFailed: 0, badReps: 0, badPassed: 0, faultsRight: 0, byFault: {}, extras: 0 };
  for (const s of scores) {
    for (const k of ["attempts", "correct", "goodReps", "goodFailed", "badReps", "badPassed", "faultsRight", "extras"] as const) t[k] += s[k];
    for (const [f, v] of Object.entries(s.byFault) as Array<[Fault, { n: number; caught: number; reasonRight: number }]>) {
      const x = (t.byFault[f] ??= { n: 0, caught: 0, reasonRight: 0 });
      x.n += v.n; x.caught += v.caught; x.reasonRight += v.reasonRight;
    }
  }
  return t;
}

/** The proof's pass criteria (docs/ARCHITECTURE.md), checked on a total. */
export function passCriteria(t: Score): Array<{ name: string; ok: boolean; detail: string }> {
  const pct = (a: number, b: number) => (b ? Math.round((100 * a) / b) : 100);
  const fault = (f: Fault, min: number, name: string) => {
    const v = t.byFault[f];
    return { name, ok: !v || v.caught / v.n >= min, detail: v ? `${v.caught}/${v.n} caught (${pct(v.caught, v.n)}%)` : "no attempts" };
  };
  return [
    { name: "good reps failed under 1 in 20", ok: !t.goodReps || t.goodFailed / t.goodReps < 0.05, detail: `${t.goodFailed}/${t.goodReps} failed` },
    fault("in_front", 0.9, "lifted forward caught 9 in 10"),
    fault("bent_elbow", 0.8, "bent elbow caught 8 in 10"),
    fault("too_low", 0.8, "too low caught 8 in 10"),
    fault("other_arm", 0.8, "other arm caught 8 in 10"),
  ];
}
