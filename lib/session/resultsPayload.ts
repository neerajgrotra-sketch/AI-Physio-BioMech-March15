import { cleanCycle, type PlanCycle } from "@/lib/coach/planCycle";
import { cleanSavedPlans, type SavedPlan } from "@/lib/coach/exercisePlan";
import { cleanLines } from "@/lib/interpreter/formSettings";
// ============================================================
// lib/session/resultsPayload.ts
// ============================================================
// What the session screen may save as a session's results (v0.23.0). Results
// used to be written from the browser with the anon client, and row level
// security lets only clinic staff insert them, so they only saved when a
// physio was signed in on the same browser: never for a real patient. They
// now go through app/api/session/results (service role, the session id is
// the key, the patient and clinic come from the session row). This module
// keeps only known fields with sane values, so the route never writes
// whatever a browser sends. Pure. Tested by resultsPayload.test.ts.
// ============================================================

import { cleanLearned, type Learned } from "@/lib/session/learned";
import { cleanLooks, type LookRecord } from "@/lib/vision/look";
import { cleanChecks, type CalibrationCheck } from "@/lib/session/calibrationRecord";
import { readPatientSummary } from "@/lib/session/patientSummary";
import { cleanMemory, type SetupMemory } from "@/lib/setup/setupMemory";
import { cleanQuestionnaire, type Questionnaire } from "@/lib/session/questionnaire";

export type CleanSession = {
  repeat_round?: number;
  started_at: string;
  completed_at: string;
  duration_ms: number;
  mobility_score: number | null;
  claude_summary: string | null;
  /** v0.64.0: the clinical summary for the physio (same text as claude_summary, which older code reads). */
  summary_clinical?: string;
  /** v0.64.0: the patient's summary, JSON text (lib/session/patientSummary.ts). */
  summary_patient?: string;
  patient_feedback?: "great" | "okay" | "hard";
  /** v0.92.0: the after-session questions (lib/session/questionnaire.ts). */
  questionnaire?: Questionnaire;
  /** v0.31.0: each body scan's quality (lib/session/scanQuality.ts), at most 20. */
  scan_quality?: CleanScan[];
  /** v0.44.0: what Leena's brain did (lib/brain/gate.ts Adaptation), at most 60. */
  adaptations?: CleanAdaptation[];
  /** v0.55.0: what Leena learned about the set-up (lib/session/learned.ts), at most 60. */
  calibration?: Learned[];
  /** v0.67.0: Leena's looks, with the space as Claude saw it (lib/vision/look.ts LookRecord). */
  looks?: LookRecord[];
  /** v0.71.0: each arm check, its rules and what was learned (lib/session/calibrationRecord.ts). */
  calibration_checks?: CalibrationCheck[];
  /** v0.85.0 (docs/COACH_PLAN.md C2): today's plan for each exercise, made before Begin (lib/coach/exercisePlan.ts). */
  coach_plans?: SavedPlan[];
  plan_cycle?: PlanCycle; // v0.86.0: built + track (the review is written by the server)
  /** v0.102.0 (docs/LEENA.md M1): how this patient was set up, for the next session (lib/setup/setupMemory.ts). */
  setup_memory?: SetupMemory;
};

export type CleanAdaptation = {
  at: string | null; exercise: string | null; index: number; situations: string[]; action: string;
  detail: Record<string, number | string | boolean> | null; say: string | null; why: string | null; refused: string[]; ms: number | null;
};

const ACTIONS = new Set(["say", "demonstrate_again", "offer_rest", "ease", "encourage_more", "move_on", "flag_for_physio", "stay_quiet", "refused"]);

export function cleanAdaptations(raw: unknown): CleanAdaptation[] | undefined {
  if (!Array.isArray(raw) || !raw.length) return undefined;
  const text = (v: unknown, n: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, n) : null);
  const out = raw.slice(0, 60).filter((x) => x && typeof x === "object" && ACTIONS.has((x as any).action)).map((x: any) => {
    const detail: Record<string, number | string | boolean> = {};
    if (x.detail && typeof x.detail === "object") {
      for (const [k, v] of Object.entries(x.detail).slice(0, 6)) {
        if (!/^[a-zA-Z_]{1,20}$/.test(k)) continue;
        if (typeof v === "number" && Number.isFinite(v)) detail[k] = v;
        else if (typeof v === "boolean") detail[k] = v;
        else if (typeof v === "string") detail[k] = v.slice(0, 300);
      }
    }
    return {
      at: iso(x.at),
      exercise: typeof x.exercise === "string" && /^[a-z0-9_]{1,80}$/.test(x.exercise) ? x.exercise : null,
      index: int(x.index, 0, 200),
      situations: Array.isArray(x.situations) ? x.situations.filter((k: unknown) => typeof k === "string" && /^[a-z_]{1,30}$/.test(k)).slice(0, 8) : [],
      action: x.action as string,
      detail: Object.keys(detail).length ? detail : null,
      say: text(x.say, 200), why: text(x.why, 300),
      refused: Array.isArray(x.refused) ? x.refused.filter((r: unknown) => typeof r === "string").map((r: string) => r.slice(0, 120)).slice(0, 6) : [],
      ms: num(x.ms, 0, 60_000),
    };
  });
  return out.length ? out : undefined;
}

export type CleanScan = {
  at: string | null; group: "upper" | "lower"; why: string; rating: "good" | "fair" | "poor";
  seenPct: number | null; meanScore: number | null; jitter: number | null; brightness: number | null; contrast: number | null;
  lighting: string; visibility: string; missing: string[];
};

export function cleanScans(raw: unknown): CleanScan[] | undefined {
  if (!Array.isArray(raw) || !raw.length) return undefined;
  const r3 = (s: unknown) => (typeof s === "string" && /^[a-z_]{1,20}$/.test(s) ? s : "unknown");
  return raw.slice(0, 20).filter((x) => x && typeof x === "object").map((x: any) => ({
    at: iso(x.at),
    group: x.group === "lower" ? "lower" : "upper",
    why: typeof x.why === "string" ? x.why.slice(0, 120) : "",
    rating: x.rating === "good" || x.rating === "fair" ? x.rating : "poor",
    seenPct: num(x.seenPct, 0, 100), meanScore: num(x.meanScore, 0, 1), jitter: num(x.jitter, 0, 10),
    brightness: num(x.brightness, 0, 255), contrast: num(x.contrast, 0, 255),
    lighting: r3(x.lighting), visibility: r3(x.visibility),
    missing: Array.isArray(x.missing) ? x.missing.filter((m: unknown) => typeof m === "string" && /^[a-z_]{1,30}$/.test(m)).slice(0, 5) : [],
  }));
}

export type CleanExercise = {
  slug: string | null;
  sequence_order: number;
  reps_prescribed: number;
  reps_attempted: number;
  reps_successful: number;
  reps_failed: number;
  hold_compliance_rate: number | null;
  avg_hold_ms: number | null;
  avg_metric_degrees: number | null;
  target_metric_degrees: number | null;
  failed_hold_count: number;
  failed_height_count: number;
  failed_balance_count: number;
  failed_isolation_count: number;
  movement_timeline: unknown[] | null;
  landmark_confidence_pct: number | null;
  comfortable_range_deg: number | null;
  posture: "standing" | "seated" | "mixed" | null;
};

const num = (v: unknown, lo: number, hi: number): number | null =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : null;
const int = (v: unknown, lo: number, hi: number): number => Math.round(num(v, lo, hi) ?? 0);
const iso = (v: unknown): string | null => {
  if (typeof v !== "string") return null;
  const t = Date.parse(v);
  return Number.isNaN(t) ? null : new Date(t).toISOString();
};

export function cleanSession(raw: any): CleanSession | null {
  const started = iso(raw?.started_at), completed = iso(raw?.completed_at);
  if (!started || !completed) return null;
  return {
    started_at: started,
    completed_at: completed,
    duration_ms: int(raw?.duration_ms, 0, 6 * 3600_000),
    mobility_score: num(raw?.mobility_score, 0, 100),
    claude_summary: typeof raw?.claude_summary === "string" ? raw.claude_summary.slice(0, 8000) : null,
    ...(typeof raw?.summary_clinical === "string" && raw.summary_clinical.trim() ? { summary_clinical: raw.summary_clinical.slice(0, 8000) } : {}),
    ...(typeof raw?.summary_patient === "string" && readPatientSummary(raw.summary_patient) ? { summary_patient: raw.summary_patient.slice(0, 2000) } : {}),
    ...(raw?.patient_feedback === "great" || raw?.patient_feedback === "okay" || raw?.patient_feedback === "hard" ? { patient_feedback: raw.patient_feedback } : {}),
    ...(cleanQuestionnaire(raw?.questionnaire) ? { questionnaire: cleanQuestionnaire(raw?.questionnaire)! } : {}),
    ...(cleanScans(raw?.scan_quality) ? { scan_quality: cleanScans(raw?.scan_quality) } : {}),
    ...(cleanAdaptations(raw?.adaptations) ? { adaptations: cleanAdaptations(raw?.adaptations) } : {}),
    ...(cleanLearned(raw?.calibration) ? { calibration: cleanLearned(raw?.calibration)! } : {}),
    ...(cleanLooks(raw?.looks) ? { looks: cleanLooks(raw?.looks)! } : {}),
    ...(cleanChecks(raw?.calibration_checks) ? { calibration_checks: cleanChecks(raw?.calibration_checks)! } : {}),
    ...(cleanSavedPlans(raw?.coach_plans) ? { coach_plans: cleanSavedPlans(raw?.coach_plans)! } : {}),
    ...(cleanCycle(raw?.plan_cycle) ? { plan_cycle: cleanCycle(raw?.plan_cycle)! } : {}),
    ...(cleanMemory(raw?.setup_memory) ? { setup_memory: cleanMemory(raw?.setup_memory)! } : {}),
    // v0.95.0: an extra round the patient chose to do after finishing the assignment.
    ...(Number.isInteger(raw?.repeat_round) && raw.repeat_round >= 1 && raw.repeat_round <= 100 ? { repeat_round: raw.repeat_round } : {}),
  };
}

export function cleanExercise(raw: any, i: number): CleanExercise {
  // v0.77.0: each rep may carry the lines it was judged against, checked here (cleanLines).
  const timeline = Array.isArray(raw?.movement_timeline)
    ? raw.movement_timeline.slice(0, 200).map((e: any) => {
        if (!e || typeof e !== "object" || !("lines" in e)) return e;
        const { lines, ...rest } = e;
        const c = cleanLines(lines);
        return c ? { ...rest, lines: c } : rest;
      })
    : null;
  return {
    slug: typeof raw?.slug === "string" && /^[a-z0-9_]{1,80}$/.test(raw.slug) ? raw.slug : null,
    sequence_order: int(raw?.sequence_order ?? i, 0, 200),
    reps_prescribed: int(raw?.reps_prescribed, 0, 500),
    reps_attempted: int(raw?.reps_attempted, 0, 500),
    reps_successful: int(raw?.reps_successful, 0, 500),
    reps_failed: int(raw?.reps_failed, 0, 500),
    hold_compliance_rate: num(raw?.hold_compliance_rate, 0, 1),
    avg_hold_ms: num(raw?.avg_hold_ms, 0, 600_000),
    avg_metric_degrees: num(raw?.avg_metric_degrees, -360, 360),
    target_metric_degrees: num(raw?.target_metric_degrees, -360, 360),
    failed_hold_count: int(raw?.failed_hold_count, 0, 500),
    failed_height_count: int(raw?.failed_height_count, 0, 500),
    failed_balance_count: int(raw?.failed_balance_count, 0, 500),
    failed_isolation_count: int(raw?.failed_isolation_count, 0, 500),
    movement_timeline: timeline && timeline.length ? timeline : null,
    landmark_confidence_pct: num(raw?.landmark_confidence_pct, 0, 100),
    comfortable_range_deg: num(raw?.comfortable_range_deg, -360, 360),
    posture: raw?.posture === "standing" || raw?.posture === "seated" || raw?.posture === "mixed" ? raw.posture : null,
  };
}

export function cleanExercises(raw: unknown): CleanExercise[] {
  return Array.isArray(raw) ? raw.slice(0, 100).map(cleanExercise) : [];
}
