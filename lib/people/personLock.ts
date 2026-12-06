// ============================================================
// lib/people/personLock.ts
// ============================================================
// The person lock (v0.59.0, docs/LEENA.md S5 and the owner's decision 3: "a second person in view: keep following the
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
// Pure, no DOM: personLock.test.ts. Body points are picture fractions (x across, y down), as the loop's frames.
// ============================================================

import type { PoseLandmarksMap } from "@/lib/types/pose";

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

/** One person's body: the shoulders' middle (picture fractions) and a size (picture heights). */
export type Body = { x: number; y: number; size: number };

export type LockState = "free" | "patient" | "unsure" | "none";
export type LockEvent = "locked" | "unsure" | "sure" | "relocked" | "back" | "others" | "alone";
export type LockResult = {
  /** Which pose is the patient (an index into the candidates), or null when nobody is in view. */
  index: number | null;
  state: LockState;
  /** People readable in view other than the patient. */
  others: number;
  /** What changed this frame, for the log. */
  events: LockEvent[];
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

export class PersonLock {
  private locked = false;
  private last: Body | null = null;   // where the patient was last seen (surely)
  private lastAt = -Infinity;
  private state: LockState = "none";
  private others = 0;
  private stray: { body: Body; since: number } | null = null; // a lone person who doesn't fit, and since when
  // Where the patient usually is (a slow average while sure). Someone walking right in front of the patient can merge
  // with them for a moment, and `last` follows that; coming back, the patient is matched against home too.
  private home: Body | null = null;

  get isLocked() { return this.locked; }
  get current() { return this.state; }

  /** Forget everything (a new session). */
  reset() { this.locked = false; this.last = null; this.lastAt = -Infinity; this.state = "none"; this.others = 0; this.stray = null; this.home = null; }

  update(t: number, people: PoseLandmarksMap[], aspect: number, placed: boolean): LockResult {
    const events: LockEvent[] = [];
    const bodies = people.map((lm) => bodyOf(lm, aspect));
    const readable = bodies.map((b, i) => (b ? i : -1)).filter((i) => i >= 0);
    const finish = (index: number | null, state: LockState): LockResult => {
      const others = index === null ? readable.length : readable.filter((i) => i !== index).length;
      if (this.locked && others > 0 && this.others === 0) events.push("others");
      if (this.locked && others === 0 && this.others > 0) events.push("alone");
      this.others = others;
      if (state === "unsure" && this.state !== "unsure") events.push("unsure");
      if (state === "patient" && this.state === "unsure" && !events.includes("relocked") && !events.includes("back")) events.push("sure");
      this.state = state;
      return { index, state, others, events };
    };

    if (!people.length) { this.stray = null; return finish(null, "none"); }
    // Nobody readable (shoulders unseen): keep the old behaviour, the first pose, nothing learned.
    if (!readable.length) return finish(0, this.locked ? (this.state === "unsure" ? "unsure" : "patient") : "free");

    const take = (i: number, state: LockState, fresh = false): LockResult => {
      const b = bodies[i]!;
      if (state === "patient") {
        const h = this.home, k = fresh || !h ? 1 : Math.min(1, Math.max(0, t - this.lastAt) / HOME_MS);
        this.home = h ? { x: h.x + (b.x - h.x) * k, y: h.y + (b.y - h.y) * k, size: h.size + (b.size - h.size) * k } : b;
      }
      this.last = b; this.lastAt = t; this.stray = null;
      return finish(i, state);
    };

    if (!this.locked) {
      let pick = -1;
      if (this.last && t - this.lastAt <= GAP_MS) {
        const near = readable.map((i) => ({ i, g: gapOf(bodies[i]!, this.last!, aspect) }))
          .filter((c) => c.g.dist < JUMP && c.g.ratio < SIZE_JUMP).sort((a, b) => a.g.cost - b.g.cost);
        if (near.length) pick = near[0].i;
      }
      if (pick < 0) pick = readable.slice().sort((a, b) =>
        bodies[b]!.size - bodies[a]!.size || Math.abs(bodies[a]!.x - 0.5) - Math.abs(bodies[b]!.x - 0.5))[0];
      if (placed) { this.locked = true; events.push("locked"); return take(pick, "patient", true); }
      return take(pick, "free");
    }

    // Locked: who fits where the patient was last seen?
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
    if (fits.length === 1 || (fits.length > 1 && fits[1].g.cost - fits[0].g.cost >= MARGIN)) {
      if (this.state === "none") events.push("back"); // the patient back in view (from unsure it is "sure")
      return take(fits[0].i, "patient");
    }
    if (fits.length > 1) {
      // Two people where the patient is: follow the closer fit on screen, but count nothing until it's clear.
      this.stray = null;
      return finish(fits[0].i, "unsure");
    }
    // Nobody fits. A lone person steady for STEADY_MS becomes the patient; with others in view, wait.
    if (readable.length === 1) {
      const i = readable[0], b = bodies[i]!;
      if (this.stray && gapOf(b, this.stray.body, aspect).dist < JUMP && gapOf(b, this.stray.body, aspect).ratio < SIZE_JUMP) {
        this.stray.body = b;
        if (t - this.stray.since >= STEADY_MS) { events.push("relocked"); return take(i, "patient", true); }
      } else this.stray = { body: b, since: t };
      return finish(i, "unsure");
    }
    this.stray = null;
    // Several people, none where the patient was: the nearest to where the patient was last seen, frozen.
    const nearest = this.last
      ? readable.slice().sort((a, b) => gapOf(bodies[a]!, this.last!, aspect).cost - gapOf(bodies[b]!, this.last!, aspect).cost)[0]
      : readable[0];
    return finish(nearest, "unsure");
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
  };
  return `${r.events.map((e) => what[e]).join("; ")} (people in view: ${r.others + (r.index === null ? 0 : 1)})`;
}

/** What Leena says while unsure (the Playbook's `not_just_you`), and its short repeat. */
export const NOT_JUST_YOU_LINE = "I can see someone else close to you. I'll wait until I can tell it's just you, then we'll carry on.";
export const NOT_JUST_YOU_RETRY = "I'll wait until it's just you in the picture.";
