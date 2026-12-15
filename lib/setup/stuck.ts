// ============================================================
// lib/setup/stuck.ts
// ============================================================
// v0.94.0 (the owner: placement, calibration and the stand question "are still mostly fixed steps … your run showed
// how they break when something unexpected happens"): Leena notices when the set-up is stuck, looks, and changes tack.
//
// Notice (`StuckWatch`, fed every frame): placing with the same problem for `PLACING_SAME_MS` (or unplaced for
// `PLACING_ANY_MS`) with the patient in view; the calibration's rest step still not still after her first "keep still";
// a calibration lift refused for a broken rule. Each once per station or check, at most `STUCK_LOOKS` a session.
//
// Look and diagnose: one picture (face pixelated) goes to Leena's look (lib/vision/look.ts, why "stuck") with what she
// tried and what the numbers show; Claude picks the likeliest cause (`STUCK_CAUSES`) and ONE move (`STUCK_MOVES`).
//
// Act within guardrails (`stuckMove`): only the moves `MOVES_FOR` the kind of stuck allows; a line with degrees or over
// `MAX_WORDS` words is dropped; no move ever changes a target, the reps, the hold or what counts. Each move is kept as
// an adaptation ("What Leena decided" on the admin result) and logged (STUCK). With no look (vision off, no answer) the
// set-up carries on as before. Pure; tested by stuck.test.ts.
// ============================================================

export type StuckKind = "placing" | "rest_still" | "lift_refused";

export const STUCK_CAUSES = [
  "in_hand",            // something held in a hand (a phone, a cup)
  "too_close",
  "too_far",
  "camera_angle",       // the camera tilted, too low or too high
  "posture",            // sitting / standing not as Leena thinks
  "furniture",          // a chair, armrest or table in the way
  "light",
  "clothing",
  "other_person",
  "not_understanding",  // the patient doesn't seem to follow what is asked
  "natural_rest",       // the arms rest naturally where they are (a lap, an armrest), just not perfectly still
  "unclear",
] as const;
export type StuckCause = (typeof STUCK_CAUSES)[number];

export const STUCK_MOVES = [
  "say",                // one plain request, in other words
  "accept_rest",        // take the arms' rest as it is (calibration rest step)
  "show_again",         // demonstrate the calibration lift again
  "standard_settings",  // end the calibration with the usual settings
  "none",
] as const;
export type StuckMove = (typeof STUCK_MOVES)[number];

/** What each kind of stuck allows. Nothing here touches targets, reps, holds or counting. */
export const MOVES_FOR: Record<StuckKind, StuckMove[]> = {
  placing: ["say", "none"],
  rest_still: ["say", "accept_rest", "none"],
  lift_refused: ["say", "show_again", "standard_settings", "none"],
};

export const STUCK_LOOKS = 3;
export const PLACING_SAME_MS = 20_000;
export const PLACING_ANY_MS = 35_000;
export const MAX_WORDS = 25;
const MAX_DETAIL = 200;

export type StuckTrigger = { kind: StuckKind; key: string; detail: string };

/** The answer's `stuck` part, checked for its kind. */
export type StuckAnswer = { cause: StuckCause; move: StuckMove; say: string | null; detail: string; refused?: string };

export class StuckWatch {
  private n = 0;
  private seen = new Set<string>();
  private problem: string | null = null;
  private problemSince: number | null = null;
  private unplacedSince: number | null = null;

  constructor(private readonly max = STUCK_LOOKS) {}

  get count() { return this.n; }

  private take(kind: StuckKind, key: string, detail: string): StuckTrigger | null {
    const k = `${kind}:${key}`;
    if (this.n >= this.max || this.seen.has(k)) return null;
    this.seen.add(k); this.n += 1;
    return { kind, key: k, detail: detail.slice(0, MAX_DETAIL) };
  }

  /** Every frame while placing. `problem`: the first placement problem's id; `message`: what she has been saying. */
  placing(t: number, station: string, present: boolean, placed: boolean, problem?: string | null, message?: string | null): StuckTrigger | null {
    if (!present || placed || !station) { this.problem = null; this.problemSince = null; this.unplacedSince = null; return null; }
    this.unplacedSince ??= t;
    const id = problem ?? "";
    if (id !== this.problem) { this.problem = id; this.problemSince = t; }
    const same = t - (this.problemSince ?? t), any = t - this.unplacedSince;
    if (same < PLACING_SAME_MS && any < PLACING_ANY_MS) return null;
    const tr = this.take("placing", station, same >= PLACING_SAME_MS && id
      ? `placing stuck on the same problem (${id}) for ${Math.round(same / 1000)} s${message ? `; Leena keeps saying: "${message}"` : ""}`
      : `not placed after ${Math.round(any / 1000)} s with the patient in view${id ? `; the problem now: ${id}` : ""}${message ? `; Leena says: "${message}"` : ""}`);
    if (tr) { this.problemSince = t; this.unplacedSince = t; }
    return tr;
  }

  /** Every frame of an arm check. `check`: the check's key; `rest`: in its rest step; `nags`: "keep still" said;
   *  `fails`: lifts refused; `arm`/`other`: the readings now, for the detail. */
  calibration(check: string, c: { rest: boolean; nags: number; fails: number; done: boolean; lastRefused?: string | null;
    arm?: number | null; other?: number | null }): StuckTrigger | null {
    if (c.done) return null;
    const at = (v?: number | null) => (v === null || v === undefined ? "?" : `${Math.round(v)}°`);
    if (c.rest && c.nags >= 1) {
      return this.take("rest_still", check, `the calibration's rest step: the arms never kept still for 3 s, "keep still" said ${c.nags} time(s); arm reading ${at(c.arm)}, other arm ${at(c.other)}`);
    }
    if (c.fails >= 1) {
      return this.take("lift_refused", check, `a calibration lift was refused (${c.lastRefused ?? "a rule broken"}); one more refusal and the usual settings are used`);
    }
    return null;
  }
}

const clip = (s: unknown, n: number) => (typeof s === "string" ? s.replace(/\s+/g, " ").trim().slice(0, n) : "");
const DEGREES = /\d+\s*(°|degrees?)/i;
const words = (s: string) => s.split(/\s+/).filter(Boolean).length;

/** Claude's `stuck` field, checked (no kind yet: `stuckMove` applies the guardrails). Null if missing. */
export function cleanStuck(v: unknown): StuckAnswer | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const cause = (STUCK_CAUSES as readonly string[]).includes(o.cause as string) ? o.cause as StuckCause : "unclear";
  const move = (STUCK_MOVES as readonly string[]).includes(o.move as string) ? o.move as StuckMove : "none";
  let say: string | null = clip(o.say, 240) || null;
  if (say && (DEGREES.test(say) || words(say) > MAX_WORDS)) say = null;
  return { cause, move, say, detail: clip(o.detail, MAX_DETAIL) };
}

/** The guardrails: the move only if this kind of stuck allows it; "say" needs a line. Else the line alone, or nothing. */
export function stuckMove(kind: StuckKind, a: StuckAnswer | null): StuckAnswer | null {
  if (!a) return null;
  if (!MOVES_FOR[kind].includes(a.move)) {
    return { ...a, move: a.say ? "say" : "none", refused: `${a.move} isn't allowed when ${KIND_WORDS[kind]}` };
  }
  if (a.move === "say" && !a.say) return { ...a, move: "none" };
  return a;
}

/**
 * v0.113.0 (run A-AF4BADA2): a calibration stuck look's answer acts only on the check it was asked about (`asked`, kept
 * when the look was asked), and only while that check is the one running (`current`) and not done. A look about the
 * left arm's check that comes back once the right arm's check has begun does nothing.
 */
export function stuckCheckOpen<C extends { stage: string }>(asked: C | null | undefined, current: C | null | undefined): boolean {
  return !!asked && asked === current && asked.stage !== "done";
}

/** The kind, from a stuck look's key ("rest_still:forward:right"). */
export function kindOfKey(key: string): StuckKind | null {
  const k = key.split(":")[0];
  return k === "placing" || k === "rest_still" || k === "lift_refused" ? k : null;
}

export const KIND_WORDS: Record<StuckKind, string> = {
  placing: "placing is stuck",
  rest_still: "the calibration's rest step is stuck",
  lift_refused: "a calibration lift was refused",
};
export const CAUSE_WORDS: Record<StuckCause, string> = {
  in_hand: "something in a hand", too_close: "too close to the camera", too_far: "too far from the camera",
  camera_angle: "the camera's angle", posture: "sitting or standing not as Leena thought", furniture: "furniture in the way",
  light: "the light", clothing: "clothing", other_person: "someone else in view", not_understanding: "the request not understood",
  natural_rest: "the arms resting naturally, not perfectly still", unclear: "unclear",
};
export const MOVE_WORDS: Record<StuckMove, string> = {
  say: "asked in other words", accept_rest: "took the arms' rest as it was", show_again: "showed the lift again",
  standard_settings: "used the usual settings", none: "carried on as before",
};

/** For the look's text: what she may do now. */
export function movesText(kind: StuckKind): string {
  return `The set-up is stuck: ${KIND_WORDS[kind]}. Fill stuck: the likeliest cause, and ONE move from: ${MOVES_FOR[kind].join(", ")}.`;
}

/** One line for the log and What Leena decided. */
export function stuckLine(kind: StuckKind, a: StuckAnswer, done: boolean): string {
  return `${KIND_WORDS[kind]}; Leena's look: ${CAUSE_WORDS[a.cause]}${a.detail ? ` (${a.detail})` : ""}; ${done ? MOVE_WORDS[a.move] : `${MOVE_WORDS[a.move]}: the moment had passed, not done`}${a.refused ? ` (${a.refused})` : ""}`;
}
