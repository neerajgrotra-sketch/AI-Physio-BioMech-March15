// ============================================================
// lib/replay/sessionTrack.ts — what Leena did and said, kept so a session can be replayed (v0.72.0, pure)
// ============================================================
// The owner, after watching a therapy video: "without what Leena guided … the recording has no meaning, and without
// body parts mapping it has no meaning." The video is the bare camera; the body points are in each exercise's
// recording (lib/testing/recording.ts). This adds the rest, on the same clock (epoch ms), so the physio's player
// (docs/SESSION_REVIEW.md step 5) can redraw Leena beside the video and play her voice at the moments it was heard:
//   - `VoiceTrack`: each line the voice started (`said`), when its sound began (`sound`), when it ended or was cut
//     (`end`); the text is the wording actually said (lineVariants). Lines dropped from the queue were never heard
//     and are not kept.
//   - `GuideTrack`: what drew the guide figure (drawExampleCard's inputs: the arm, the movement, the target, seated,
//     the side, the turn, the caption) at most `GUIDE_EVERY_MS` apart, strings only when they change; and the
//     "no, no" and the celebration as the moments they started (`gesture`), since noAt / cheerAt are functions of
//     the time since then. The mouth and the blinks are not kept: the player works them out from the replayed voice.
//   - `tracksFor(rec window)`: the part of both that falls in one exercise's recording, with times relative to the
//     recording's start (lines said before it, still going, are kept with a negative time).
// Tested by sessionTrack.test.ts.
// ============================================================

export const GUIDE_EVERY_MS = 100;
/** At most this many entries of each per exercise (an hour of guide samples); a very long exercise stops adding. */
export const MAX_ENTRIES = 36000;
export const TRACK_VERSION = 1;

export type VoiceEntry = {
  /** When the line started (epoch ms; relative to the recording once in `tracksFor`). */
  t: number;
  /** When its sound began (absent: never heard, e.g. cut while the audio was fetched). */
  s?: number;
  /** When it ended or was cut. */
  e?: number;
  src: string;
  text: string;
  /** "cut" when it was stopped part way. */
  cut?: boolean;
};

export type GuideState = {
  arm: number;
  armL?: number;
  movement: string;
  target: number;
  seated: boolean;
  side: string;
  faceLeft?: boolean;
  yaw: number;
  caption: string | null;
  /** The figure is shown in its own panel (false: the positioning panel or nothing). */
  shown: boolean;
};

/** One sample: `t`, the numbers always, the strings and flags only when they changed from the sample before. */
export type GuideEntry = { t: number; a: number; l?: number; y: number } & Partial<Omit<GuideState, "arm" | "armL" | "yaw">>;
export type GestureEntry = { t: number; g: "no" | "cheer" };

export type Tracks = { v: number; voice: VoiceEntry[]; guide: GuideEntry[]; gestures: GestureEntry[] };

const r1 = (x: number) => Math.round(x * 10) / 10;

export class VoiceTrack {
  private lines: VoiceEntry[] = [];
  private current: VoiceEntry | null = null;

  /** The voice started a line (VoiceLog "said"). */
  said(t: number, src: string, text: string) {
    if (this.current && this.current.e === undefined) this.current.e = t; // the engine lost it
    this.current = { t, src, text };
    if (this.lines.length < MAX_ENTRIES) this.lines.push(this.current);
  }
  /** Its sound began (VoiceLog "sound"). */
  sound(t: number) { if (this.current && this.current.s === undefined && this.current.e === undefined) this.current.s = t; }
  /** It ended, or was cut (VoiceLog "ended" / "cut"; only the line being said is ever cut). */
  end(t: number, cut = false) {
    const c = this.current;
    if (!c || c.e !== undefined) return;
    c.e = t;
    if (cut) c.cut = true;
    this.current = null;
  }
  all(): VoiceEntry[] { return this.lines; }
  reset() { this.lines = []; this.current = null; }
}

export class GuideTrack {
  private samples: GuideEntry[] = [];
  private gestures: GestureEntry[] = [];
  private last: GuideState | null = null;
  private lastT = -Infinity;

  sample(t: number, s: GuideState) {
    if (t - this.lastT < GUIDE_EVERY_MS || this.samples.length >= MAX_ENTRIES) return;
    this.lastT = t;
    const p = this.last;
    const e: GuideEntry = { t, a: r1(s.arm), y: r1(s.yaw) };
    if (s.armL !== undefined) e.l = r1(s.armL);
    if (!p || p.movement !== s.movement) e.movement = s.movement;
    if (!p || p.target !== s.target) e.target = r1(s.target);
    if (!p || p.seated !== s.seated) e.seated = s.seated;
    if (!p || p.side !== s.side) e.side = s.side;
    if (!p || p.faceLeft !== s.faceLeft) e.faceLeft = s.faceLeft;
    if (!p || p.caption !== s.caption) e.caption = s.caption;
    if (!p || p.shown !== s.shown) e.shown = s.shown;
    this.last = { ...s };
    this.samples.push(e);
  }
  /** The figure isn't drawn in its own panel any more (once, until it is drawn again). */
  hide(t: number) {
    const p = this.last;
    if (!p || !p.shown || this.samples.length >= MAX_ENTRIES) return;
    this.last = { ...p, shown: false };
    this.lastT = t;
    this.samples.push({ t, a: r1(p.arm), y: r1(p.yaw), shown: false });
  }
  /** "No, no" or the celebration started (only a new start is kept). */
  gesture(t: number, g: GestureEntry["g"]) {
    const prev = [...this.gestures].reverse().find((x) => x.g === g);
    if (prev && prev.t === t) return;
    if (this.gestures.length < MAX_ENTRIES) this.gestures.push({ t, g });
  }
  allSamples() { return this.samples; }
  allGestures() { return this.gestures; }
  reset() { this.samples = []; this.gestures = []; this.last = null; this.lastT = -Infinity; }
}

/** Folds the change-only samples forward: the full state at each sample (for the player and the tests). */
export function unfold(guide: GuideEntry[]): (GuideState & { t: number })[] {
  let cur: GuideState = { arm: 0, movement: "forward", target: 90, seated: true, side: "right", yaw: 0, caption: null, shown: false };
  return guide.map((e) => {
    const { t, a, l, y, ...rest } = e;
    cur = { ...cur, ...rest, arm: a, armL: l, yaw: y };
    return { ...cur, t };
  });
}

/**
 * The part of the tracks in one recording's window [from, to] (epoch ms), times relative to `from`. Voice lines
 * overlapping the window are kept whole; the guide state in force at `from` is restated as the first sample, so
 * folding forward from the recording's own start is right.
 */
export function tracksFor(voice: VoiceEntry[], guide: GuideEntry[], gestures: GestureEntry[], from: number, to: number): Tracks {
  const rel = (x: number | undefined) => (x === undefined ? undefined : Math.round(x - from));
  const v = voice
    .filter((l) => l.t <= to && (l.e ?? Infinity) >= from)
    .map((l) => {
      const out: VoiceEntry = { t: rel(l.t)!, src: l.src, text: l.text };
      if (l.s !== undefined) out.s = rel(l.s);
      if (l.e !== undefined) out.e = rel(l.e);
      if (l.cut) out.cut = true;
      return out;
    });
  const full = unfold(guide);
  const before = full.filter((g) => g.t < from).pop();
  const inside = guide.filter((g) => g.t >= from && g.t <= to);
  const g: GuideEntry[] = [];
  if (before) {
    const { t: _t, arm, armL, yaw, ...rest } = before;
    g.push({ t: 0, a: arm, ...(armL !== undefined ? { l: armL } : {}), y: yaw, ...rest });
  }
  for (const e of inside) g.push({ ...e, t: Math.round(e.t - from) });
  const gs = gestures.filter((x) => x.t >= from - 4000 && x.t <= to).map((x) => ({ ...x, t: Math.round(x.t - from) }));
  return { v: TRACK_VERSION, voice: v, guide: g, gestures: gs };
}
