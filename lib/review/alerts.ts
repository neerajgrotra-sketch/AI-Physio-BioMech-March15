// ============================================================
// lib/review/alerts.ts — what in a run needs the physio's eye (v0.90.0, the owner: "even though the mobility score is
// 100 … there should be alerts, i.e. partly met, signs of struggle, with alert icons, so physios can at a glance see
// the sessions that had issues and prioritise reviewing them")
// ============================================================
// A run's score counts reps; it says nothing about a lowered target, a breather, a possible fall or a plan only partly
// met. `alertsOf` reads what the run saved (adaptations, the plan's review, the arm checks, the camera scans, Leena's
// looks, the reps' failures, the patient's answer) and returns each thing worth a look, most serious first, at one of
// three levels: safety (look first), attention (something went less well than the numbers say), setup (the camera
// or calibration, which makes the numbers less trustworthy). `priority` orders the review list. Pure, tested.
// ============================================================

import { missDetail, nearStartMisses, planDetail, type DetailExercise } from "@/lib/review/clinicalDetail";
import { cleanQuestionnaire, answerWords, PAIN_SAFETY, PAIN_ATTENTION, LOW_COACH } from "@/lib/session/questionnaire";

export type AlertLevel = "safety" | "attention" | "setup";
/** `more`: the clinical breakdown behind the flag (v0.91.0), one line per exercise. */
export type Alert = { id: string; level: AlertLevel; icon: string; label: string; detail: string; more?: string[] };

export type AlertInput = {
  ended: "complete" | "part" | "none";
  exercisesDone: number;
  exercisesTotal: number;
  reps: number;
  misses: number;
  reach: number | null;
  score: number | null;
  feeling: string | null;
  adaptations?: unknown;
  planCycle?: unknown;
  calibrationChecks?: unknown;
  scanQuality?: unknown;
  looks?: unknown;
  /** v0.91.0: each exercise's rep timeline, for the clinical breakdown of misses. */
  exercises?: DetailExercise[];
  /** v0.92.0: the after-session questions (lib/session/questionnaire.ts). */
  questionnaire?: unknown;
};

/** Attempts missed of those tried, from this share (with at least `MISS_MIN`), is worth a look. */
export const MISS_SHARE = 0.25;
export const MISS_MIN = 3;
/** Reach as a share of the target under this is worth a look. */
export const LOW_REACH = 90;
/** A score under this is worth a look. */
export const LOW_SCORE = 70;
/** What Leena's look saw that is a hazard (a fall risk), not just a poor view. */
export const SPACE_HAZARDS = new Set(["office_chair_wheels", "swivel_chair", "trip_hazards", "very_tight"]);
const HAZARD_WORDS: Record<string, string> = {
  office_chair_wheels: "a chair on wheels", swivel_chair: "a swivel chair", trip_hazards: "trip hazards", very_tight: "very little space",
};

const LEVEL_WEIGHT: Record<AlertLevel, number> = { safety: 100, attention: 10, setup: 2 };
const ORDER: AlertLevel[] = ["safety", "attention", "setup"];

const arr = (v: unknown): any[] => (Array.isArray(v) ? v : []);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function alertsOf(r: AlertInput): Alert[] {
  const out: Alert[] = [];
  const ad = arr(r.adaptations).filter((a) => a && typeof a === "object");
  const sits = (a: any): string[] => arr(a.situations).filter((s) => typeof s === "string");
  const note = (a: any): string => (typeof a?.detail?.note === "string" ? a.detail.note : typeof a?.why === "string" ? a.why : "");
  const withSit = (s: string) => ad.filter((a) => sits(a).includes(s));

  // ── Safety ──
  const falls = withSit("possible_fall");
  if (falls.length) out.push({ id: "fall", level: "safety", icon: "🛑", label: falls.length > 1 ? `Possible fall ×${falls.length}` : "Possible fall",
    detail: falls.map(note).filter(Boolean).join(" · ") || "Leena saw what looked like a fall and paused to ask." });
  const stops = withSit("stop_signal");
  if (stops.length) out.push({ id: "stop", level: "safety", icon: "✋", label: "Asked to stop",
    detail: stops.map(note).filter(Boolean).join(" · ") || "The patient crossed their arms to stop." });
  const over = withSit("over_ceiling");
  if (over.length) out.push({ id: "ceiling", level: "safety", icon: "⛔", label: `Past the safe limit ×${over.length}`,
    detail: "Went higher than the precaution allows. " + over.map(note).filter(Boolean).slice(0, 3).join(" · ") });
  const hazards = new Set<string>();
  for (const l of arr(r.looks)) for (const v of Object.values((l?.space ?? {}) as Record<string, unknown>)) if (typeof v === "string" && SPACE_HAZARDS.has(v)) hazards.add(v);
  if (hazards.size) out.push({ id: "space", level: "attention", icon: "🪑", label: "Hazard in the room",
    detail: `Leena's look saw ${Array.from(hazards).map((h) => HAZARD_WORDS[h] ?? h).join(", ")}.` });

  // ── Attention ──
  const outcome = r.planCycle && typeof r.planCycle === "object" ? (r.planCycle as any).review?.outcome : null;
  const planMore = outcome === "not_met" || outcome === "partly" ? planDetail(r.planCycle) : [];
  if (outcome === "not_met") out.push({ id: "plan", level: "attention", icon: "🎯", label: "Plan not met", detail: (r.planCycle as any).review?.summary ?? "Leena's review: the plan's aim wasn't reached.", more: planMore });
  else if (outcome === "partly") out.push({ id: "plan", level: "attention", icon: "🎯", label: "Plan partly met", detail: (r.planCycle as any).review?.summary ?? "Leena's review: the plan's aim was partly reached.", more: planMore });

  const struggles = withSit("struggling");
  const eased = struggles.filter((a) => a.action === "ease" && a.detail && typeof a.detail.target === "number").length;
  const breathers = struggles.filter((a) => a.action === "flag_for_physio").length;
  const movedOn = ad.filter((a) => a.action === "move_on").length;
  if (struggles.length) {
    const bits = [eased && `${plural(eased, "target")} lowered to count at their limit`, breathers && plural(breathers, "breather"), movedOn && "moved on early"].filter(Boolean);
    out.push({ id: "struggle", level: "attention", icon: "😓", label: struggles.length > 1 ? `Signs of struggle ×${struggles.length}` : "Signs of struggle",
      detail: bits.length ? `${bits.join(", ")}.` : "Leena saw the patient struggling and adjusted her coaching." });
  } else if (movedOn) out.push({ id: "struggle", level: "attention", icon: "⏭️", label: "Moved on early", detail: "Leena moved to the next exercise before the set was done." });

  // v0.136.0 (lib/session/seeWatch.ts): the camera couldn't follow the patient well enough, so an exercise was skipped.
  const blind = withSit("cant_see");
  const skips = blind.filter((a) => a.action === "skip");
  if (skips.length) {
    const names = Array.from(new Set(skips.map((a) => (typeof a.detail?.name === "string" ? a.detail.name : typeof a.exercise === "string" ? a.exercise : "")).filter(Boolean)));
    const back = skips.some((a) => a.detail?.retry === true);
    out.push({ id: "cant_see", level: "attention", icon: "🙈", label: skips.length > 1 ? `Skipped: couldn't see ×${skips.length}` : "Skipped: couldn't see",
      detail: `Leena couldn't see the patient well enough to count ${names.length ? names.join(", ") : "an exercise"}, so she skipped it${back ? " (and tried it once more at the end)" : ""}. ` +
        "Check the camera set-up with them: light in front, space either side, a plain background.",
      more: skips.map(note).filter(Boolean) });
  } else if (blind.some((a) => a.action === "tip")) out.push({ id: "cant_see", level: "setup", icon: "🙈", label: "Hard to see the patient",
    detail: "The camera kept losing the patient for a while, and Leena asked them to change something: " + blind.filter((a) => a.action === "tip").map(note).filter(Boolean).slice(0, 3).join(" · ") });

  // v0.155.0 (lib/session/noCountWatch.ts): tries kept not counting, so Leena moved on (and maybe came back at the end).
  const unCounted = withSit("no_count").filter((a) => a.action === "skip");
  if (unCounted.length) {
    const names = Array.from(new Set(unCounted.map((a) => (typeof a.detail?.name === "string" ? a.detail.name : typeof a.exercise === "string" ? a.exercise : "")).filter(Boolean)));
    out.push({ id: "no_count", level: "attention", icon: "🔁", label: unCounted.length > 1 ? `Moved on: tries didn't count ×${unCounted.length}` : "Moved on: tries didn't count",
      detail: `The patient kept trying ${names.length ? names.join(", ") : "an exercise"} but the tries didn't count, so Leena moved on. ` +
        "Watch the video: if they couldn't reach the target, it may be set too high; if they did, the camera angle may be at fault.",
      more: unCounted.map(note).filter(Boolean) });
  }

  // v0.138.0 (lib/conductor/goals/setupCheck.ts): the set-up check carried on with something it couldn't get fixed.
  const setupLeft = withSit("setup_check").filter((a) => a.action === "caveat");
  if (setupLeft.length) out.push({ id: "setup_check", level: "setup", icon: "📷", label: "Set-up not ideal",
    detail: `Leena carried on although ${Array.from(new Set(setupLeft.map(note).filter(Boolean))).join("; ") || "the set-up wasn't ideal"}. Measurements may be less reliable; check the camera set-up with them.`,
    more: setupLeft.map((a) => (typeof a.detail?.station === "string" ? `${a.detail.station}: ${note(a)}` : note(a))).filter(Boolean) });

  const q = cleanQuestionnaire(r.questionnaire);
  const qa = q?.answers ?? {};
  if (qa.pain !== undefined && qa.pain >= PAIN_ATTENTION)
    out.push({ id: "pain", level: qa.pain >= PAIN_SAFETY ? "safety" : "attention", icon: "🤕", label: `Pain ${qa.pain}/10`,
      detail: `The patient rated their pain during the exercises ${qa.pain} out of 10${qa.pain_change === 1 ? ", and worse than before the session" : ""}.` });
  if (qa.pain_change === 1 && !(qa.pain !== undefined && qa.pain >= PAIN_ATTENTION))
    out.push({ id: "pain_worse", level: "attention", icon: "🤕", label: "Pain worse after",
      detail: `The patient said their pain is worse than before the session${qa.pain !== undefined ? ` (pain during the exercises ${qa.pain}/10)` : ""}.` });
  if (q?.overall === "down") out.push({ id: "thumbs", level: "attention", icon: "👎", label: "Thumbs down",
    detail: q.comment ? `The patient gave the session a thumbs down: "${q.comment.length > 200 ? `${q.comment.slice(0, 200)}…` : q.comment}"` : "The patient gave the session a thumbs down, with no comment." });
  if (q) {
    if (qa.effort !== undefined && qa.effort >= 4) out.push({ id: "hard", level: "attention", icon: "😞", label: qa.effort === 5 ? "Too hard" : "Felt hard",
      detail: `The patient said today's session was ${qa.effort === 5 ? "too hard" : "hard"}.` });
    const low = (["clear", "helpful"] as const).filter((k) => qa[k] !== undefined && qa[k]! <= LOW_COACH);
    if (low.length) out.push({ id: "coach", level: "attention", icon: "💬", label: low.includes("clear") ? "Hard to follow Leena" : "Leena rated unhelpful",
      detail: low.map((k) => `${k === "clear" ? "Instructions easy to follow" : "Leena helpful"}: ${answerWords(k, qa[k])}`).join(" · ") + ". Check the coaching in the replay." });
  } else if (r.feeling === "hard") out.push({ id: "hard", level: "attention", icon: "😞", label: "Felt hard", detail: "The patient said today's session felt hard." });
  if (r.ended === "part") out.push({ id: "early", level: "attention", icon: "⏹️", label: "Finished early",
    detail: `${r.exercisesDone} of ${r.exercisesTotal} exercises done in full.` });
  const tried = r.reps + r.misses;
  if (r.misses >= MISS_MIN && tried > 0 && r.misses / tried >= MISS_SHARE)
    out.push({ id: "misses", level: "attention", icon: "✕", label: `Missed ${r.misses} of ${tried}`, detail: missesWords(r.misses, tried, nearStartMisses(r.exercises ?? [])), more: missDetail(r.exercises ?? []) });
  if (r.reach !== null && r.reach < LOW_REACH) out.push({ id: "reach", level: "attention", icon: "📉", label: `Reach ${r.reach}%`, detail: "On average short of the target." });
  if (r.score !== null && r.score < LOW_SCORE) out.push({ id: "score", level: "attention", icon: "📉", label: `Score ${r.score}`, detail: "A low score for this run." });

  // ── Set-up: the numbers are less certain ──
  const fellBack = arr(r.calibrationChecks).filter((c) => c?.outcome === "standard" || c?.outcome === "no_lift" || c?.outcome === "stuck" || c?.outcome === "time").length;
  if (fellBack) out.push({ id: "calibration", level: "setup", icon: "📐", label: fellBack > 1 ? `Calibration skipped ×${fellBack}` : "Calibration skipped",
    detail: "An arm check didn't go as asked, so the usual settings were used instead of this patient's own." });
  const poor = arr(r.scanQuality).filter((q) => q?.rating === "poor").length;
  if (poor) out.push({ id: "camera", level: "setup", icon: "📷", label: poor > 1 ? `Poor camera view ×${poor}` : "Poor camera view",
    detail: "A body scan rated poor (lighting or body points not seen): readings may be less reliable." });

  return out.sort((a, b) => ORDER.indexOf(a.level) - ORDER.indexOf(b.level));
}

/** The misses flag in words, saying how many barely left the start line (v0.91.0: in run A-25DE63B1, 13 of 16). */
export function missesWords(misses: number, tried: number, near: number): string {
  const pct = `${Math.round((misses / tried) * 100)}% of attempts didn't count.`;
  if (!near) return pct;
  const real = misses - near;
  return `${pct} ${near === misses ? (misses === 2 ? "Both" : "All of them") : `${near} of the ${misses}`} barely left the start line, so ${real === 0 ? "none was a genuine failed lift" : real === 1 ? "only 1 was a genuine failed lift" : `only ${real} were genuine failed lifts`}; the rest look like small movements at rest or tracking noise.`;
}

/** The most serious level among the alerts, or null when the run looks fine. */
export function levelOf(alerts: Alert[]): AlertLevel | null {
  for (const l of ORDER) if (alerts.some((a) => a.level === l)) return l;
  return null;
}

/** For ordering the review list: safety first, then how many things need attention. */
export function priorityOf(alerts: Alert[]): number {
  return alerts.reduce((n, a) => n + LEVEL_WEIGHT[a.level], 0);
}

export const LEVEL_WORDS: Record<AlertLevel, string> = { safety: "Safety", attention: "Needs attention", setup: "Check set-up" };
