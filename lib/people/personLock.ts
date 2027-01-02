// ============================================================
// lib/people/personLock.ts
// ============================================================
// The person lock (v0.61.0, docs/LEENA.md S5 and the owner's decision 3: "a second person in view: keep following the
// patient, and pause only when unsure"; the tracker used to jump from one person to another). Each frame the pose
// model gives everyone it sees (lib/pose/multiPoseDetector.ts); this chooses which one is the patient.
//
//   - Before the patient is placed: the one followed last frame if still there, else the biggest (nearest the camera),
//     the middle of the picture breaking a tie.
//   - Once placed (`placed` true the first time) the patient is LOCKED by where they are and their size: each frame
//     the person continuing smoothly from where the patient was last seen is the patient (a frame or two later: within
//     `JUMP` sizes and `SIZE_JUMP` times the size; after a gap of over `GAP_MS`, the looser `MATCH`, for coming back).
//     Turning, standing up or moving the chair is gradual, so the lock follows it.
//   - Unsure: two people both fit (`MARGIN`), or nobody does while someone is in view (a sudden jump: the old
//     single-person tracker switching people, or someone else stepping in while the patient is hidden). Then the reps
//     freeze (the loop) and Leena says she'll wait until it's just them (the Playbook's `not_just_you`).
//   - A lone person who doesn't fit, steady for `STEADY_MS`, becomes the patient (`relocked`): they moved, or came back
//     somewhere else. With others in view she waits.
//
// v0.79.0 (the owner: "how can Leena ensure to maintain the session?"):
//   - The patient's build (lib/people/bodySignature.ts), learned from the 3D body while the lock is sure. Someone taken
//     as the patient after a gap (back in the chair, or a lone person steady in view) is checked against it first;
//     clearly someone else (a care worker sitting in the patient's chair) is never taken (`stranger`).
//   - A raised hand settles it: when she can't tell (`ASK_AFTER_MS` unsure, a stranger in the patient's place, or other
//     people in view the moment the patient is placed: `confirm`), Leena asks the patient to raise a hand (`asking`),
//     and whoever holds a hand up for `RAISE_MS` becomes the patient (`chosen`), their build learned afresh. Placed with
//     others in view, she carries on with her pick after `CONFIRM_GIVE_MS` if no hand comes (`confirmed`).
//
// v0.136.0 (run A-A80A615E, Side Bend Right: leaning toward a dark table in a dark top, the tracker put the arm and the
// hip on the table's edge; that bent skeleton wasn't "built like the patient", so she asked a stranger to raise a hand,
// again and again, with only the patient in the room): a SLIP. When the patient was being followed, alone, and the one
// person still in view stops fitting (nobody left the picture, nobody else came in), it is the tracker slipping off the
// patient, not someone else. The reps still pause (`unsure`), but she asks for no hand: `slipping` is true and the
// event is "slip"; lib/session/seeWatch.ts counts it as trouble seeing them and gives the patient something to change.
// Pure, no DOM: personLock.test.ts. Body points are picture fractions (x across, y down), as the loop's frames.
// ============================================================

import type { PoseLandmarksMap } from "@/lib/types/pose";
import type { V3 } from "@/lib/biomechanics/world3d";
import { handsUp, RAISE_MS, GAP_MS as RAISE_GAP_MS } from "@/lib/session/handRaise";
import { BodySignature, compare, sampleOf, CHECK_MIN, LEARN_MIN } from "./bodySignature";

export const SEEN = 0.5;        // a body point counts from this score
export const JUMP = 0.5;        // frame to frame: the shoulders' middle moves less than this many sizes
export const SIZE_JUMP = 1.5;   // ... and the size changes less than this factor
export const MATCH = 1.0;       // after a gap: within this many sizes of where the patient was last seen
export const SIZE_MATCH = 1.6;
export const GAP_MS = 500;      // a gap longer than this is a return, not a continuation
export const MARGIN = 0.35;     // the best fit must beat the next by this much (cost units), else unsure
export const STEADY_MS = 1500;  // a lone person who doesn't fit becomes the patient after this, steady
export const MIN_SIZE = 0.06;   // sizes never count as smaller than this (picture heights)
export const HOME_MS = 3000;    // where the patient usually is: an average over about this long
export const ASK_AFTER_MS = 10000;    // unsure this long: ask the patient to raise a hand
export const CONFIRM_GIVE_MS = 20000; // placed with others in view and no hand raised: carry on with the pick
export const CHECK_MAX_MS = 1500;     // a return that can't be checked (no 3D) is taken after at most this
/** v0.146.0 (run on 2026-12-22, A-C6F01AAD: both arms up after the set-up check's sweep, the lock flickered between 1,
 *  2 and 3 people every few frames; each flicker dropped the hold and it began again six times in 8 s, its count said
 *  each time): unsure only this long or more pauses the reps (useInferenceLoop). A flicker leaves the rep alone. */
export const UNSURE_GRACE_MS = 1000;

/** One person's body: the shoulders' middle (picture fractions) and a size (picture heights). */
export type Body = { x: number; y: number; size: number };

export type LockState = "free" | "patient" | "unsure" | "none";
export type LockEvent = "locked" | "unsure" | "sure" | "relocked" | "back" | "others" | "alone"
  | "ask" | "chosen" | "stranger" | "confirmed" | "slip";
/** Why Leena asks for a raised hand: others in view when the patient was placed, unsure for a while, or someone not
 *  built like the patient where the patient should be. */
export type AskWhy = "confirm" | "unsure" | "stranger";
export type LockResult = {
  /** Which pose is the patient (an index into the candidates), or null when nobody is in view. */
  index: number | null;
  state: LockState;
  /** People readable in view other than the patient. */
  others: number;
  /** What changed this frame, for the log. */
  events: LockEvent[];
  /** v0.79.0: asking the patient to raise a hand, and why; null when not. */
  asking: AskWhy | null;
  /** The build difference of a check this frame (bodySignature.ts), for the log. */
  diff?: number | null;
};

const seen = (p?: { score?: number }) => !!p && (p.score ?? 1) >= SEEN;

/**
 * A body from its points: both shoulders needed. Size = the torso (shoulders' middle to hips' middle) when both hips
 * are seen, else 1.4 shoulder widths (about a torso facing the camera). Null when the shoulders aren't seen.
 */
export function bodyOf(lm: PoseLandmarksMap, aspect: number): Body | null {
  const ls = lm.left_shoulder, rs = lm.right_shoulder;
  if (!seen(ls) || !seen(rs)) return null;
  const x = (ls!.x + rs!.x) / 2, y = (ls!.y + rs!.y) / 2;
  const sw = Math.hypot((ls!.x - rs!.x) * aspect, ls!.y - rs!.y);
  const lh = lm.left_hip, rh = lm.right_hip;
  const torso = seen(lh) && seen(rh) ? Math.hypot((x - (lh!.x + rh!.x) / 2) * aspect, y - (lh!.y + rh!.y) / 2) : 0;
  return { x, y, size: Math.max(MIN_SIZE, torso > 0 ? Math.max(torso, sw * 0.9) : sw * 1.4) };
}

/** How far a body is from a reference: distance in sizes, and the size change as a factor (>= 1). */
export function gapOf(b: Body, ref: Body, aspect: number): { dist: number; ratio: number; cost: number } {
  const dist = Math.hypot((b.x - ref.x) * aspect, b.y - ref.y) / Math.max(ref.size, MIN_SIZE);
  const ratio = Math.max(b.size / ref.size, ref.size / b.size);
  return { dist, ratio, cost: dist + 2 * Math.log(ratio) };
}

const near = (a: Body, b: Body, aspect: number) => { const g = gapOf(a, b, aspect); return g.dist < JUMP && g.ratio < SIZE_JUMP; };

type Raiser = { body: Body; since: number; lastUp: number };
/** Someone being checked against the patient's build before being taken as the patient. */
type Check = { body: Body; since: number; sig: BodySignature };
type Verdict = "same" | "different" | "unknown" | "wait";

export class PersonLock {
  private locked = false;
  private last: Body | null = null;   // where the patient was last seen (surely)
  private lastAt = -Infinity;
  private state: LockState = "none";
  private others = 0;
  // Where the patient usually is (a slow average while sure). Someone walking right in front of the patient can merge
  // with them for a moment, and `last` follows that; coming back, the patient is matched against home too.
  private home: Body | null = null;
  private sig = new BodySignature();       // the patient's build
  private check: Check | null = null;      // a return or a lone person being checked (and, for a lone one, kept steady)
  private stranger: Body | null = null;    // someone found not to be the patient (not taken while they stay there)
  private unsureSince: number | null = null;
  private ask: { why: AskWhy; since: number } | null = null;
  private raisers: Raiser[] = [];
  private lastDiff: number | null = null;
  // v0.123.2: after a change of position, the build is learned again only once the patient is placed there.
  private relearn: null | "unplace" | "place" = null;
  // v0.136.0: the patient was followed, alone, and the one person in view has stopped fitting since (no one left or came).
  private slipRun = false;
  private slipSaid = false;

  get isLocked() { return this.locked; }
  get current() { return this.state; }
  get asking() { return this.ask?.why ?? null; }
  /** v0.136.0: the tracker has slipped off the patient (alone in view): the reps pause, but nobody is asked for a hand. */
  get slipping() { return this.slipRun && this.state === "unsure"; }

  /** v0.123.2 (run A-C6F01AAD, Right Leg Straighten: the build learned standing face-on didn't fit the same patient
   *  seated side-on, the 3D shoulders and hips narrower, and the reps paused all exercise, 80 s): a change of position.
   *  The build is forgotten and learned again from the new position once the patient is placed there (not while
   *  they turn or sit down); meanwhile a return is taken as without 3D. The lock itself (where the patient is) stays. */
  /** v0.173.1: the exercise changes the patient's posture (sit to stand): the build is not used to judge anyone. */
  private postureMoves = false;
  setPostureMoves(on: boolean) { this.postureMoves = on; }

  newPosition() {
    this.sig.clear(); this.check = null; this.stranger = null;
    if (this.ask?.why === "stranger") this.ask = null;
    this.relearn = "unplace";
  }

  /** Forget everything (a new session). */
  reset() {
    this.locked = false; this.last = null; this.lastAt = -Infinity; this.state = "none"; this.others = 0; this.home = null;
    this.sig.clear(); this.check = null; this.stranger = null; this.unsureSince = null; this.ask = null; this.raisers = [];
    this.relearn = null; this.slipRun = false; this.slipSaid = false;
  }

  /** `worlds`: each pose's keypoints3D (BlazePose's 33 points in metres), for the build; optional. */
  update(t: number, people: PoseLandmarksMap[], aspect: number, placed: boolean, worlds?: (V3[] | undefined)[]): LockResult {
    const events: LockEvent[] = [];
    let diff: number | null | undefined;
    const bodies = people.map((lm) => bodyOf(lm, aspect));
    const readable = bodies.map((b, i) => (b ? i : -1)).filter((i) => i >= 0);
    // After a change of position: placed again (no longer placed, then placed) before the build is learned.
    if (this.relearn === "unplace" && !placed) this.relearn = "place";
    else if (this.relearn === "place" && placed) this.relearn = null;
    const finish = (index: number | null, state: LockState): LockResult => {
      const others = index === null ? readable.length : readable.filter((i) => i !== index).length;
      if (this.locked && others > 0 && this.others === 0) events.push("others");
      if (this.locked && others === 0 && this.others > 0) events.push("alone");
      this.others = others;
      if (state === "unsure" && this.state !== "unsure") events.push("unsure");
      if (state === "patient" && this.state === "unsure" && !events.some((e) => e === "relocked" || e === "back" || e === "chosen" || e === "confirmed")) events.push("sure");
      if (state === "unsure") { if (this.unsureSince === null) this.unsureSince = t; } else this.unsureSince = null;
      if (state === "patient") { this.ask = null; this.slipRun = false; this.slipSaid = false; }
      // A slip lasts while the one person stays alone in view; anyone else, or nobody, ends it.
      if (others > 0 || index === null) { this.slipRun = false; this.slipSaid = false; }
      // Unsure for a while with nobody being checked: ask for a hand (not for a slip: there is nobody else to ask about).
      if (state === "unsure" && !this.ask && !this.slipRun && !this.check && this.unsureSince !== null && t - this.unsureSince >= ASK_AFTER_MS) {
        this.ask = { why: "unsure", since: t }; events.push("ask");
      }
      this.state = state;
      return { index, state, others, events, asking: this.ask?.why ?? null, ...(diff !== undefined ? { diff } : {}) };
    };

    // Nobody in view: the person found not to be the patient has gone too.
    if (!people.length) { this.check = null; this.raisers = []; this.stranger = null; return finish(null, "none"); }
    // Nobody readable (shoulders unseen): keep the old behaviour, the first pose, nothing learned.
    if (!readable.length) return finish(0, this.locked ? (this.state === "unsure" ? "unsure" : "patient") : "free");

    const take = (i: number, state: LockState, fresh = false): LockResult => {
      const b = bodies[i]!;
      if (state === "patient") {
        const h = this.home, k = fresh || !h ? 1 : Math.min(1, Math.max(0, t - this.lastAt) / HOME_MS);
        this.home = h ? { x: h.x + (b.x - h.x) * k, y: h.y + (b.y - h.y) * k, size: h.size + (b.size - h.size) * k } : b;
        if (!this.relearn) this.sig.add(sampleOf(worlds?.[i]));
        this.check = null; this.stranger = null;
      }
      this.last = b; this.lastAt = t;
      return finish(i, state);
    };

    if (!this.locked) {
      let pick = -1;
      if (this.last && t - this.lastAt <= GAP_MS) {
        const close = readable.map((i) => ({ i, g: gapOf(bodies[i]!, this.last!, aspect) }))
          .filter((c) => c.g.dist < JUMP && c.g.ratio < SIZE_JUMP).sort((a, b) => a.g.cost - b.g.cost);
        if (close.length) pick = close[0].i;
      }
      if (pick < 0) pick = readable.slice().sort((a, b) =>
        bodies[b]!.size - bodies[a]!.size || Math.abs(bodies[a]!.x - 0.5) - Math.abs(bodies[b]!.x - 0.5))[0];
      if (!placed) return take(pick, "free");
      this.locked = true; events.push("locked");
      // Others in view the moment the patient is placed: was the pick right? Ask for a hand; count nothing meanwhile.
      if (readable.length > 1) {
        this.ask = { why: "confirm", since: t }; events.push("ask");
        this.sig.add(sampleOf(worlds?.[pick]));
        return take(pick, "unsure", true);
      }
      return take(pick, "patient", true);
    }

    // A raised hand, while asking, settles who the patient is.
    if (this.ask) {
      const chosen = this.raisedHand(t, readable, bodies, people, aspect);
      if (chosen !== null) {
        this.sig.clear(); this.home = null; this.raisers = [];
        events.push("chosen");
        return take(chosen, "patient", true);
      }
    } else this.raisers = [];

    // Who fits where the patient was last seen?
    const fresh = t - this.lastAt <= GAP_MS;
    const maxDist = fresh ? JUMP : MATCH, maxRatio = fresh ? SIZE_JUMP : SIZE_MATCH;
    const fitsOf = (ref: Body | null, dMax: number, rMax: number) => ref
      ? readable.map((i) => ({ i, g: gapOf(bodies[i]!, ref, aspect) })).filter((c) => c.g.dist < dMax && c.g.ratio < rMax)
      : [];
    // Fits where the patient was a moment ago, or where they usually are; each person counted once, at the better fit.
    const best = new Map<number, { i: number; g: ReturnType<typeof gapOf> }>();
    for (const c of [...fitsOf(this.last, maxDist, maxRatio), ...fitsOf(this.home, MATCH, SIZE_MATCH)])
      if (!best.has(c.i) || best.get(c.i)!.g.cost > c.g.cost) best.set(c.i, c);
    const fits = [...best.values()].sort((a, b) => a.g.cost - b.g.cost);
    const clear = fits.length === 1 || (fits.length > 1 && fits[1].g.cost - fits[0].g.cost >= MARGIN);

    // Placed with others in view, waiting for a hand: follow the pick and count nothing, until a hand, until they're
    // alone, or until CONFIRM_GIVE_MS.
    if (this.ask?.why === "confirm" && clear) {
      const i = fits[0].i;
      if (readable.length === 1) return take(i, "patient");
      if (t - this.ask.since >= CONFIRM_GIVE_MS) { events.push("confirmed"); return take(i, "patient"); }
      this.sig.add(sampleOf(worlds?.[i]));
      return take(i, "unsure");
    }

    if (clear) {
      const i = fits[0].i;
      // A continuation: the patient.
      if (fresh && !this.check && this.state !== "none" && !(this.state === "unsure" && this.ask?.why === "stranger")) return take(i, "patient");
      // Where the stranger is: only someone built like the patient is taken (the patient may have swapped back in).
      if (this.stranger && near(bodies[i]!, this.stranger, aspect)) return this.nearStranger(t, i, bodies[i]!, sampleOf(worlds?.[i]), aspect, take, finish);
      // A return (after a gap, or from nobody in view): check the build first, when it is known.
      const v = this.checkBuild(t, bodies[i]!, sampleOf(worlds?.[i]), aspect);
      if (v === "wait") return finish(i, "unsure");
      if (v === "different") { diff = this.lastDiff; return this.slipRun ? this.slipped(i, events, finish) : this.strangerFound(t, i, events, finish); }
      if (this.lastDiff !== null) diff = this.lastDiff;
      if (this.state === "none") events.push("back");
      return take(i, "patient");
    }
    if (fits.length > 1) {
      // Two people where the patient is: follow the closer fit on screen, but count nothing until it's clear.
      this.check = null;
      return finish(fits[0].i, "unsure");
    }
    // Nobody fits. A lone person steady for STEADY_MS, and not clearly someone else, becomes the patient; with others
    // in view, wait.
    if (readable.length === 1) {
      const i = readable[0], b = bodies[i]!;
      // Followed alone a moment ago, and still alone: the tracker slipped, it is no newcomer.
      if (!this.slipRun && fresh && this.others === 0 && this.state === "patient" && !this.stranger) this.slipRun = true;
      if (this.stranger && gapOf(b, this.stranger, aspect).dist < MATCH) return this.nearStranger(t, i, b, sampleOf(worlds?.[i]), aspect, take, finish);
      const v = this.checkBuild(t, b, sampleOf(worlds?.[i]), aspect);
      if (v === "different" && !this.slipRun) { diff = this.lastDiff; return this.strangerFound(t, i, events, finish); }
      if (v === "different" && this.slipRun) { diff = this.lastDiff; return this.slipped(i, events, finish); }
      if (t - this.check!.since >= STEADY_MS && v !== "wait") {
        if (this.lastDiff !== null) diff = this.lastDiff;
        events.push("relocked");
        return take(i, "patient", true);
      }
      return finish(i, "unsure");
    }
    this.check = null;
    // Several people, none where the patient was: the nearest to where the patient was last seen, frozen.
    const nearest = this.last
      ? readable.slice().sort((a, b) => gapOf(bodies[a]!, this.last!, aspect).cost - gapOf(bodies[b]!, this.last!, aspect).cost)[0]
      : readable[0];
    return finish(nearest, "unsure");
  }

  /**
   * A newcomer's build against the patient's, over a few frames: "same" / "different" once known; "unknown" when the
   * build can't tell (the patient's not learned yet, no 3D, too few features, or in between), which is taken as before;
   * "wait" while gathering. Someone who moves away (JUMP) starts the check again.
   */
  private checkBuild(t: number, b: Body, s: ReturnType<typeof sampleOf>, aspect: number): Verdict {
    if (!this.check || !near(b, this.check.body, aspect)) this.check = { body: b, since: t, sig: new BodySignature() };
    const k = this.check;
    k.body = b;
    k.sig.add(s);
    const r = compare(this.sig, k.sig);
    this.lastDiff = r.diff;
    // v0.173.1 (Test 007, Sit to Stand: the build learned seated read 0.17-0.26 different standing up, "not built like
    // the patient", three times in four reps): in an exercise that changes posture the build can't tell anyone apart.
    if (this.postureMoves) return "unknown";
    if (r.verdict !== "unknown") return r.verdict;
    if (this.sig.count < LEARN_MIN || t - k.since >= CHECK_MAX_MS || k.sig.count >= CHECK_MIN) return "unknown";
    return "wait";
  }

  /** Someone where the stranger was: still checked, and taken only on a clear "same". */
  private nearStranger(t: number, i: number, b: Body, s: ReturnType<typeof sampleOf>, aspect: number,
    take: (i: number, s: LockState) => LockResult, finish: (i: number | null, s: LockState) => LockResult): LockResult {
    this.stranger = b;
    const v = this.checkBuild(t, b, s, aspect);
    if (v === "same") { this.ask = null; return take(i, "patient"); }
    if (v === "different") this.check = null; // checked again from fresh frames
    return finish(i, "unsure");
  }

  /** v0.136.0: the one person in view, followed alone, no longer fits: the tracker slipped. Wait, ask nobody. */
  private slipped(i: number, events: LockEvent[], finish: (i: number | null, s: LockState) => LockResult): LockResult {
    this.check = null; // checked again from fresh frames, so the patient is taken back once the points are right
    if (!this.slipSaid) { this.slipSaid = true; events.push("slip"); }
    return finish(i, "unsure");
  }

  private strangerFound(t: number, i: number, events: LockEvent[], finish: (i: number | null, s: LockState) => LockResult): LockResult {
    this.stranger = this.check?.body ?? null;
    this.check = null;
    events.push("stranger");
    if (!this.ask) { this.ask = { why: "stranger", since: t }; events.push("ask"); }
    return finish(i, "unsure");
  }

  /** The person holding a hand up for RAISE_MS (blips under the hand raise's GAP_MS forgiven), or null. */
  private raisedHand(t: number, readable: number[], bodies: (Body | null)[], people: PoseLandmarksMap[], aspect: number): number | null {
    const used = new Set<Raiser>();
    let pick: number | null = null;
    for (const i of readable) {
      if (handsUp({ timestamp: t, landmarks: people[i], personDetected: true, sourceWidth: aspect, sourceHeight: 1 }) === 0) continue;
      const b = bodies[i]!;
      let r = this.raisers.find((x) => !used.has(x) && gapOf(b, x.body, aspect).dist < JUMP && t - x.lastUp <= RAISE_GAP_MS);
      if (!r) { r = { body: b, since: t, lastUp: t }; this.raisers.push(r); }
      r.body = b; r.lastUp = t; used.add(r);
      if (t - r.since >= RAISE_MS && pick === null) pick = i;
    }
    this.raisers = this.raisers.filter((r) => t - r.lastUp <= RAISE_GAP_MS);
    return pick;
  }
}

/** One line for the log. */
export function lockLine(r: LockResult): string {
  const what: Record<LockEvent, string> = {
    locked: "locked on the patient",
    unsure: "not sure which person is the patient: reps paused",
    sure: "sure again: reps go on",
    relocked: "the person in view, steady, taken as the patient",
    back: "the patient back where they were",
    others: "someone else in view",
    alone: "only the patient in view again",
    ask: `asking the patient to raise a hand (${r.asking ?? "?"})`,
    chosen: "a raised hand: that person is the patient (build learned again)",
    stranger: "not built like the patient: not taken as the patient",
    confirmed: "no hand raised: carrying on with the person placed",
    slip: "the tracker slipped off the patient (alone in view): reps paused, no hand asked for",
  };
  const d = r.diff === undefined ? "" : `, build difference ${r.diff === null ? "unknown" : r.diff.toFixed(3)}`;
  return `${r.events.map((e) => what[e]).join("; ")} (people in view: ${r.others + (r.index === null ? 0 : 1)}${d})`;
}

/** What Leena says while unsure (the Playbook's `not_just_you`), and its short repeat. */
export const NOT_JUST_YOU_LINE = "I can see someone else close to you. I'll wait until I can tell it's just you, then we'll carry on.";
export const NOT_JUST_YOU_RETRY = "I'll wait until it's just you in the picture.";

/**
 * v0.79.0: the words for the `not_just_you` situation: waiting (unsure, not asking), or asking for a hand. `helper`: the
 * patient's profile says a caregiver is with them, so the second person is greeted, not treated as a stranger.
 */
export function peopleLine(o: { name?: string | null; helper?: boolean; asking: AskWhy | null; retry: boolean }): string {
  const n = o.name?.trim();
  const you = n ? `${n}, please` : "Please";
  if (!o.asking) {
    if (o.helper) return o.retry ? "I'll wait until I can see just you." : "Your helper is quite close to you. Could they move back a little, so I can see just you?";
    return o.retry ? NOT_JUST_YOU_RETRY : NOT_JUST_YOU_LINE;
  }
  if (o.retry) return "Just raise one hand for a moment, so I know which one is you.";
  if (o.asking === "confirm") {
    const lead = o.helper ? "Hello to your helper too." : "I can see more than one person.";
    return `${lead} ${you} raise one hand for a moment, so I know which one is you.`;
  }
  return `${you} raise one hand for a moment, so I know it's you.`;
}

/** Said when a raised hand settles it. */
export const CHOSEN_LINE = "Thank you, got you. Let's carry on.";
