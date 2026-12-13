// ============================================================
// lib/session/calibrationRecord.ts — what happened in each arm check, for the physio (v0.71.0, pure)
// ============================================================
// The owner: "calibration results should be recorded as part of session logs so that the physio can verify". Each
// arm check (lib/session/reachCheck.ts) becomes one `CalibrationCheck`: the rest step, every lift and what it was
// judged, what was learned or that the usual settings were used, and the AI's view of the calibration picture
// (lib/vision/look.ts `pose`). Logged as CALIBRATION lines (`checkLines`), saved as
// `session_results.calibration_checks` (`cleanChecks`), shown on the admin result. Degrees are fine: patients never
// see it. Tested by calibrationRecord.test.ts.
// ============================================================

import type { ArmForm, AttemptOutcome, ReachAttempt, ReachKind, ReachResult, RestStep } from "@/lib/session/reachCheck";
import { cleanPose, poseLine, type Pose } from "@/lib/vision/look";
import { RULE_WORDS } from "@/lib/session/learned";

export type CheckOutcome = "learned" | "small" | "standard" | "no_lift" | "stuck" | "time";
export type CheckLook = { at: string; pose: Pose; agrees: boolean | null };
export type CalibrationCheck = {
  at: string;
  station: string | null;
  side: "right" | "left" | "both";
  kind: ReachKind;
  again: boolean;
  target: number | null;
  rest: RestStep | null;
  attempts: ReachAttempt[];
  outcome: CheckOutcome;
  /** The broken rule that ended it (outcome "standard"). */
  reason: AttemptOutcome | null;
  peak: number | null;
  restAt: number | null;
  refs: Partial<Record<"right" | "left", ArmForm>>;
  refsRejected: string | null;
  lowered: "fully" | "not_fully" | null;
  look: CheckLook | null;
};

export const MAX_CHECKS = 12;
export const MAX_ATTEMPTS = 10;

export function checkFrom(r: ReachResult, m: { at: string; station: string | null; side: CalibrationCheck["side"]; kind: ReachKind; again: boolean; target: number | null }): CalibrationCheck {
  const outcome: CheckOutcome = r.skipped === "no_lift" ? "no_lift" : r.skipped === "stuck" ? "stuck" : r.skipped === "time" ? "time" : r.skipped ? "standard" : r.small ? "small" : "learned";
  return {
    ...m, rest: r.restStep, attempts: r.attempts.slice(-MAX_ATTEMPTS), outcome,
    reason: r.skipped && r.skipped !== "no_lift" && r.skipped !== "stuck" && r.skipped !== "time" ? r.skipped : null,
    peak: r.peak, restAt: r.rest, refs: r.refs, refsRejected: r.refsRejected, lowered: r.lowered, look: null,
  };
}

const OUTCOME_WORDS: Record<AttemptOutcome, string> = { ok: "accepted", small: "a small lift", ...RULE_WORDS };
const deg = (v: number | null | undefined) => (v === null || v === undefined ? "?" : `${Math.round(v)}°`);
export const armName = (c: Pick<CalibrationCheck, "side" | "kind">) =>
  `${c.side === "both" ? "Both arms" : c.side === "right" ? "Right arm" : "Left arm"} ${c.kind === "forward" ? "forward" : "out to the side"}`;

/** The check in a few lines (the log and the admin result). */
export function checkLines(c: CalibrationCheck): string[] {
  const head = `${armName(c)}${c.again ? " (re-check)" : ""}: ` + (
    c.outcome === "learned" ? `learned, comfortable range ${deg(c.peak)}${c.target !== null ? ` (target ${deg(c.target)})` : ""}`
    : c.outcome === "small" ? `only small lifts, ${deg(c.peak)} taken as today's range`
    : c.outcome === "no_lift" ? "no lift seen, the usual settings are used"
    : c.outcome === "stuck" ? "stuck; after Leena's look, the usual settings are used"
    : c.outcome === "time" ? "took longer than the start allows; the usual settings are used, and the exercise started"
    : `not learned (${c.reason ? OUTCOME_WORDS[c.reason] : "rules"} twice), the usual settings are used`);
  const rest = c.rest
    ? `Rest step: arm at ${deg(c.rest.arm)}${c.rest.other !== null ? `, other arm at ${deg(c.rest.other)}` : ""}, ${c.rest.accepted ? "taken as it was after Leena's look" : c.rest.still ? "still" : "never still (carried on)"}, ${Math.round(c.rest.ms / 100) / 10} s`
    : "Rest step: none";
  const tries = c.attempts.length
    ? `Lifts: ${c.attempts.map((a) => `${a.n}. ${OUTCOME_WORDS[a.outcome]}${a.peak !== null ? ` (peak ${deg(a.peak)})` : ""}`).join("; ")}`
    : "Lifts: none";
  const refs = (["right", "left"] as const).filter((a) => c.refs[a]).map((a) => `${a} plane ${deg(c.refs[a]!.plane)} elbow ${deg(c.refs[a]!.elbow)}`);
  const extra = [
    refs.length ? `References: ${refs.join(", ")}` : "",
    c.refsRejected ? `Refused: ${c.refsRejected}` : "",
    c.lowered ? `Lowered: ${c.lowered === "fully" ? "back to rest" : "not all the way"}` : "",
    c.look ? `AI picture: ${poseLine(c.look.pose)}${c.look.agrees === false ? " (DISAGREES with what was asked)" : c.look.agrees ? " (agrees)" : ""}` : "",
  ].filter(Boolean);
  return [head, rest, tries, ...extra];
}

const OUTCOMES: AttemptOutcome[] = ["ok", "small", "wrong_arm", "both_arms", "sideways", "in_front", "bent", "unsteady"];
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.round(v * 10) / 10 : null);
const form = (v: unknown): ArmForm | undefined => {
  if (!v || typeof v !== "object") return undefined;
  const o = v as Record<string, unknown>;
  return { plane: num(o.plane), elbow: num(o.elbow) };
};

/** Saved results: well-formed checks only (the browser sends them). */
export function cleanChecks(raw: unknown): CalibrationCheck[] | undefined {
  if (!Array.isArray(raw) || !raw.length) return undefined;
  const out: CalibrationCheck[] = [];
  for (const r of raw.slice(0, MAX_CHECKS)) {
    if (!r || typeof r !== "object") continue;
    const o = r as Record<string, unknown>;
    const side = o.side === "right" || o.side === "left" || o.side === "both" ? o.side : null;
    const kind = o.kind === "forward" || o.kind === "side" ? o.kind : null;
    const outcome = (["learned", "small", "standard", "no_lift", "stuck", "time"] as const).find((x) => x === o.outcome) ?? null;
    if (!side || !kind || !outcome) continue;
    const rest = o.rest && typeof o.rest === "object" ? o.rest as Record<string, unknown> : null;
    const look = o.look && typeof o.look === "object" ? o.look as Record<string, unknown> : null;
    const pose = look ? cleanPose(look.pose) : null;
    const refsIn = o.refs && typeof o.refs === "object" ? o.refs as Record<string, unknown> : {};
    const refs: CalibrationCheck["refs"] = {};
    for (const a of ["right", "left"] as const) { const f = form(refsIn[a]); if (f) refs[a] = f; }
    out.push({
      at: typeof o.at === "string" ? o.at.slice(0, 40) : "",
      station: typeof o.station === "string" ? o.station.slice(0, 20) : null,
      side, kind, again: o.again === true, target: num(o.target),
      rest: rest ? { arm: num(rest.arm), other: num(rest.other), still: rest.still === true, ms: Math.max(0, Math.round(num(rest.ms) ?? 0)), ...(rest.accepted === true ? { accepted: true } : {}) } : null,
      attempts: (Array.isArray(o.attempts) ? o.attempts : []).slice(0, MAX_ATTEMPTS).flatMap((a, i) => {
        const x = a as Record<string, unknown>;
        return OUTCOMES.includes(x?.outcome as AttemptOutcome)
          ? [{ n: i + 1, outcome: x.outcome as AttemptOutcome, peak: num(x.peak), ms: Math.max(0, Math.round(num(x.ms) ?? 0)) }] : [];
      }),
      outcome, reason: OUTCOMES.includes(o.reason as AttemptOutcome) ? o.reason as AttemptOutcome : null,
      peak: num(o.peak), restAt: num(o.restAt), refs,
      refsRejected: typeof o.refsRejected === "string" ? o.refsRejected.slice(0, 160) : null,
      lowered: o.lowered === "fully" || o.lowered === "not_fully" ? o.lowered : null,
      look: look && pose ? { at: typeof look.at === "string" ? look.at.slice(0, 40) : "", pose, agrees: typeof look.agrees === "boolean" ? look.agrees : null } : null,
    });
  }
  return out.length ? out : undefined;
}
