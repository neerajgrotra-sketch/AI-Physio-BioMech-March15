// ============================================================
// lib/session/learned.ts
// ============================================================
// "What Leena learned" (v0.55.0, station set-up): one line per thing she measured or decided about the patient's
// set-up, for the physio: each arm check (the comfortable range, or what she saw instead: no lift, only small lifts,
// a lift in front), each exercise's resting position, and every time she took it again or re-checked (the patient
// moved, turned, sat or stood, or came back). Logged as LEARNED, saved as `session_results.calibration`, shown on the
// admin result. Degrees are fine here: patients never see it. Pure. Tested by learned.test.ts.
// ============================================================

import type { ReachResult } from "@/lib/session/reachCheck";
import type { Change } from "@/lib/session/setupWatch";

export type LearnedKind = "arm" | "rest" | "change" | "look";
export type Learned = { at: string; station: string | null; kind: LearnedKind; text: string };
export const MAX_LEARNED = 60;
export const MAX_TEXT = 200;

const armName = (side: "right" | "left" | "both", kind: "forward" | "side") =>
  `${side === "both" ? "Both arms" : side === "right" ? "Right arm" : "Left arm"} ${kind === "forward" ? "forward" : "out to the side"}`;

/** v0.71.0: each broken calibration rule, in the physio's words. */
export const RULE_WORDS = {
  wrong_arm: "lifted the wrong arm",
  both_arms: "lifted both arms",
  sideways: "lifted out to the side instead of forward",
  in_front: "lifted in front instead of out to the side",
  bent: "lifted with the elbow bent",
  unsteady: "never held still at the top",
} as const;

/** One arm check, in a line. */
export function armLine(side: "right" | "left" | "both", kind: "forward" | "side", r: ReachResult, target: number | null, again = false): string {
  const name = `${armName(side, kind)}${again ? " (re-check)" : ""}`;
  const rest = r.rest !== null ? `, resting at ${Math.round(r.rest)}°` : "";
  if (r.skipped === "no_lift") return `${name}: no lift seen; the usual form settings are used${rest}.`;
  if (r.skipped === "unsteady") return `${name}: never held still at the top (twice); not recorded, the usual form settings are used.`;
  if (r.skipped === "time") return `${name}: took longer than the start allows; the usual form settings are used${rest}.`;
  if (r.skipped === "stuck") return `${name}: the check was stuck; after Leena's look, the usual form settings are used${rest}.`;
  if (r.skipped === "in_front") return `${name}: lifted in front twice; not recorded, the usual form settings are used.`;
  if (r.skipped) return `${name}: ${RULE_WORDS[r.skipped]} (twice); not recorded, the usual form settings are used${rest}.`;
  const peak = r.peak !== null ? `${Math.round(r.peak)}°` : "?";
  const vs = target !== null && r.peak !== null ? (r.peak >= target ? ` (target ${Math.round(target)}° reached)` : ` (target ${Math.round(target)}°)`) : "";
  const small = r.small ? "; only small lifts, taken as today's range" : "";
  const sides = (["right", "left"] as const).filter((a) => r.refs[a]?.plane != null || r.refs[a]?.elbow != null);
  const refs = sides.length ? "; form references taken" : "; no form references (the usual settings are used)";
  const tries = r.attempts.filter((a) => a.outcome !== "ok" && a.outcome !== "small");
  const fixed = tries.length ? `; asked again after: ${tries.map((a) => RULE_WORDS[a.outcome as keyof typeof RULE_WORDS]).join(", ")}` : "";
  const rejected = r.refsRejected ? `; ${r.refsRejected}` : "";
  return `${name}: comfortable range ${peak}${vs}${rest}${small}${refs}${fixed}${rejected}.`;
}

/** An exercise's resting position (the line the reps start from is set from it). */
export function restLine(name: string, baseline: number, again: string | null = null): string {
  return `${name}: resting position ${Math.round(baseline)}°${again ? ` (taken again: ${again})` : ""}.`;
}

/** A change Leena noticed, and what she did. */
export function changeLine(c: Change): string {
  const did = c.why === "away" ? "asked them to face the camera and placed them again"
    : c.kind === "recheck" ? "re-checked" : "took the resting position again";
  return `Noticed ${c.detail}: ${did}.`;
}

/** Saved results: well-formed entries only, short, at most `MAX_LEARNED`. */
export function cleanLearned(v: unknown): Learned[] | null {
  if (!Array.isArray(v)) return null;
  const out: Learned[] = [];
  for (const e of v) {
    if (!e || typeof e !== "object") continue;
    const o = e as Record<string, unknown>;
    if (typeof o.text !== "string" || !o.text.trim()) continue;
    const kind = o.kind === "arm" || o.kind === "rest" || o.kind === "change" || o.kind === "look" ? o.kind : null;
    if (!kind) continue;
    out.push({
      at: typeof o.at === "string" ? o.at.slice(0, 40) : "",
      station: typeof o.station === "string" ? o.station.slice(0, 20) : null,
      kind, text: o.text.trim().slice(0, MAX_TEXT),
    });
  }
  return out.length ? out.slice(-MAX_LEARNED) : null;
}
