// ============================================================
// lib/positioning/specTrial.ts
// ============================================================
// v0.101.0 (docs/LEENA.md P2, the owner: "try a spec on the recordings"): before a physio saves a positioning spec,
// every saved recording of that movement is replayed through the real opening (openingReplay: placement and the set-up
// goal, a pretend voice) twice: under the spec in force now and under the edited one. Each recording says when the
// patient would have been placed under each, and the summary says how many place later, never, or earlier.
// Pure: no Node, no DOM, so the admin runs it in the browser on recordings downloaded with the physio's own client.
// ============================================================

import { replayOpening } from "@/lib/testing/openingReplay";
import { decodeFrames, type Recording } from "@/lib/testing/recording";
import type { PositioningSpec } from "./positioningSpec";

/** A difference under this is noise (the tracker's hold still is 1.5 s). */
export const SAME_WITHIN_MS = 1000;

export type TrialRow = {
  slug: string;
  /** When the patient would have been placed (ms from the recording's start); null: never. */
  before: number | null;
  after: number | null;
  /** Placed in the live session (whatever the rules then were); null: never. */
  live: number | null;
};

export type Verdict = "same" | "later" | "earlier" | "never" | "now_placed" | "neither";

/** When the opening places the patient under a spec (null: never in the recording). */
export function placedUnder(rec: Recording, spec: PositioningSpec | null): number | null {
  const r = replayOpening({ ...rec, prescription: { ...rec.prescription, positioning: spec } }, { invite: null });
  const placed = r.logs.find((l) => l.text.startsWith("placed:"));
  return placed ? placed.t : null;
}

export function trialRow(rec: Recording, before: PositioningSpec | null, after: PositioningSpec | null): TrialRow {
  const frames = decodeFrames(rec);
  const t0 = frames[0]?.frame.timestamp ?? 0;
  const live = frames.find((d) => d.positioned);
  return {
    slug: rec.slug, before: placedUnder(rec, before), after: placedUnder(rec, after),
    live: live ? live.frame.timestamp - t0 : null,
  };
}

export function verdictOf(r: Pick<TrialRow, "before" | "after">): Verdict {
  if (r.before === null && r.after === null) return "neither";
  if (r.after === null) return "never";
  if (r.before === null) return "now_placed";
  const d = r.after - r.before;
  return Math.abs(d) < SAME_WITHIN_MS ? "same" : d > 0 ? "later" : "earlier";
}

export type TrialSummary = {
  n: number;
  same: number; later: number; earlier: number; never: number; nowPlaced: number; neither: number;
  /** The average extra time for those placed later (ms). */
  laterMs: number;
};

export function summarise(rows: Array<Pick<TrialRow, "before" | "after">>): TrialSummary {
  const s: TrialSummary = { n: rows.length, same: 0, later: 0, earlier: 0, never: 0, nowPlaced: 0, neither: 0, laterMs: 0 };
  let extra = 0;
  for (const r of rows) {
    const v = verdictOf(r);
    if (v === "same") s.same++;
    else if (v === "later") { s.later++; extra += r.after! - r.before!; }
    else if (v === "earlier") s.earlier++;
    else if (v === "never") s.never++;
    else if (v === "now_placed") s.nowPlaced++;
    else s.neither++;
  }
  s.laterMs = s.later ? extra / s.later : 0;
  return s;
}

const sec = (ms: number) => `${Math.round(ms / 100) / 10} s`;

/** One line for the physio ("Of 24 recordings: 20 the same, 3 placed later (12.4 s on average), 1 never placed."). */
export function summaryWords(s: TrialSummary): string {
  if (!s.n) return "No saved recordings of this exercise to try it on yet.";
  const parts: string[] = [];
  if (s.same) parts.push(`${s.same} the same`);
  if (s.later) parts.push(`${s.later} placed later (${sec(s.laterMs)} on average)`);
  if (s.never) parts.push(`${s.never} never placed`);
  if (s.earlier) parts.push(`${s.earlier} placed earlier`);
  if (s.nowPlaced) parts.push(`${s.nowPlaced} now placed (never before)`);
  if (s.neither) parts.push(`${s.neither} never placed either way`);
  return `Of ${s.n} recording${s.n === 1 ? "" : "s"}: ${parts.join(", ")}.`;
}

export function rowWords(r: Pick<TrialRow, "before" | "after">): string {
  const at = (v: number | null) => (v === null ? "never" : sec(v));
  return `${at(r.before)} → ${at(r.after)}`;
}
