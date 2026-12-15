// ============================================================
// lib/testing/calibrationReplay.ts
// ============================================================
// v0.104.0 (docs/LEENA.md Part 8 M3, the owner: "whenever the session starts, we have all the necessary information
// for the calibration to happen"): the arm quick check (lib/session/reachCheck.ts) replayed on a saved recording, so a
// change to it can be measured on real runs before it goes live, like the opening scorecard does for placement.
//
// The recording's frames go through the same steps as the live loop (lib/testing/replay.ts, `onFrame`), and each
// frame's sample is made by the same function the session uses (lib/session/reachSample.ts). The check starts where
// the live one could (placed and the resting baseline taken), with a pretend voice: a line takes `cps` characters a
// second plus a gap, and the check speaks only while it is quiet. What the patient did is what they did live, so the
// replay can't show how they would have reacted to other words: it answers "with these rules, what would this check
// have decided from these movements, and when".
//
// Not replayed: the rest step's restarts retaking the resting baseline live (`recalibrate`), Leena's look and the stuck
// moves, and the start budget (lib/conductor/startBudget.ts). No Node imports (it can run in the browser).
// ============================================================

import { decodeFrames, type Recording } from "./recording";
import { replayRecording } from "./replay";
import { ReachCheck, type ReachKind, type ReachResult } from "@/lib/session/reachCheck";
import { reachSampleOf } from "@/lib/session/reachSample";
import { checkFrom, type CheckOutcome } from "@/lib/session/calibrationRecord";
import { pathLimit } from "@/lib/interpreter/liftPath";
import { formOf } from "@/lib/interpreter/formSettings";

export const SPEECH_CPS = 15;   // as the session simulator (lib/conductor/simulator.ts)
export const SPEECH_GAP_MS = 350; // the voice's gap between lines

export function kindOf(slug: string): ReachKind | null {
  return slug.startsWith("shoulder_flexion") ? "forward" : slug.startsWith("shoulder_abduction") ? "side" : null;
}

export type CalibLine = { t: number; text: string; kind: string | null };
export type CalibReplay = {
  slug: string;
  kind: ReachKind;
  side: "right" | "left" | "both";
  /** When the live reps were held after placement and the baseline (the live check, if one ran), recording ms. */
  liveFrom: number | null;
  liveTo: number | null;
  /** When the replayed check started and ended (null: still running when the recording ended). */
  from: number | null;
  to: number | null;
  outcome: CheckOutcome | "unfinished" | "not_started";
  peak: number | null;
  attempts: ReachResult["attempts"];
  lines: CalibLine[];
};

/** The check replayed on one recording (arm raises only; null for other exercises). */
export function replayCalibration(rec: Recording, o: {
  brief?: boolean; rest?: boolean; cps?: number;
  /** Change the check's rules for a trial: anything ReachCheck takes. */
  check?: Partial<ConstructorParameters<typeof ReachCheck>[0]>;
} = {}): CalibReplay | null {
  const slug = rec.prescription.id ?? "";
  const kind = kindOf(slug);
  if (!kind) return null;
  const ps = rec.prescription.side;
  const side: CalibReplay["side"] = ps === "right" || ps === "left" ? ps : "both";
  const d = decodeFrames(rec);
  const t0 = d[0]?.frame.timestamp ?? 0;
  const cps = o.cps ?? SPEECH_CPS;
  let check: ReachCheck | null = null;
  let from: number | null = null, to: number | null = null;
  let liveFrom: number | null = null, liveTo: number | null = null;
  let busyUntil = 0;
  let refusalEnds: { n: number; at: number } | null = null; // v0.113.0: when the pretend voice ends a refusal's line
  const lines: CalibLine[] = [];

  replayRecording(rec, {
    onFrame: (i, f, ctx) => {
      const t = ctx.now - t0;
      const ready = ctx.positioned && ctx.calibrated && d[i].frame.personDetected;
      // The live check: the reps held from the first placed, calibrated frame until they open.
      if (ready && liveFrom === null && d[i].repHold) liveFrom = t;
      if (liveFrom !== null && liveTo === null && !d[i].repHold) liveTo = t;
      if (!check && ready && to === null) {
        from = t;
        check = new ReachCheck({ side, kind, start: ctx.p.startThreshold ?? 50, target: ctx.p.targetThreshold ?? 110, nowMs: t,
          brief: o.brief ?? false, rest: o.rest, pathLimit: pathLimit(formOf(ctx.p).maxPlaneDeg), ...o.check });
      }
      if (!check || to !== null) return;
      const { metric, sample } = reachSampleOf({
        feats: f as unknown as Record<string, unknown>, frame: d[i].frame, world3d: d[i].world3d, kind, side,
        exerciseSide: ps, target: ctx.p.targetThreshold, exerciseMetric: ctx.metric, baselineReady: ctx.calibrated,
      });
      const quiet = t >= busyUntil;
      if (refusalEnds && t >= refusalEnds.at) { (check as ReachCheck).refusalSaid(refusalEnds.n); refusalEnds = null; }
      const line = (check as ReachCheck).update(t, metric, sample, quiet);
      if (line) {
        lines.push({ t, text: line, kind: (check as ReachCheck).lastLine ?? null });
        busyUntil = Math.max(busyUntil, t) + SPEECH_GAP_MS + (line.length * 1000) / cps;
        if ((check as ReachCheck).refusal) refusalEnds = { n: (check as ReachCheck).refusalN, at: busyUntil };
      }
      if ((check as ReachCheck).stage === "done") to = t;
    },
  });

  const c = check as ReachCheck | null;
  if (!c) return { slug, kind, side, liveFrom, liveTo, from: null, to: null, outcome: "not_started", peak: null, attempts: [], lines };
  const r = c.result();
  const outcome = to === null ? "unfinished"
    : checkFrom(r, { at: "", station: null, side, kind, again: false, target: rec.prescription.targetThreshold ?? null }).outcome;
  return { slug, kind, side, liveFrom, liveTo, from, to, outcome, peak: r.peak, attempts: r.attempts, lines };
}

const secs = (ms: number | null) => (ms === null ? "–" : `${(ms / 1000).toFixed(1)}s`);

/** One row in words, for the scorecard table: the rules alone (`rules`, the brief check: asked at once) and, when
 *  given, the full check with its spoken explanation and demonstration (`full`). Older recordings' patients followed
 *  older, shorter words, so in `full` many had lifted before the replayed check asks: read it for timing, `rules`
 *  for what the rules decide about the movements. */
export function calibRow(name: string, rules: CalibReplay, full?: CalibReplay | null): string {
  const tries = rules.attempts.map((a) => a.outcome).join(",") || "none";
  const took = rules.from !== null && rules.to !== null ? secs(rules.to - rules.from) : "–";
  const live = rules.liveFrom !== null && rules.liveTo !== null ? secs(rules.liveTo - rules.liveFrom) : "–";
  return `${name.padEnd(44)} ${rules.outcome.padEnd(11)} ${took.padStart(6)} peak ${(rules.peak?.toFixed(0) ?? "–").padStart(3)}° lifts ${tries.padEnd(24)}`
    + ` | full ${(full?.outcome ?? "–").padEnd(11)} | live hold ${live}`;
}

/** Counts by outcome, for a quick comparison of two rule sets. */
export function calibSummary(rows: CalibReplay[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of rows) out[r.outcome] = (out[r.outcome] ?? 0) + 1;
  return out;
}
