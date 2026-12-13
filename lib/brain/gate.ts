// ============================================================
// lib/brain/gate.ts
// ============================================================
// Leena's brain, L0 (v0.44.0): when to ask the brain, and the record of what
// it did. SessionRunner calls `look` on every calm frame (an exercise under
// way, the patient placed, between reps, nothing being said); it answers with
// the situations to ask about only when one has just started, nothing is in
// flight and the last ask was long enough ago. `decided` runs the guardrails;
// `done` records what happened, for the physio (session_results.adaptations).
// Pure: gate.test.ts.
// ============================================================

import type { ExerciseRecord } from "@/lib/coaching/sessionLedger";
import { newSituations, situationsOf, type Situation, type SituationInput } from "@/lib/brain/situations";
import { check, freshGuard, note, type BrainDecision, type ExerciseLimits, type GuardState } from "@/lib/brain/guardrails";

export const ASK_GAP_MS = 12000;    // at most one ask this often
export const REST_AFTER_REP_MS = 1200; // asked only once the patient has been at rest this long after a rep

export type Adaptation = {
  at: string;                // ISO time
  exercise: string;          // slug
  index: number;             // in the run
  situations: string[];
  action: string;            // the move done
  detail?: Record<string, unknown>;
  say?: string | null;
  why?: string | null;
  refused?: string[];
  ms?: number;
};

export class BrainGate {
  private key = "";
  private seen = new Set<string>();
  guard: GuardState = freshGuard();
  private inFlight = false;
  private lastAskAt = -Infinity;
  adaptations: Adaptation[] = [];

  private sync(ex: ExerciseRecord) {
    const k = `${ex.index}:${ex.slug}:${ex.startedAt}`;
    if (k !== this.key) { this.key = k; this.seen = new Set(); this.guard = freshGuard(); }
  }

  /** The situations to ask the brain about now, or null. */
  look(ex: ExerciseRecord | null, inp: SituationInput & { quiet: boolean }): Situation[] | null {
    if (!ex || ex.doneAt) return null;
    this.sync(ex);
    if (this.inFlight || !inp.quiet || inp.midRep) return null;
    const last = ex.reps[ex.reps.length - 1];
    if (last && inp.now - last.at < REST_AFTER_REP_MS) return null;
    const passes = ex.reps.filter((r) => r.ok).length;
    if (passes >= ex.repTarget) return null; // the set is done: the celebration covers it
    const fresh = newSituations(situationsOf(ex, inp), this.seen);
    if (!fresh.length || inp.now - this.lastAskAt < ASK_GAP_MS) return null;
    this.inFlight = true;
    this.lastAskAt = inp.now;
    return fresh;
  }

  /** The brain's answer (or none): what may happen, after the guardrails. */
  decided(d: BrainDecision | null, limits: ExerciseLimits, now: number) {
    this.inFlight = false;
    if (!d) return { decision: null, refused: [] as string[] };
    return check(d, limits, this.guard, now);
  }

  /** It happened: count it against the limits and keep it for the physio. */
  done(d: BrainDecision, a: Omit<Adaptation, "action" | "say" | "why" | "detail">, now: number) {
    this.guard = note(this.guard, d, now);
    const { type, ...detail } = d.action as { type: string } & Record<string, unknown>;
    if (type === "stay_quiet" && !a.refused?.length) return; // nothing to tell the physio
    this.adaptations.push({ ...a, action: type, detail: Object.keys(detail).length ? detail : undefined, say: d.say ?? null, why: d.why ?? null });
  }

  /** A refused or failed ask, kept for the physio only when something was refused. */
  failed() { this.inFlight = false; }
}

/** One line per adaptation, for the admin result. */
export function adaptationLine(a: Adaptation): string {
  const d = a.detail ?? {};
  const what =
    a.action === "ease" ? `eased it (${[d.target != null ? `target ${d.target}` : "", d.reps != null ? `${d.reps} reps` : "", d.holdS != null ? `hold ${d.holdS}s` : ""].filter(Boolean).join(", ")})${d.note ? `: ${d.note}` : ""}`
    : a.action === "offer_rest" ? `gave a ${d.seconds ?? "?"} s rest`
    : a.action === "demonstrate_again" ? "demonstrated it again"
    : a.action === "move_on" ? `moved on early${d.note ? `: ${d.note}` : ""}`
    : a.action === "flag_for_physio" ? `noted for you: ${d.note ?? ""}`
    : a.action === "encourage_more" ? "encouraged them to the target"
    : a.action === "say" ? "said"
    : a.action === "stuck_set_up" ? `changed tack in a stuck set-up: ${d.note ?? ""}`
    : a.action;
  return `${what}${a.say ? ` — "${a.say}"` : ""}${a.situations.length ? ` (${a.situations.join(", ").replace(/_/g, " ")})` : ""}`;
}
