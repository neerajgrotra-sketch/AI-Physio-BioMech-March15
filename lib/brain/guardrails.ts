// ============================================================
// lib/brain/guardrails.ts
// ============================================================
// Leena's brain, L0 (v0.44.0): what the brain may do, checked in code before
// anything happens. The brain (Claude, app/api/coach/decide) proposes; these
// rules decide. Anything refused is logged (BRAIN) and nothing of it happens.
//   - never above the physio's target, never asking for more than prescribed;
//   - easing: the target at most EASE_SHARE of the way back from the target
//     to the start, at most MAX_FEWER_REPS fewer reps (never fewer than are
//     already counted + 1), the hold never under MIN_HOLD_MS; once per exercise;
//   - no rests mid-set (v0.44.6, the owner): rests are between exercises, from the protocol;
//   - move_on only once at least half the reps were tried;
//   - at most one spoken decision every SPEAK_GAP_MS;
//   - with a precaution (v0.48.0), never encouraging more once the target is near the ceiling.
// Pure: guardrails.test.ts.
// ============================================================

import { NEAR_CEILING_DEG } from "@/lib/brief/precautions";

export type BrainAction =
  | { type: "say" }
  | { type: "demonstrate_again" }
  | { type: "offer_rest"; seconds: number }
  | { type: "ease"; target?: number | null; reps?: number | null; holdS?: number | null }
  | { type: "encourage_more" }
  | { type: "move_on" }
  | { type: "flag_for_physio"; note: string }
  | { type: "stay_quiet" };

export type BrainDecision = { say?: string | null; action: BrainAction; why?: string | null };

export type ExerciseLimits = {
  /** The physio's target (metric units); null when the exercise has none (sit to stand). */
  target: number | null;
  /** The start line: where a rep begins. */
  start: number | null;
  repTarget: number;
  holdMs: number;
  counted: number;
  tried: number;
  /** v0.48.0: the physio's precaution ceiling (metric units), when one applies. Nothing above it, ever. */
  ceiling?: number | null;
  /** v0.78.0: the clinic's lowest target, % of the target (Coach Lab `easeFloorPct`; 100 = never lower it). */
  floorPct?: number;
};

export type GuardState = {
  eased: boolean;
  rested: boolean;
  demos: number;
  flagged: number;
  lastSpokeAt: number | null;
};

export const freshGuard = (): GuardState => ({ eased: false, rested: false, demos: 0, flagged: 0, lastSpokeAt: null });

export const EASE_SHARE = 0.2;
export const MAX_FEWER_REPS = 2;
export const MIN_HOLD_MS = 1000;
export const REST_MIN_S = 10;
export const REST_MAX_S = 30;
export const SPEAK_GAP_MS = 10000;
export const MAX_SAY_CHARS = 160;
export const MAX_DEMOS = 2;
export const MAX_FLAGS = 3;

/** What an ease may change to, so the brain is told its limits up front. */
export function easeFloor(l: ExerciseLimits) {
  const pct = Math.min(100, l.floorPct ?? 0);
  const targetFloor = l.target !== null && l.start !== null && l.target > l.start
    ? Math.max(l.target - EASE_SHARE * (l.target - l.start), (l.target * pct) / 100) : null;
  return {
    target: targetFloor === null ? null : Math.round(targetFloor),
    reps: Math.max(l.repTarget - MAX_FEWER_REPS, l.counted + 1, 1),
    holdMs: l.holdMs > 0 ? Math.min(l.holdMs, Math.max(MIN_HOLD_MS, Math.round(l.holdMs / 2))) : 0,
  };
}

export type Checked = {
  /** What will happen (may be the decision with parts clipped or dropped). */
  decision: BrainDecision | null;
  refused: string[];
};

const clean = (s: string | null | undefined) => {
  if (!s) return null;
  const t = s.replace(/\s+/g, " ").trim();
  if (!t) return null;
  // Patients never hear degrees.
  if (/\d+\s*(°|degrees?)/i.test(t)) return null;
  return t.length > MAX_SAY_CHARS ? t.slice(0, MAX_SAY_CHARS).replace(/\s\S*$/, "") + "…" : t;
};

export function check(d: BrainDecision, l: ExerciseLimits, g: GuardState, now: number): Checked {
  const refused: string[] = [];
  let say = d.action.type === "stay_quiet" ? null : clean(d.say);
  if (d.say && !say) refused.push("say: empty or names degrees");
  if (say && g.lastSpokeAt !== null && now - g.lastSpokeAt < SPEAK_GAP_MS) {
    refused.push(`say: spoke ${Math.round((now - g.lastSpokeAt) / 1000)} s ago`);
    say = null;
  }
  const a = d.action;
  let action: BrainAction | null = a;

  switch (a.type) {
    case "ease": {
      if (g.eased) { refused.push("ease: already eased this exercise"); action = null; break; }
      const f = easeFloor(l);
      const out: { type: "ease"; target?: number | null; reps?: number | null; holdS?: number | null } = { type: "ease" };
      if (a.target != null) {
        if (l.target === null || f.target === null) refused.push("ease target: this exercise has no target to ease");
        else if (a.target > l.target) refused.push("ease target: above the physio's target");
        else if (f.target >= l.target) refused.push("ease target: the clinic doesn't let Leena lower targets");
        else if (a.target < f.target) { refused.push(`ease target: below the floor ${f.target}, clipped`); out.target = f.target; }
        else if (a.target < l.target) out.target = Math.round(a.target);
      }
      if (a.reps != null) {
        const r = Math.round(a.reps);
        if (r >= l.repTarget) refused.push("ease reps: not fewer than prescribed");
        else if (r < f.reps) { refused.push(`ease reps: below ${f.reps}, clipped`); out.reps = f.reps < l.repTarget ? f.reps : null; }
        else out.reps = r;
      }
      if (a.holdS != null) {
        const ms = Math.round(a.holdS * 1000);
        if (l.holdMs <= 0 || ms >= l.holdMs) refused.push("ease hold: not shorter than prescribed");
        else if (ms < f.holdMs) { refused.push(`ease hold: under ${f.holdMs} ms, clipped`); out.holdS = f.holdMs < l.holdMs ? f.holdMs / 1000 : null; }
        else out.holdS = ms / 1000;
      }
      if (out.target == null && out.reps == null && out.holdS == null) { action = null; break; }
      action = out;
      break;
    }
    case "offer_rest":
      // v0.44.6 (the owner, run A-6F600ED1: a 15 s rest at rep 5 of 6, not in the protocol): no rests in the middle of
      // a set. Rests come between exercises, from the protocol. Its words ("take a breather") go too.
      refused.push("offer_rest: no rests mid-set (rests are between exercises, set in the protocol)");
      return { decision: null, refused };
    case "move_on":
      if (l.tried * 2 < l.repTarget) { refused.push("move_on: fewer than half the reps tried"); action = null; }
      break;
    case "demonstrate_again":
      if (g.demos >= MAX_DEMOS) { refused.push("demonstrate_again: shown enough this exercise"); action = null; }
      break;
    case "flag_for_physio":
      if (g.flagged >= MAX_FLAGS) { refused.push("flag_for_physio: enough flags"); action = null; }
      else action = { type: "flag_for_physio", note: (a.note || "").replace(/\s+/g, " ").trim().slice(0, 300) };
      if (action && action.type === "flag_for_physio" && !action.note) { refused.push("flag_for_physio: no note"); action = null; }
      break;
    case "encourage_more":
      // Only ever back up to the physio's target: the words carry it; nothing changes. Not near a precaution's ceiling.
      if (l.ceiling != null && (l.target === null || l.target >= l.ceiling - NEAR_CEILING_DEG)) {
        refused.push("encourage_more: the target is at the physio's precaution ceiling");
        return { decision: null, refused };
      }
      break;
    case "say":
    case "stay_quiet":
      break;
    default:
      refused.push(`unknown action`);
      action = null;
  }

  if (!action) action = say ? { type: "say" } : null;
  if (action && (action.type === "say" || action.type === "encourage_more") && !say) {
    if (action.type === "encourage_more" || d.say) refused.push(`${action.type}: nothing to say`);
    action = null;
  }
  if (!action) return { decision: null, refused };
  return { decision: { say, action, why: d.why ?? null }, refused };
}

/** Record what was done (only after it is done). */
export function note(g: GuardState, d: BrainDecision, now: number): GuardState {
  const n = { ...g };
  if (d.say) n.lastSpokeAt = now;
  if (d.action.type === "ease") n.eased = true;
  if (d.action.type === "offer_rest") n.rested = true;
  if (d.action.type === "demonstrate_again") n.demos += 1;
  if (d.action.type === "flag_for_physio") n.flagged += 1;
  return n;
}
