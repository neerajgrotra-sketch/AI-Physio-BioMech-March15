// ============================================================
// lib/portal/portal.ts — the patient portal's picture of a patient (v0.60.0)
// ============================================================
// Pure. app/portal/page.tsx reads the rows (service role, after checking the
// signed-in user is this patient) and this turns them into what the portal
// shows: sessions waiting, sessions done, check-ins and streak, and progress
// per exercise. Patients never see degrees (CLAUDE.md): reach is a share of
// the physio's target, reps are counts.
// ============================================================

import { buildHistory, type PastSession } from "@/lib/patient/history";
import { doneCount, isToDo, outcomeOf, totalCount } from "@/lib/session/outcome";
import { resumePlan, whenWords } from "@/lib/session/resume";
import { readPatientSummary } from "@/lib/session/patientSummary";
import { cleanRepeat, repeatState, roundsToday } from "@/lib/session/repeats";
import { ruleFor } from "@/lib/exercises/rulebook";

export type SessionRow = {
  id: string;
  title: string | null;
  objective: string | null;
  status: string;                 // pending | in_progress | paused | completed
  created_at: string;
  scheduled_date: string | null;
  estimated_duration_mins: number | null;
  progress: { done?: number[] | number; total?: number; updated_at?: string } | null;
  pause_reason: string | null;
  exercises: string[];            // display names, in order
  repeats_allowed?: boolean;      // v0.95.0: may it be done again once finished
  repeat_limit?: number | null;   //   extra rounds a day (null = no limit)
};

export type ExerciseRow = {
  slug: string;
  name: string;
  reps_prescribed: number | null;
  reps_successful: number | null;
  avg_metric_degrees: number | null;
  target_metric_degrees: number | null;
};

export type ResultRow = {
  id: string;
  prescription_id: string | null;
  started_at: string;
  completed_at: string | null;
  duration_ms: number | null;
  mobility_score: number | null;
  summary_patient: string | null;
  patient_feedback: string | null;
  repeat_round?: number | null;   // v0.95.0: an extra round
  exercises: ExerciseRow[];
};

export type Waiting = SessionRow & { label: string; started: boolean; again: boolean };
/** v0.95.0: a finished session the patient may do again today. */
export type Repeatable = { id: string; title: string; label: string; minutes: number | null };
export type Done = {
  id: string; title: string; at: string; minutes: number | null; score: number | null;
  /** The assignment this run belongs to (a waiting card links to its latest run). */
  sessionId: string | null;
  /** v0.64.0: Leena's two lines for the patient (lib/session/patientSummary.ts); older runs have none. */
  reps: number; repsPlanned: number; summary: { well: string; next: string } | null; feedback: string | null;
  exercises: { name: string; reps: number; planned: number; reach: number | null }[];
  /** v0.62.2: how it ended. "early": finished with exercises left; "closed": the physio closed it. */
  ended: "complete" | "early" | "closed";
  /** Exercises finished, of the protocol's (null when the session is unknown). */
  exercisesDone: number | null; exercisesTotal: number | null;
  /** The protocol's exercises not reached in this run. */
  notDone: string[];
  /** One line saying how it went, in plain words. */
  status: string;
};
export type ExerciseProgress = {
  slug: string; name: string; times: number;
  points: { at: string; reach: number | null; reps: number; planned: number }[];
  lastReach: number | null; bestReach: number | null; change: number | null;
};
export type PortalView = {
  waiting: Waiting[];
  repeatable: Repeatable[];
  done: Done[];
  checkIns: number;
  thisWeek: number;
  streak: number;
  daysSince: number | null;
  repsTotal: number;
  minutesTotal: number;
  progress: ExerciseProgress[];
  scores: { at: string; score: number }[];
};

/** How much of the physio's target was reached, in % (0-100+, capped at 120), or null. */
export function reachPct(slug: string, avg: number | null, target: number | null): number | null {
  if (avg === null || target === null || !Number.isFinite(avg) || !Number.isFinite(target)) return null;
  // Streamlining step 2e: from the movement's file (`measure`: a posture has no %, a seated knee starts at 90).
  const m = ruleFor(slug)?.measure;
  if (m?.angle === "posture") return null;                    // posture, not an angle
  const from = m ? m.restDeg : 0;
  if (target - from <= 0) return null;
  const pct = ((avg - from) / (target - from)) * 100;
  return Math.max(0, Math.min(120, Math.round(pct)));
}

/** Whether the session page will offer Continue (lib/session/resume.ts, within RESUME_DAYS). */
export function canContinue(s: SessionRow, now: Date = new Date()): boolean {
  const p = s.progress as { done?: unknown; total?: unknown; updated_at?: unknown } | null | undefined;
  if (!p || !Array.isArray(p.done) || typeof p.updated_at !== "string") return false;
  const total = totalCount(p, s.exercises.length);
  return resumePlan({ status: s.status, pauseReason: s.pause_reason, progress: { done: p.done as number[], total: Number(p.total), updated_at: p.updated_at }, total, now }).resumable;
}

/** The words on a waiting session's card. */
export function waitingLabel(s: SessionRow, now: Date = new Date()): string {
  const done = doneCount(s.progress);
  const total = totalCount(s.progress, s.exercises.length);
  const how = outcomeOf(s);
  // v0.63.0: Continue for RESUME_DAYS after it stopped (paused, closed, or Finish now), else a fresh start.
  if (canContinue(s, now)) {
    const at = typeof s.progress?.updated_at === "string" ? new Date(s.progress.updated_at) : null;
    const when = at ? ` ${whenWords(at, now)}` : "";
    return `${how === "finished_early" ? "Finished early" : "Stopped"}${when} · ${done} of ${total} done · continue where you left off`;
  }
  // v0.62.2: finished early (End -> Finish now with exercises left): it can be done again.
  if (how === "finished_early") return `Finished early · ${done} of ${total} done · start again`;
  if (s.status === "paused" || s.status === "in_progress") return done > 0 ? `${done} of ${total} done earlier · start again` : "Started · start again";
  return "Ready when you are";
}

/** At most this many finished sessions are offered again (the most recently done first). */
export const MAX_REPEATABLE = 3;

export function buildPortal(sessions: SessionRow[], results: ResultRow[], now: Date = new Date(), tz?: string | null): PortalView {
  const sessionOf = new Map(sessions.map((s) => [s.id, s]));
  const waiting: Waiting[] = sessions
    .filter((s) => isToDo(s))
    .sort((a, b) => Date.parse(a.scheduled_date ?? a.created_at) - Date.parse(b.scheduled_date ?? b.created_at))
    .map((s) => {
      const resume = canContinue(s, now);
      const again = !resume && s.status !== "pending";
      return { ...s, label: waitingLabel(s, now), started: resume, again };
    });

  const sorted = [...results].filter((r) => !Number.isNaN(Date.parse(r.started_at)))
    .sort((a, b) => Date.parse(b.started_at) - Date.parse(a.started_at));

  // v0.95.0: finished sessions the physio lets them do again, with rounds left today.
  const lastRun = new Map<string, number>();
  for (const r of sorted) if (r.prescription_id && !lastRun.has(r.prescription_id)) lastRun.set(r.prescription_id, Date.parse(r.started_at));
  const repeatable: Repeatable[] = sessions
    .map((s) => {
      const runs = sorted.filter((r) => r.prescription_id === s.id).map((r) => ({ started_at: r.started_at, repeat_round: r.repeat_round ?? null }));
      const st = repeatState(s, cleanRepeat(s.repeats_allowed ?? true, s.repeat_limit ?? null), roundsToday(runs, now, tz));
      if (!st.may || !lastRun.has(s.id)) return null;
      const left = st.leftAfter === null ? "" : ` · ${st.leftAfter + 1} more time${st.leftAfter + 1 === 1 ? "" : "s"} today`;
      const lead = outcomeOf(s) === "closed_unfinished" ? "This one closed before it was finished. Start it again if you'd like" : "You've finished this one. Do it again if you'd like";
      return { id: s.id, title: s.title ?? "Session", label: `${lead}${left}`, minutes: s.estimated_duration_mins, at: lastRun.get(s.id)! };
    })
    .filter((x): x is Repeatable & { at: number } => !!x)
    .sort((a, b) => b.at - a.at)
    .slice(0, MAX_REPEATABLE)
    .map((x) => ({ id: x.id, title: x.title, label: x.label, minutes: x.minutes }));

  const done: Done[] = sorted.map((r) => {
    const ex = r.exercises.map((e) => ({
      name: e.name, reps: e.reps_successful ?? 0, planned: e.reps_prescribed ?? 0,
      reach: reachPct(e.slug, e.avg_metric_degrees, e.target_metric_degrees),
    }));
    const s = r.prescription_id ? sessionOf.get(r.prescription_id) : undefined;
    const reps = ex.reduce((a, e) => a + e.reps, 0);
    const total = s ? totalCount(s.progress, s.exercises.length) : null;
    const reached = new Set(r.exercises.map((e) => e.name));
    const notDone = s ? s.exercises.filter((n) => !reached.has(n)) : [];
    // Each result is one run (a session can be run again): it ended early when it didn't reach every exercise.
    const exercisesDone = s ? ex.filter((e) => e.planned > 0 && e.reps >= e.planned).length : null;
    const how = s ? outcomeOf(s) : null;
    const ended: Done["ended"] = !s || notDone.length === 0 ? "complete" : how === "closed_by_physio" || how === "closed_unfinished" ? "closed" : "early";
    const status = ended === "complete" ? "Completed"
      : `${ended === "closed" ? (how === "closed_unfinished" ? "Not finished in time" : "Closed by your physio") : "Finished early"}${total ? ` · ${exercisesDone} of ${total} exercise${total === 1 ? "" : "s"} done` : ""}${reps === 0 ? " · no reps counted" : ""}`;
    return {
      id: r.id,
      title: s?.title ?? "Session",
      at: r.started_at,
      minutes: r.duration_ms ? Math.max(1, Math.round(r.duration_ms / 60000)) : null,
      // A score with nothing counted says nothing about how they move (it read 0).
      score: reps > 0 ? r.mobility_score ?? null : null,
      reps,
      repsPlanned: ex.reduce((a, e) => a + e.planned, 0),
      sessionId: r.prescription_id,
      summary: readPatientSummary(r.summary_patient),
      feedback: r.patient_feedback,
      exercises: ex,
      ended, exercisesDone, exercisesTotal: total, notDone, status,
    };
  });
  // Runs with nothing counted aren't check-ins, scores or progress (run A-C6F01AAD: ended in the set-up, scored 0).
  const counted = sorted.filter((r) => r.exercises.some((e) => (e.reps_successful ?? 0) > 0));

  const past: PastSession[] = counted.map((r) => ({ at: r.started_at, score: r.mobility_score, exercises: [] }));
  const h = buildHistory(past, now);

  const bySlug = new Map<string, ExerciseProgress>();
  for (const r of [...counted].reverse()) for (const e of r.exercises) {
    if (!e.slug) continue;
    const p = bySlug.get(e.slug) ?? { slug: e.slug, name: e.name, times: 0, points: [], lastReach: null, bestReach: null, change: null };
    p.times += 1;
    p.points.push({ at: r.started_at, reach: reachPct(e.slug, e.avg_metric_degrees, e.target_metric_degrees), reps: e.reps_successful ?? 0, planned: e.reps_prescribed ?? 0 });
    bySlug.set(e.slug, p);
  }
  const progress = Array.from(bySlug.values()).map((p) => {
    const reaches = p.points.map((x) => x.reach).filter((v): v is number => v !== null);
    const last = reaches.length ? reaches[reaches.length - 1] : null;
    return {
      ...p,
      lastReach: last,
      bestReach: reaches.length ? Math.max(...reaches) : null,
      change: reaches.length >= 2 ? last! - reaches[0] : null,
    };
  }).sort((a, b) => b.times - a.times || a.name.localeCompare(b.name));

  return {
    waiting,
    repeatable,
    done,
    checkIns: h.sessions,
    thisWeek: h.thisWeek,
    streak: h.streak,
    daysSince: h.daysSince,
    repsTotal: done.reduce((a, d) => a + d.reps, 0),
    minutesTotal: done.reduce((a, d) => a + (d.minutes ?? 0), 0),
    progress,
    scores: [...counted].reverse().filter((r) => typeof r.mobility_score === "number").map((r) => ({ at: r.started_at, score: r.mobility_score as number })),
  };
}

/** One line for the top of the portal. */
export function greetingLine(v: PortalView, firstName: string): string {
  const name = firstName ? `, ${firstName}` : "";
  if (!v.checkIns) return `Welcome${name}. Your first session is waiting below.`;
  if (v.streak >= 2) return `Great work${name}: ${v.streak} days in a row.`;
  if (v.daysSince === 0) return `Nice work today${name}.`;
  if (v.daysSince === 1) return `Welcome back${name}. Your last session was yesterday.`;
  if (v.daysSince !== null && v.daysSince <= 6) return `Welcome back${name}. Your last session was ${v.daysSince} days ago.`;
  return `Welcome back${name}. Let's pick it up again, gently.`;
}

/** The activation link the physio shares (our page, which then verifies the token). */
export function activationUrl(origin: string, tokenHash: string, type: "invite" | "recovery" | "magiclink"): string {
  const u = new URL("/portal/activate", origin);
  u.searchParams.set("token_hash", tokenHash);
  u.searchParams.set("type", type);
  return u.toString();
}

/** v0.62.0: every patient's own link (patients.portal_token), made when their email is saved. */
export const PORTAL_LINK_DAYS = 30;
export const isPortalToken = (t: unknown): t is string => typeof t === "string" && /^[0-9a-f]{64}$/.test(t);
export const joinUrl = (origin: string, token: string) => new URL(`/portal/join/${token}`, origin).toString();
export const newPortalToken = () => (crypto.randomUUID() + crypto.randomUUID()).replace(/-/g, "");

export type LinkState = "no_email" | "ready" | "expired" | "used" | "active" | "reset";
/** Where a patient's portal link stands, for the physio's panel and the join page. */
export function linkState(p: { email: string | null; portal_token: string | null; portal_token_expires_at: string | null; portal_activated_at: string | null }, now: Date = new Date()): LinkState {
  const live = !!p.portal_token && (!p.portal_token_expires_at || Date.parse(p.portal_token_expires_at) > now.getTime());
  if (p.portal_activated_at) return live ? "reset" : "active";
  if (!looksLikeEmail(p.email)) return "no_email";
  if (!p.portal_token) return "used";
  return live ? "ready" : "expired";
}

/** A plain email check for the invite (Supabase does the real one). */
export const looksLikeEmail = (s: string | null | undefined) => !!s && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s.trim());
