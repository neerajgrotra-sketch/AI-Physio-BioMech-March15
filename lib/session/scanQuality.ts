// ============================================================
// lib/session/scanQuality.ts
// ============================================================
// How good a body scan was (v0.31.0, the owner: "when we scan the person, we should log the scan data on how good the
// scan was, lighting, etc."). While the scan plays, each camera frame adds:
//   - the body points the group needs and their scores (how much of the patient the camera sees, and how surely);
//   - how much the shoulders' middle jumps between frames, in shoulder widths (steady tracking or jitter);
//   - now and then, the picture's brightness and contrast (from a tiny copy of the video frame).
// `summary()` rates each and the whole: good / fair / poor, with the advice Leena gives for a poor one. It is written
// to the session log (SCAN) and saved with the session's results (session_results.scan_quality). Pure.
// Tested by scanQuality.test.ts.
// ============================================================

import type { ScanGroup } from "@/lib/session/scanPlan";

type Lm = { x: number; y: number; score?: number };
export type Frame = { landmarks: Partial<Record<string, Lm>> } | null;

/** The body points each group's exercises need. */
export const SCAN_POINTS: Record<ScanGroup, string[]> = {
  upper: ["nose", "left_shoulder", "right_shoulder", "left_elbow", "right_elbow", "left_wrist", "right_wrist", "left_hip", "right_hip"],
  lower: ["left_shoulder", "right_shoulder", "left_hip", "right_hip", "left_knee", "right_knee", "left_ankle", "right_ankle"],
};
export const SEEN_SCORE = 0.5;

/** v0.112.0 (run A-AF4BADA2, the owner: "calibrating for knee extensions was painful"): side on, the far leg is behind
 *  the near one and the model only guesses it, so the lower-body scan read "poor, seen 0%" and asked them to move back
 *  and scanned again. The knee exercises measure the leg the camera sees, so a lower scan needs, on each frame, one
 *  side whole: the shoulder, hip, knee and ankle of the side whose knee and ankle are seen best (`nearSide`). */
export function nearSide(f: NonNullable<Frame>): "left" | "right" {
  const sc = (k: string) => f.landmarks[k]?.score ?? 0;
  return sc("left_knee") + sc("left_ankle") >= sc("right_knee") + sc("right_ankle") ? "left" : "right";
}
export function scanPoints(group: ScanGroup, f: NonNullable<Frame>): string[] {
  if (group !== "lower") return SCAN_POINTS[group];
  const s = nearSide(f);
  return [`${s}_shoulder`, `${s}_hip`, `${s}_knee`, `${s}_ankle`];
}
const generic = (k: string) => k.replace(/^(left|right)_/, "");

/** Mean brightness (0-255) and contrast (standard deviation) of an RGBA pixel buffer. */
export function lightingOf(rgba: ArrayLike<number>): { brightness: number; contrast: number; glare: number } | null {
  const n = Math.floor(rgba.length / 4);
  if (!n) return null;
  let sum = 0, sum2 = 0, blown = 0;
  for (let i = 0; i < n; i++) {
    const l = 0.2126 * rgba[i * 4] + 0.7152 * rgba[i * 4 + 1] + 0.0722 * rgba[i * 4 + 2];
    sum += l; sum2 += l * l;
    if (l >= 240) blown++;
  }
  const mean = sum / n;
  // v0.96.1: `glare`, the share of blown-out pixels (a window or the sun behind the patient: run A-635414C9's 6-11%).
  return { brightness: Math.round(mean), contrast: Math.round(Math.sqrt(Math.max(0, sum2 / n - mean * mean))), glare: Math.round((blown / n) * 1000) / 1000 };
}

export type Rating = "good" | "fair" | "poor";
export type ScanSummary = {
  group: ScanGroup;
  why: string;
  frames: number;
  seenPct: number;          // frames where every needed point was seen (score >= SEEN_SCORE), %
  meanScore: number;        // the needed points' mean score, 0..1
  jitter: number | null;    // median frame-to-frame jump of the shoulders' middle, in shoulder widths
  brightness: number | null;
  contrast: number | null;
  lighting: "good" | "dark" | "bright" | "flat" | "unknown";
  visibility: Rating;
  rating: Rating;
  advice: string | null;    // what Leena says for a poor scan
  missing: string[];        // the needed points seen least often (for the log)
};

export class ScanQuality {
  private frames = 0;
  private allSeen = 0;
  private scoreSum = 0;
  private scoreN = 0;
  private seenCount: Record<string, number> = {};
  private jumps: number[] = [];
  private lastMid: { x: number; y: number } | null = null;
  private light: Array<{ brightness: number; contrast: number }> = [];

  constructor(public group: ScanGroup, public why: string, private aspect = 16 / 9) {}

  addFrame(f: Frame) {
    if (!f) return;
    this.frames++;
    const pts = scanPoints(this.group, f);
    let all = true;
    for (const k of pts) {
      const s = f.landmarks[k]?.score ?? 0;
      this.scoreSum += s; this.scoreN++;
      // The lower scan counts each joint on whichever side was the near one.
      const key = this.group === "lower" ? generic(k) : k;
      if (s >= SEEN_SCORE) this.seenCount[key] = (this.seenCount[key] ?? 0) + 1; else all = false;
    }
    if (all) this.allSeen++;
    const l = f.landmarks.left_shoulder, r = f.landmarks.right_shoulder;
    if (l && r && (l.score ?? 0) >= SEEN_SCORE && (r.score ?? 0) >= SEEN_SCORE) {
      const mid = { x: ((l.x + r.x) / 2) * this.aspect, y: (l.y + r.y) / 2 };
      const sw = Math.hypot((l.x - r.x) * this.aspect, l.y - r.y);
      if (this.lastMid && sw > 1e-3) this.jumps.push(Math.hypot(mid.x - this.lastMid.x, mid.y - this.lastMid.y) / sw);
      this.lastMid = mid;
    } else this.lastMid = null;
  }

  addLighting(l: { brightness: number; contrast: number } | null) { if (l) this.light.push(l); }

  summary(): ScanSummary {
    const med = (xs: number[]) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] : null);
    const seenPct = this.frames ? Math.round((100 * this.allSeen) / this.frames) : 0;
    const meanScore = this.scoreN ? Math.round((100 * this.scoreSum) / this.scoreN) / 100 : 0;
    const j = med(this.jumps);
    const brightness = med(this.light.map((x) => x.brightness));
    const contrast = med(this.light.map((x) => x.contrast));
    const lighting = brightness === null ? "unknown"
      : brightness < 55 ? "dark" : brightness > 215 ? "bright" : contrast !== null && contrast < 22 ? "flat" : "good";
    const visibility: Rating = seenPct >= 85 && meanScore >= 0.65 ? "good" : seenPct >= 60 && meanScore >= 0.5 ? "fair" : "poor";
    const jittery = j !== null && j > 0.08;
    const rating: Rating = visibility === "poor" || lighting === "dark" ? "poor"
      : visibility === "fair" || lighting !== "good" && lighting !== "unknown" || jittery ? "fair" : "good";
    const missing = (this.group === "lower" ? ["shoulder", "hip", "knee", "ankle"] : SCAN_POINTS[this.group])
      .map((k) => ({ k, n: this.seenCount[k] ?? 0 }))
      .filter((m) => this.frames > 0 && m.n / this.frames < 0.85)
      .sort((a, b) => a.n - b.n).slice(0, 3).map((m) => m.k);
    const advice = rating !== "poor" ? null
      : lighting === "dark" ? "It's a little dark for me to see you well. Could you turn on a light, or face a window? Then I'll scan you again."
      : this.group === "lower" ? "I can't quite see your legs and feet. Move back a little so I can see all of you, and I'll scan again."
      : "I can't quite see your arms and hips. Move back a little so I can see all of you, and I'll scan again.";
    return { group: this.group, why: this.why, frames: this.frames, seenPct, meanScore, jitter: j === null ? null : Math.round(j * 1000) / 1000,
      brightness, contrast, lighting, visibility, rating, advice, missing };
  }
}

/** What Leena says around a scan that isn't part of the arm quick check (the legs, or scanning again). */
export const SCAN_START_LINE = "Now a quick calibration, so I can follow how you move. Just hold still for a moment.";
/** v0.80.0: asking again after a poor scan (the voice won't repeat the same system line within 20 s). */
export const SCAN_AGAIN_LINE = "Thank you. Let's try that again. Please hold still for a moment.";
export const SCAN_DONE_LINE = "Got it, I can see you clearly.";

/** One line for the log and the admin result. */
export function scanLine(s: ScanSummary): string {
  return `${s.group} scan (${s.why}): ${s.rating} · seen ${s.seenPct}% (score ${s.meanScore}) · lighting ${s.lighting}` +
    `${s.brightness !== null ? ` (brightness ${s.brightness}, contrast ${s.contrast})` : ""}` +
    `${s.jitter !== null ? ` · jitter ${s.jitter}` : ""}${s.missing.length ? ` · least seen: ${s.missing.join(", ")}` : ""}`;
}
