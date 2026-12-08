// ============================================================
// lib/replay/player.ts — what the physio's session player shows at a moment (v0.73.0, step 5b; pure)
// ============================================================
// The player (components/admin/SessionReplay.tsx) runs one clock in recording ms (0 = the recording's start, the
// same clock as the body points, the video's stretches and the tracks, lib/replay/sessionTrack.ts). From it:
//   - `guideAt`: Leena's figure, the arms and turn eased between samples, hidden when the guide panel wasn't drawing
//     her (a `shown: false` sample, or no sample for `GAP_MS`);
//   - `lineAt`: the line being heard (its sound began and it hadn't ended), for the caption and the mouth;
//   - `dueLines`: lines whose sound starts in a stretch of the clock, so the player starts each one's audio once;
//   - `gestureAt`: the "no, no" or the celebration in progress, as ms since it started;
//   - `span`: where the clock runs (the earliest of the recording, the video and the voice to the latest);
//   - `markers`: counted and missed reps from the replay, and Leena's corrections, for the timeline.
// Tested by player.test.ts.
// ============================================================

import { unfold, type GestureEntry, type GuideEntry, type GuideState, type VoiceEntry } from "./sessionTrack";

/** No guide sample for this long = the panel wasn't drawing her. */
export const GAP_MS = 600;
/** How long a line plays when its end wasn't kept (still going when the exercise ended). */
export const OPEN_LINE_MS = 6000;

export type Unfolded = (GuideState & { t: number })[];
export const prepareGuide = (g: GuideEntry[] | undefined): Unfolded => unfold(g ?? []);

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

/** Leena's figure at `t`, or null when she wasn't shown. */
export function guideAt(g: Unfolded, t: number): GuideState | null {
  if (!g.length || t < g[0].t) return null;
  let lo = 0, hi = g.length - 1;
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (g[m].t <= t) lo = m; else hi = m - 1; }
  const a = g[lo], b = g[lo + 1];
  if (!a.shown) return null;
  if (!b) return t - a.t <= GAP_MS ? a : null;
  if (b.t - a.t > GAP_MS) return t - a.t <= GAP_MS ? a : null;
  if (!b.shown) return a;
  const k = (t - a.t) / Math.max(1, b.t - a.t);
  const sameMove = a.movement === b.movement;
  return {
    ...a,
    arm: sameMove ? lerp(a.arm, b.arm, k) : a.arm,
    armL: a.armL !== undefined && b.armL !== undefined && sameMove ? lerp(a.armL, b.armL, k) : a.armL,
    yaw: lerp(a.yaw, b.yaw, k),
  };
}

const startOf = (l: VoiceEntry) => l.s ?? l.t;
const endOf = (l: VoiceEntry) => l.e ?? startOf(l) + OPEN_LINE_MS;

/** The line heard at `t` (null between lines). Lines never heard (cut before their sound) are skipped. */
export function lineAt(voice: VoiceEntry[], t: number): VoiceEntry | null {
  for (let i = voice.length - 1; i >= 0; i--) {
    const l = voice[i];
    if (l.s === undefined && l.e !== undefined) continue;
    if (startOf(l) <= t && t < endOf(l)) return l;
  }
  return null;
}

/** Lines whose sound begins in (from, to]: the player starts their audio (at the offset `to - start`). */
export function dueLines(voice: VoiceEntry[], from: number, to: number): VoiceEntry[] {
  return voice.filter((l) => !(l.s === undefined && l.e !== undefined) && startOf(l) > from && startOf(l) <= to);
}

/** How far into its audio a line is at `t` (ms), or null when it isn't playing then. */
export function lineOffset(l: VoiceEntry, t: number): number | null {
  const s = startOf(l);
  return t >= s && t < endOf(l) ? t - s : null;
}

/** v0.73.2: how long before its start a line may be started (the clock read a frame early). */
export const EARLY_MS = 500;

/**
 * Where to start a line's audio (ms into it) when the player asks at `t`, or null when its moment has passed or is
 * still well ahead. A line asked for a moment before its start begins at 0: the player's clock is read a frame behind
 * the tick that found the line due, and a line already fetched answered before the clock moved on, so every prefetched
 * line read as "not yet" and was skipped (the owner: "the voice disappears… when you rewind it comes back").
 */
export function startOffset(l: VoiceEntry, t: number): number | null {
  const s = startOf(l);
  if (t < s - EARLY_MS || t >= endOf(l)) return null;
  return Math.max(0, t - s);
}

/** The gesture in progress: ms since the latest "no, no" and celebration started (null: none before `t`). */
export function gestureAt(gestures: GestureEntry[], t: number): { no: number | null; cheer: number | null } {
  let no: number | null = null, cheer: number | null = null;
  for (const g of gestures) {
    if (g.t > t) continue;
    if (g.g === "no") no = t - g.t; else cheer = t - g.t;
  }
  return { no, cheer };
}

/** The clock's range (recording ms): the recording's frames, the video's stretches and the heard lines together. */
export function span(o: { frameEnd: number; startedAt: number; segments?: { a: number; b: number }[]; voice?: VoiceEntry[] }): { from: number; to: number } {
  let from = 0, to = o.frameEnd;
  for (const g of o.segments ?? []) { from = Math.min(from, g.a - o.startedAt); to = Math.max(to, g.b - o.startedAt); }
  for (const l of o.voice ?? []) { if (l.s !== undefined) from = Math.min(from, l.s); }
  return { from: Math.round(from), to: Math.round(to) };
}

export type Marker = { t: number; kind: "rep" | "fail" | "correction"; label: string };

/** The timeline's marks: each rep counted or missed (with the reason in words) and each correction Leena said. */
export function markers(events: { t: number; kind: string; reason?: string | null }[], voice: VoiceEntry[], words: (reason: string) => string): Marker[] {
  const out: Marker[] = [];
  let n = 0;
  for (const e of events) {
    if (e.kind === "rep") out.push({ t: e.t, kind: "rep", label: `Rep ${++n} counted` });
    else if (e.kind === "fail") out.push({ t: e.t, kind: "fail", label: `Missed: ${words(e.reason ?? "unknown")}` });
  }
  for (const l of voice) if (l.src === "correction") out.push({ t: startOf(l), kind: "correction", label: `Leena: "${l.text}"` });
  return out.sort((a, b) => a.t - b.t);
}

/** "1:05" from ms (negative times read "-0:03"). */
export function clock(ms: number): string {
  const neg = ms < 0, s = Math.floor(Math.abs(ms) / 1000);
  return `${neg ? "-" : ""}${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
