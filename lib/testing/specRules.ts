// ============================================================
// lib/testing/specRules.ts — the session spec's rules, in code (docs/SESSION_SPEC.md)
// ============================================================
// The owner and the physio agreed what a good session is (docs/SESSION_SPEC.md, "Measurable rules"). This is that
// list, one entry per rule: what it says, its target, how it is checked, and whether the app meets it today. The
// whole-start replay's checks (startReplay.ts `startCheck`) and the session check's (sessionCheck.ts `check`) are
// tagged with the rule they test (`CHECK_RULE`).
//
// The status is a ratchet (startReplay.test.ts): a rule marked "met" must never fail on any saved recording, and a
// rule marked "not_met" that stops failing everywhere must be marked "met" (so it can't quietly slip back).
// "live" and "not_yet" rules are not judged by the replay. Keep this list and the doc in step.
// ============================================================

export type RuleStatus = "met" | "not_met";
export type RuleCheck = "replay" | "live" | "not_yet";

export type SpecRule = {
  id: string;
  says: string;
  target: string;
  /** replay: the whole-start replay judges it; live: only a live session shows it; not_yet: no check exists yet. */
  check: RuleCheck;
  status: RuleStatus;
  /** Why not met, or what would make it checkable. */
  note?: string;
};

export const SPEC_RULES: SpecRule[] = [
  { id: "R1", says: "Returning patient, same room: camera on to reps open", target: "20 s or less (per-patient setting)", check: "live", status: "not_met",
    note: "v0.143.0: the same position as last time is checked quietly; the replay, played as a returning patient, opens the reps about 3 s after placing on every recording (slow_return, at most 8 s). How long placing takes a returning patient needs live sessions (the recordings are first sessions)." },
  { id: "R2", says: "New patient: placed to reps open", target: "60 s or less", check: "replay", status: "met" },
  { id: "R3", says: "Between exercises: last rep of one to reps open on the next", target: "15 s or less", check: "live", status: "not_met",
    note: "The replay plays one exercise at a time; measured from live logs. v0.172.0: every live session logs it (TRANSITION: the last exercise's end to the next one's first try). Test 005 took 18-57 s: before the demo came a wrap-up (3.5 s), \"Perfect, I can see you clearly\" with the patient kept in place (3.2 s), then the announcement (18-19.5 s in the browser voice: the natural voice had no credits). The first two are gone between exercises." },
  { id: "R4", says: "Only one line at a time; a line is cut only by safety or the patient starting", target: "always", check: "replay", status: "met" },
  { id: "R5", says: "No \"All set\" or \"Perfect\" within 4 s of a fix line", target: "always", check: "replay", status: "met" },
  { id: "R6", says: "Every exercise announced before its reps open", target: "always", check: "replay", status: "met" },
  { id: "R7", says: "The announcement is short", target: "12 s or less spoken", check: "replay", status: "met",
    note: "v0.142.0: trimmed (the dose in one sentence, the proper name the first time only); it ran about 14 s." },
  { id: "R8", says: "During a hold only \"Hold.\" (or the numbered count, a setting); nothing heard after the hold ends", target: "nothing after the hold", check: "replay", status: "met",
    note: "v0.146.0: the hold is the word alone by default (the run on 2026-12-22: the browser voice's count ran past every hold, then the rep's number)." },
  { id: "R9", says: "No tip while lifting or holding; tips only between reps", target: "a setting, default 1 per 3 reps", check: "not_yet", status: "not_met",
    note: "Tips come from the coaching brain, which the replay does not run yet." },
  { id: "R10", says: "\"Welcome back\" only after a real absence, once the set is under way", target: "20 s or more out of view", check: "replay", status: "met" },
  { id: "R11", says: "A light or clothing warning only when tracking is affected", target: "always", check: "replay", status: "met" },
  { id: "R12", says: "Numbers said as one phrase, never split", target: "always", check: "replay", status: "met" },
  { id: "R13", says: "Calibration: whole body in view, then one movement kept in the picture", target: "15 s or less clean, 5 s or less returning", check: "replay", status: "met",
    note: "v0.150.0 (the owner: simplify it): placed only with the whole body seen; one movement, fixed and tried up to 3 times, no time limit while fixing; the replay's calibration pass: a clean movement in 9.9 s at most. Before: v0.142.0: the limit covers the whole check (the wait for the room's look included), with time kept for the closing line, and a fix is asked only with time left to act on it; it ran up to 37 s. v0.143.0: a returning patient in the same scene is checked quietly in 2.5 s (the replay, played as a returning patient: every recording). v0.146.0: measured from the check's first line (the wait for the room's look before it is silent, at most 10 s); a sweep is asked only with time for it to finish and is never cut; the replay adds a patient who sweeps (24 of 30 all set, about 26 s)." },
  { id: "R14", says: "Pain or a fall: every other line stops and the safety question is asked", target: "within 1 s", check: "not_yet", status: "not_met",
    note: "Needs a replay of a pain or fall moment." },
  { id: "R15", says: "Words per exercise outside the announcement and count", target: "40 words or fewer for 6 reps", check: "not_yet", status: "not_met" },
  { id: "R16", says: "End-of-session summary", target: "20 s or less spoken", check: "not_yet", status: "not_met" },
  { id: "R17", says: "The rep's line is over before the next lift starts; no rep numbers by default", target: "at most 0.5 s into the next lift", check: "replay", status: "met",
    note: "v0.147.0 (the owner, after the run on 2026-12-22: the rep's number after \"Hold.\" sounded like a broken countdown, and was still being said as the next lift began): no numbers; \"Down.\" as a hold ends, the praise and \"Last one\" in the hold's own words; the next lift stops a rep line still playing. The replay models the browser voice's measured length of short lines (about 1.2 s plus the words)." },
];

/** Each check (a fault's `rule`) and the spec rule it tests. A check not listed here is a general fault ("other"). */
export const CHECK_RULE: Record<string, string> = {
  slow_start: "R2",
  talked_over: "R4", instructions_collide: "R4", placed_over_instruction: "R4",
  contradiction: "R5", placed_line_during_check: "R5",
  no_announcement: "R6", reps_before_announcement: "R6", rep_before_announcement: "R6", announced_twice: "R6",
  announcement_long: "R7",
  count_after_hold: "R8",
  back_after_short_absence: "R10", greeting_mid_session: "R10",
  light_false_alarm: "R11",
  number_split: "R12",
  setup_check_long: "R13",
  slow_return: "R1",
  rep_line_late: "R17",
};

export const ruleOf = (check: string): string => CHECK_RULE[check] ?? "other";
export const specRule = (id: string): SpecRule | undefined => SPEC_RULES.find((r) => r.id === id);
