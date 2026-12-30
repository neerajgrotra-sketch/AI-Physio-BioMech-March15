// ============================================================
// lib/testing/preview.ts
// ============================================================
// v0.132.0 (step 3 of 3, the owner: "we should be building these as settings in coaching settings to allow us to fine
// tune"; the challenge: a slider tuned from one session's feel drifts, so show what a change would have done first).
// The Coach Lab's "Try on recordings": each recent recording is replayed twice, as it ran and with only the settings
// that were changed, and the differences listed (reps counted, misses by reason, eases, explanations, holds let go).
//
// Only what the replay runs can be previewed: the counting (sideways allowance, hold slip, rest settle, easing, the
// struggle rule, the side bend arm) and the watchdogs (letting a guess go, the stuck explainer). The voice's choices
// (repeating a correction, head shakes, the hold count's finish, the greeting) aren't in a recording's replay; they
// show in the next live run (`VOICE_ONLY`). Pure apart from the module tuning it sets and puts back.
// ============================================================

import type { CoachSettings } from "@/lib/coach/coachSettings";
import { applyTuning, resetTuning, TUNING } from "@/lib/coach/tuning";
import { replayRecording } from "@/lib/testing/replay";
import type { Recording } from "@/lib/testing/recording";

import { FORM_KEYS, GRADE_KEYS, changedKeys } from "@/lib/testing/previewKeys";
import { gradeFromCoach } from "@/lib/coaching/grade";
export { changedKeys, VOICE_ONLY } from "@/lib/testing/previewKeys";

export type Outcome = {
  reps: number; misses: Record<string, number>; eases: number; explains: number; letGo: number;
  /** v0.133.0: the struggle rule (lib/coaching/struggle.ts): reps counted at their limit, breathers, fewer reps, moved on. */
  atLimit: number; breathers: number; fewer: number; movedOn: number;
  /** v0.166.0: graded reps (lib/coaching/grade.ts): tries counted as partial, live target lowered and raised. */
  partial: number; lowered: number; raised: number;
};
export type PreviewRow = { slug: string; label: string; before: Outcome; after: Outcome; changed: boolean };

function struggleCounts(evs: Array<{ kind: string }>) {
  const n = (k: string) => evs.filter((e) => e.kind === k).length;
  return { atLimit: n("ease"), breathers: n("breather"), fewer: n("fewer"), movedOn: n("move_on") };
}

function outcome(r: ReturnType<typeof replayRecording>): Outcome {
  const misses: Record<string, number> = {};
  for (const e of r.events) if (e.kind === "fail") misses[e.reason ?? "unknown"] = (misses[e.reason ?? "unknown"] ?? 0) + 1;
  return {
    reps: r.events.filter((e) => e.kind === "rep").length,
    misses,
    eases: (r.bends ?? []).filter((b: { kind: string }) => b.kind === "ease" || b.kind === "armEase").length,
    explains: (r.explains ?? []).length,
    letGo: (r.stalls ?? []).filter((s: { action?: string }) => s.action === "released").length,
    ...struggleCounts(r.struggles ?? []),
    ...gradeCounts(r.grades ?? []),
  };
}

function gradeCounts(evs: Array<{ kind: string; grade?: string; converted?: boolean }>) {
  return {
    partial: evs.filter((e) => e.kind === "graded" && e.grade === "partial" && e.converted).length,
    lowered: evs.filter((e) => e.kind === "lower").length,
    raised: evs.filter((e) => e.kind === "raise").length,
  };
}

const same = (a: Outcome, b: Outcome) => JSON.stringify(a) === JSON.stringify(b);

/** One recording, as it ran and with the draft's changes. */
export function previewOne(rec: Recording, saved: CoachSettings, draft: CoachSettings, label = ""): PreviewRow {
  const { replayed } = changedKeys(saved, draft);
  const over: Record<string, unknown> = {};
  for (const k of replayed) { const f = FORM_KEYS[k]; if (f) Object.assign(over, f(draft[k] as number | boolean)); }
  // v0.166.0: graded reps changed: the draft's whole set (on or off, and every number).
  if (replayed.some((k) => GRADE_KEYS.includes(k))) Object.assign(over, { gradeOn: draft.gradeOn, grade: gradeFromCoach(draft) });
  const keep = { ...TUNING };
  try {
    applyTuning(saved);
    const before = outcome(replayRecording(rec));
    applyTuning(draft);
    const after = outcome(replayRecording({ ...rec, settings: { ...rec.settings, ...over } } as Recording));
    return { slug: rec.slug, label: label || rec.slug, before, after, changed: !same(before, after) };
  } finally {
    resetTuning();
    Object.assign(TUNING, keep);
  }
}

/** The differences in words, for one row ("reps 4 → 6; failed_form 3 → 1"). */
export function diffWords(r: PreviewRow): string {
  const out: string[] = [];
  if (r.before.reps !== r.after.reps) out.push(`reps ${r.before.reps} → ${r.after.reps}`);
  for (const k of new Set([...Object.keys(r.before.misses), ...Object.keys(r.after.misses)])) {
    const a = r.before.misses[k] ?? 0, b = r.after.misses[k] ?? 0;
    if (a !== b) out.push(`${k.replace(/^failed_/, "missed: ")} ${a} → ${b}`);
  }
  if (r.before.eases !== r.after.eases) out.push(`eased ${r.before.eases} → ${r.after.eases}`);
  if (r.before.explains !== r.after.explains) out.push(`explained ${r.before.explains} → ${r.after.explains}`);
  if (r.before.letGo !== r.after.letGo) out.push(`guesses let go ${r.before.letGo} → ${r.after.letGo}`);
  if (r.before.atLimit !== r.after.atLimit) out.push(`counted at their limit ${r.before.atLimit} → ${r.after.atLimit}`);
  if (r.before.breathers !== r.after.breathers) out.push(`breathers ${r.before.breathers} → ${r.after.breathers}`);
  if (r.before.partial !== r.after.partial) out.push(`partial tries counted ${r.before.partial} → ${r.after.partial}`);
  if (r.before.lowered !== r.after.lowered) out.push(`live target lowered ${r.before.lowered} → ${r.after.lowered}`);
  if (r.before.raised !== r.after.raised) out.push(`live target raised ${r.before.raised} → ${r.after.raised}`);
  if (r.before.fewer !== r.after.fewer) out.push(r.after.fewer ? "fewer reps asked" : "no fewer reps asked");
  if (r.before.movedOn !== r.after.movedOn) out.push(r.after.movedOn ? "moved on early" : "not moved on early");
  return out.join("; ") || "no change";
}
