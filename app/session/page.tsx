// app/session/page.tsx
// Server component — runs on the server for every request.
// Uses the Supabase service client (SUPABASE_SERVICE_ROLE_KEY) so that
// unauthenticated patients can load their session without hitting RLS.
// All data is fetched here and passed as plain props to SessionPageClient.
// No Supabase calls ever reach the browser.

import { cleanMemory, fresh, type SetupMemory } from '@/lib/setup/setupMemory';
import { videoConsentActive } from '@/lib/server/sessionVideo'
import { goalsForBrief } from '@/lib/goals/goals';
import { GOAL_SELECT, toGoal } from '@/lib/goals/load';
import { armPosture, canStand, choosesPosture, cleanMobility, mobilitySummary, type Mobility } from '@/lib/patient/mobility';
import { planSession, planLines, remapRests, type PlanItem } from '@/lib/plan/sessionPlan';
import { positionSetupFor } from '@/lib/positioning/positionCoach';
import { cappedTarget, ceilingFor, cleanPrecautions, isActive, precautionLine, type Precaution } from '@/lib/brief/precautions';
import type { PastSession } from '@/lib/patient/history';
import { isScript, type CaptureInfo } from '@/lib/library/captureScripts';
import { resolveCoachSettings } from '@/lib/coach/coachSettings';
import { closeOverdue } from '@/lib/session/closeOverdue';
import { getServiceClient } from '@/lib/supabase/serviceClient';
import { compileBrief, type BriefInput } from '@/lib/brief/brief';
import { readReview, reviewFacts } from '@/lib/coach/planReview';
import { cleanSpec, forSlug, specKeyOf, SPEC_KEY_NAME } from '@/lib/coach/coachingSpec';
import { cleanPositioning, isDefault, positioningWords } from '@/lib/positioning/positioningSpec';
import SessionPageClient from './SessionPageClient';
import { cleanRepeat, repeatState, roundsToday } from '@/lib/session/repeats';
import { staffCaller } from '@/lib/server/portalAuth';

// v0.44.6: always fresh (the patient's history, the session's status, the Coach Lab settings); see serviceClient.ts.
export const dynamic = 'force-dynamic';
export const fetchCache = 'force-no-store';
import { buildPrescription } from '@/lib/sessions/buildSessionPrescription';
import type { ExercisePrescription } from '@/lib/types/exercise';
import type { PatientProfile, PatientType } from '@/lib/patient/patientTypes';
import type { SessionProgress } from '@/lib/session/resume';
const todayIso = () => new Date().toISOString().slice(0, 10);

// ─── Next.js 14 server page props ────────────────────────────────────────────

interface PageProps {
  searchParams: { prescription?: string };
}

// ─── Supabase row shapes ──────────────────────────────────────────────────────

interface SupabaseSessionBlock {
  id: string;
  sequence_order: number;
  rest_before_ms: number;
  title_override: string | null;
  session_block_exercises: {
    sequence_order: number;
    reps_override: number | null;
    hold_ms_override: number | null;
    rom_target_degrees: number | null;
    rom_encourage_degrees: number | null;
    tolerances?: Record<string, number> | null;
    coaching_notes?: string | null;
    watch_for?: string[] | null;
    rest_after_ms?: number | null;
    exercise_templates: {
      slug: string;
      display_name: string;
      clinical_name?: string | null;
      default_reps: number;
      default_hold_ms: number;
      coaching_strings: Record<string, unknown>;
      rom_start_degrees: number | null;
      rom_norm_degrees: number | null;
      rom_acceptable_min: number | null;
      camera_position?: string | null;
      patient_position?: string | null;
      clinical_objective?: string | null;
    } | null;
  }[];
}

interface SupabasePrescriptionExercise {
  sequence_order: number;
  reps_override: number | null;
  hold_ms_override: number | null;
  exercise_templates: {
    slug: string;
    display_name: string;
    clinical_name?: string | null;
    default_reps: number;
    default_hold_ms: number;
    coaching_strings: Record<string, unknown>;
    rom_start_degrees: number | null;
    rom_norm_degrees: number | null;
    rom_acceptable_min: number | null;
    camera_position?: string | null;
    patient_position?: string | null;
  } | null;
}

// ─── Page ─────────────────────────────────────────────────────────────────────
export default async function SessionPage({ searchParams }: PageProps) {
  const prescriptionId = searchParams.prescription ?? null;

  // No param — hand straight to client, renders SessionRunner in default mode
  if (!prescriptionId) {
    return (
      <SessionPageClient
        prescriptionId={null}
        prescriptions={[]}
        restBoundaries={[]}
        sessionTitle=""
      />
    );
  }

  const supabase = getServiceClient();

  const { data, error } = await supabase
    .from('sessions')
    .select(`
      id,
      title,
      objective,
      source_protocol_id,
      estimated_duration_mins,
      patient_id,
      clinic_id,
      status,
      pause_reason,
      capture_subject_id,
      capture_script,
      capture_posture,
      progress,
      keep_order,
      repeats_allowed,
      repeat_limit,
      session_blocks (
        id,
        sequence_order,
        rest_before_ms,
        title_override,
        session_block_exercises (
          sequence_order,
          reps_override,
          hold_ms_override,
          rom_target_degrees,
          rom_encourage_degrees,
          tolerances,
          coaching_notes,
          watch_for,
          rest_after_ms,
          exercise_templates (
            slug,
            display_name,
            clinical_name,
            clinical_objective,
            default_reps,
            default_hold_ms,
            coaching_strings,
            rom_start_degrees,
            rom_norm_degrees,
            rom_acceptable_min,
            camera_position,
            patient_position
          )
        )
      ),
      prescription_exercises (
        sequence_order,
        reps_override,
        hold_ms_override,
        exercise_templates (
          slug,
          display_name,
          default_reps,
          default_hold_ms,
          coaching_strings,
          rom_start_degrees,
          rom_norm_degrees,
          rom_acceptable_min,
          camera_position,
          patient_position
        )
      )
    `)
    .eq('id', prescriptionId)
    .single();

  if (error || !data) {
    return (
      <SessionPageClient
        prescriptionId={prescriptionId}
        prescriptions={[]}
        restBoundaries={[]}
        sessionTitle=""
        error={error?.message ?? 'Session not found. It may have been deleted.'}
      />
    );
  }

  // ── The clinic's coach settings (Coach Lab in /admin) ────────────────────
  let coachSettings: unknown = null;
  const clinicId = (data as { clinic_id?: string | null }).clinic_id ?? null;
  if (clinicId) {
    const { data: cs } = await supabase.from('coach_settings').select('settings').eq('clinic_id', clinicId).maybeSingle();
    coachSettings = (cs as { settings?: unknown } | null)?.settings ?? null;
  }
  // v0.137.0: started but not finished within the clinic's days: closed now (lib/session/closeOverdue.ts), so it isn't
  // continued; opened again it is a repeat (if the physio allows) like any closed protocol.
  if (!(data as { capture_subject_id?: string | null }).capture_subject_id)
    await closeOverdue(supabase, [data as unknown as { id: string; status: string; pause_reason?: string | null; progress?: { updated_at?: unknown } | null }], resolveCoachSettings(coachSettings).closeUnfinishedDays);

  // ── A capture ("Record new", migration 20261204000000_capture_mode.sql): the person by code, the script ──
  const cap = data as { capture_subject_id?: string | null; capture_script?: string | null; capture_posture?: string | null };
  let capture: CaptureInfo | undefined;
  if (cap.capture_subject_id) {
    const { data: subj } = await supabase.from('subjects').select('code').eq('id', cap.capture_subject_id).maybeSingle();
    capture = { subjectCode: (subj as { code?: string } | null)?.code ?? 'S-??????', script: isScript(cap.capture_script) ? cap.capture_script : 'free' };
    // v0.43.0: video, when the clinic films captures and this person's video (and recordings) consent is active.
    const lab = resolveCoachSettings(coachSettings);
    if (lab.captureVideo) {
      const { data: cons } = await supabase.from('subject_consent_now').select('kind, active').eq('subject_id', cap.capture_subject_id);
      const on = (k: string) => (cons ?? []).some((r: { kind: string; active: boolean }) => r.kind === k && r.active);
      if (on('video') && on('recordings')) capture.video = { quality: lab.videoQuality, maxSeconds: lab.videoMaxSeconds, awaySeconds: lab.captureAwayEndSeconds };
    }
  }

  // ── Fetch patient record ─────────────────────────────────────────────────
  let patientProfile: PatientProfile | undefined;
  let patientName: string | undefined;
  let patientId: string | undefined;
  // v0.63.2: whether the patient uses the portal (the summary's Done goes back there).
  let portalActive = false;
  let mobility: Mobility = {};
  let patientGoals: string | null = null;
  // v0.48.0 (the Session Brief, S2): the physio's precautions and how to talk with the patient.
  let precautions: Precaution[] = [];
  let communication: unknown = null;

  if (data.patient_id) {
    patientId = data.patient_id;
    const { data: pt } = await supabase
      .from('patients')
      .select('full_name, patient_type, condition_notes, mobility, goals, precautions, coaching_preferences, portal_activated_at')
      .eq('id', data.patient_id)
      .single();

    if (pt) {
      patientName = pt.full_name as string;
      portalActive = !!(pt as { portal_activated_at?: string | null }).portal_activated_at;
      patientGoals = (pt as { goals?: string | null }).goals ?? null;
      // v0.66.0: the goals the physio set (patient_goals), in the patient's words, join the profile's goals for Leena.
      const { data: pg } = await supabase.from('patient_goals').select(GOAL_SELECT).eq('patient_id', data.patient_id).eq('status', 'active');
      const set = goalsForBrief(((pg ?? []) as any[]).map(toGoal));
      if (set) patientGoals = [patientGoals?.trim(), `Goals set with their physio: ${set}`].filter(Boolean).join('. ');
      precautions = cleanPrecautions((pt as { precautions?: unknown }).precautions);
      communication = (pt as { coaching_preferences?: unknown }).coaching_preferences ?? null;
      const typeMap: Record<string, PatientType> = {
        general_fitness: 'general_fitness',
        post_surgery: 'post_surgery',
        senior: 'senior',
        chronic_pain: 'chronic_pain',
        elderly: 'senior',
        pediatric: 'general_fitness',
      };
      // v0.21.0: the mobility profile decides seated or standing for arm exercises and goes to the
      // AI coach with the clinical notes (so it never asks a seated-only patient to stand).
      mobility = cleanMobility((pt as { mobility?: unknown }).mobility);
      const mob = mobilitySummary(mobility);
      const notes = (pt.condition_notes as string | null) ?? null;
      patientProfile = {
        type: typeMap[pt.patient_type as string] ?? 'general_fitness',
        sessionNumber: 1,
        isReturningPatient: false,
        clinicalNotes: [notes, mob, precautions.some((x) => isActive(x, todayIso())) ? `Precautions (never coach past these): ${precautions.filter((x) => isActive(x, todayIso())).map(precautionLine).join('; ')}.` : null].filter(Boolean).join('\n') || null,
        mobility,
      };
    }
  }

  // ── Fetch previous session for greeting ─────────────────────────────────
  let previousSession: { mobilityScore: number; sessionTitle: string; claudeSummary: string } | null = null;

  if (patientId) {
    const { data: prevResult } = await supabase
      .from('session_results')
      .select('mobility_score, claude_summary, prescription_id')
      .eq('patient_id', patientId)
      .not('claude_summary', 'is', null)
      .order('started_at', { ascending: false })
      .limit(1)
      .single();

    if (prevResult) {
      // Get title of that session
      const { data: prevSession } = await supabase
        .from('sessions')
        .select('title')
        .eq('id', prevResult.prescription_id)
        .single();

      previousSession = {
        mobilityScore: prevResult.mobility_score ?? 0,
        sessionTitle: prevSession?.title ?? 'previous session',
        claudeSummary: (prevResult.claude_summary as string).slice(0, 400),
      };
    }
  }

  // ── The patient's recent sessions, for the coach's memory (v0.23.0, lib/patient/history.ts) ──
  // Each exercise result names its template since v0.23.0; older rows are matched to the
  // session's exercises by their order.
  let pastSessions: PastSession[] = [];
  if (patientId) {
    try {
      const { data: past } = await supabase
        .from('session_results')
        .select('started_at, mobility_score, patient_feedback, questionnaire, feedback_review, prescription_id, exercise_results(template_id, sequence_order, reps_successful, reps_prescribed, avg_metric_degrees, comfortable_range_deg, posture, movement_timeline)')
        .eq('patient_id', patientId)
        .order('started_at', { ascending: false })
        .limit(30);
      const rows = (past ?? []) as any[];
      const templateIds = new Set<string>();
      for (const r of rows) for (const e of r.exercise_results ?? []) if (e.template_id) templateIds.add(e.template_id);
      const needOrder = Array.from(new Set(rows.filter((r) => (r.exercise_results ?? []).some((e: any) => !e.template_id)).map((r) => r.prescription_id).filter(Boolean)));
      const orderBySession = new Map<string, string[]>();
      if (needOrder.length) {
        const { data: blocks } = await supabase
          .from('session_blocks')
          .select('session_id, sequence_order, session_block_exercises(sequence_order, exercise_templates(slug))')
          .in('session_id', needOrder);
        for (const b of ((blocks ?? []) as any[]).sort((a, b) => a.sequence_order - b.sequence_order)) {
          const list = orderBySession.get(b.session_id) ?? [];
          for (const e of [...(b.session_block_exercises ?? [])].sort((a: any, b: any) => a.sequence_order - b.sequence_order)) list.push(e.exercise_templates?.slug ?? '');
          orderBySession.set(b.session_id, list);
        }
      }
      const slugById = new Map<string, string>();
      if (templateIds.size) {
        const { data: tmpl } = await supabase.from('exercise_templates').select('id, slug').in('id', Array.from(templateIds));
        for (const t of tmpl ?? []) slugById.set(t.id, t.slug);
      }
      pastSessions = rows.map((r) => ({
        at: r.started_at,
        score: r.mobility_score ?? null,
        feedback: r.patient_feedback ?? null,
        questionnaire: r.questionnaire ?? null,
        feedbackReview: r.feedback_review ?? null,
        exercises: (r.exercise_results ?? []).map((e: any) => {
          const peaks = (Array.isArray(e.movement_timeline) ? e.movement_timeline : [])
            .filter((t: any) => t?.outcome === 'success' && typeof t?.peakRomDeg === 'number').map((t: any) => t.peakRomDeg as number);
          return {
            slug: (e.template_id ? slugById.get(e.template_id) : orderBySession.get(r.prescription_id)?.[e.sequence_order]) ?? '',
            repsSuccessful: e.reps_successful ?? 0,
            repsPrescribed: e.reps_prescribed ?? 0,
            avgPeak: e.avg_metric_degrees ?? null,
            bestPeak: peaks.length ? Math.max(...peaks) : null,
            range: e.comfortable_range_deg ?? null,
            posture: e.posture ?? null,
          };
        }).filter((e: any) => e.slug),
      }));
    } catch { pastSessions = []; }
  }

  // ── How the patient was set up last time (v0.102.0, docs/LEENA.md M1, lib/setup/setupMemory.ts) ──
  // The newest run that saved one, used for MEMORY_DAYS. Captures have no patient, so none.
  let lastSetup: SetupMemory | null = null;
  if (patientId) {
    try {
      const { data: mem } = await supabase
        .from('session_results')
        .select('setup_memory')
        .eq('patient_id', patientId)
        .not('setup_memory', 'is', null)
        .order('started_at', { ascending: false })
        .limit(1);
      lastSetup = fresh(cleanMemory((mem as any[] | null)?.[0]?.setup_memory), new Date());
    } catch { lastSetup = null; }
  }

  // ── Map DB rows → ExercisePrescription[] ────────────────────────────────
  // Arm exercises run seated or standing as the patient's mobility profile says (v0.21.0); the
  // template's posture stands when there is no profile. Knees and sit to stand keep their own set-up.
  // A capture uses the posture chosen when it was set up.
  const postureFor = (slug: string, templatePosture: string | null | undefined) =>
    capture && cap.capture_posture && choosesPosture(slug) ? cap.capture_posture
      // v0.58.0 (the owner): side bends follow the profile like the arm exercises (standing, standing when able with
      // the stand question, or seated; seated when the patient can't stand, as v0.54.0 had it).
      : choosesPosture(slug) ? armPosture(mobility, templatePosture) : templatePosture;
  const today = todayIso();
  const mapped: ExercisePrescription[] = [];
  const boundaries: { afterIndex: number; restMs: number }[] = [];
  const briefIn: BriefInput['exercises'] = [];

  const blocks =
    (data.session_blocks as unknown as SupabaseSessionBlock[] | null) ?? [];
  const sortedBlocks = [...blocks].sort(
    (a, b) => a.sequence_order - b.sequence_order
  );

  if (sortedBlocks.length > 0) {
    for (const block of sortedBlocks) {
      const blockStart = mapped.length;
      if (block.sequence_order > 0 && block.rest_before_ms > 0) {
        boundaries.push({ afterIndex: blockStart - 1, restMs: block.rest_before_ms });
      }
      const blockExercises = [...block.session_block_exercises].sort(
        (a, b) => a.sequence_order - b.sequence_order
      );
      for (const ex of blockExercises) {
        const tmpl = ex.exercise_templates;
        if (!tmpl) continue;
        const reps = ex.reps_override ?? tmpl.default_reps;
        const holdMs = ex.hold_ms_override ?? tmpl.default_hold_ms;
        // A precaution's ceiling caps the counting target (v0.48.0): the physio's target, else the template's, never above it.
        const ceil = capture ? null : ceilingFor(precautions, tmpl.slug, today);
        const wanted = ex.rom_target_degrees ?? tmpl.rom_acceptable_min ?? null;
        const romTarget = ceil && wanted !== null && cappedTarget(wanted, tmpl.rom_start_degrees ?? null, ceil.maxDeg) !== wanted ? ceil.maxDeg : ex.rom_target_degrees ?? null;
        const prescription = buildPrescription(tmpl.slug, tmpl.display_name, reps, holdMs, tmpl.coaching_strings, tmpl.rom_start_degrees ?? null, tmpl.rom_norm_degrees ?? null, tmpl.rom_acceptable_min ?? null, romTarget, ex.rom_encourage_degrees ?? null, { cameraPosition: tmpl.camera_position, patientPosition: postureFor(tmpl.slug, tmpl.patient_position), clinicalName: tmpl.clinical_name });
        // This patient's tolerances for the exercise (set when assigned).
        if (prescription) {
          mapped.push(ex.tolerances ? { ...prescription, tolerances: ex.tolerances } : prescription);
          briefIn.push({ slug: tmpl.slug, name: prescription.name, clinicalObjective: tmpl.clinical_objective, note: ex.coaching_notes,
            encourage: ex.rom_encourage_degrees, target: prescription.targetThreshold ?? null, restAfterMs: ex.rest_after_ms ?? null,
            ceiling: ceil?.maxDeg ?? null, precautionNote: ceil?.note ?? null, watch: ex.watch_for ?? [] });
        }
      }
    }
  } else {
    // Backward compat: flat prescription_exercises (pre-module-8)
    const exercises: SupabasePrescriptionExercise[] = (
      (data.prescription_exercises as unknown as SupabasePrescriptionExercise[]) ?? []
    ).sort((a, b) => a.sequence_order - b.sequence_order);

    for (const ex of exercises) {
      const tmpl = ex.exercise_templates;
      if (!tmpl) continue;
      const reps = ex.reps_override ?? tmpl.default_reps;
      const holdMs = ex.hold_ms_override ?? tmpl.default_hold_ms;
      const prescription = buildPrescription(tmpl.slug, tmpl.display_name, reps, holdMs, tmpl.coaching_strings, tmpl.rom_start_degrees ?? null, tmpl.rom_norm_degrees ?? null, tmpl.rom_acceptable_min ?? null, null, null, { cameraPosition: tmpl.camera_position, patientPosition: postureFor(tmpl.slug, tmpl.patient_position), clinicalName: tmpl.clinical_name });
      if (prescription) { mapped.push(prescription); briefIn.push({ slug: tmpl.slug, name: prescription.name }); }
    }
  }
  // ── The Session Brief (v0.47.0, lib/brief/brief.ts): what the physio entered, compiled once ──
  let protocol: { objective?: string | null; session_coaching_context?: string | null; estimated_duration_mins?: number | null } | null = null;
  const protocolId = (data as { source_protocol_id?: string | null }).source_protocol_id;
  if (protocolId) {
    const { data: pr } = await supabase.from('protocols').select('objective, session_coaching_context, estimated_duration_mins').eq('id', protocolId).maybeSingle();
    protocol = pr ?? null;
  }
  const brief = compileBrief({
    patientName,
    goals: capture ? null : patientGoals,
    objective: (data as { objective?: string | null }).objective || protocol?.objective,
    context: protocol?.session_coaching_context,
    minutes: (data as { estimated_duration_mins?: number | null }).estimated_duration_mins ?? protocol?.estimated_duration_mins ?? null,
    exercises: briefIn,
    communication: capture ? null : communication,
    caregiver: !capture && !!mobility.aids?.includes('caregiver'),
  });
  // The clinic's approved coaching specs (v0.84.0, docs/COACH_PLAN.md C1), one per exercise, this side's faults only.
  if (clinicId && !capture) {
    const keys = Array.from(new Set(brief.exercises.map((b) => specKeyOf(b.slug)).filter((k): k is string => !!k)));
    if (keys.length) {
      const { data: specs } = await supabase.from('coaching_specs').select('exercise_key, spec, version')
        .eq('clinic_id', clinicId).eq('status', 'approved').in('exercise_key', keys);
      for (const b of brief.exercises) {
        const row = (specs ?? []).find((r: { exercise_key: string }) => r.exercise_key === specKeyOf(b.slug)) as { spec: unknown; version: number } | undefined;
        if (!row) continue;
        const { spec, ok } = cleanSpec(row.spec);
        if (ok) { b.spec = forSlug(spec, b.slug); b.specVersion = row.version; }
      }
    }
  }
  // v0.86.0 (C4): the last run's review of its plans goes into today's plan request.
  if (patientId && !capture && brief.exercises.some((b) => b.spec)) {
    const { data: last } = await supabase.from('session_results').select('plan_cycle').eq('patient_id', patientId)
      .not('plan_cycle', 'is', null).order('started_at', { ascending: false }).limit(1).maybeSingle();
    const facts = reviewFacts(readReview((last as { plan_cycle?: { review?: unknown } } | null)?.plan_cycle?.review));
    if (facts.length) brief.lastReview = facts;
  }
  brief.exercises.forEach((b, i) => { if (mapped[i]) mapped[i].brief = b; });
  // Rest after an exercise (the assignment's rest_after_ms) joins the rests between blocks; the longer one wins.
  brief.exercises.forEach((b, i) => {
    if (!b.restAfterMs || i >= mapped.length - 1) return;
    const at = boundaries.find((x) => x.afterIndex === i);
    if (at) at.restMs = Math.max(at.restMs, b.restAfterMs); else boundaries.push({ afterIndex: i, restMs: b.restAfterMs });
  });
  boundaries.sort((a, b) => a.afterIndex - b.afterIndex);

  // v0.100.0: the clinic's positioning spec per movement (lib/positioning/positioningSpec.ts): what placement must see
  // for each exercise. Captures too. No row: the defaults (the rules before v0.100.0).
  const positioningLines: string[] = [];
  if (clinicId && mapped.length) {
    const keys = Array.from(new Set(mapped.map((p) => specKeyOf(p.id)).filter((k): k is string => !!k)));
    if (keys.length) {
      const { data: rows } = await supabase.from('positioning_specs').select('exercise_key, spec')
        .eq('clinic_id', clinicId).in('exercise_key', keys);
      for (const r of (rows ?? []) as Array<{ exercise_key: string; spec: unknown }>) {
        const spec = cleanPositioning(r.spec);
        if (isDefault(spec)) continue;
        for (const p of mapped) if (specKeyOf(p.id) === r.exercise_key) p.positioning = spec;
        positioningLines.push(`Positioning, ${SPEC_KEY_NAME[r.exercise_key] ?? r.exercise_key}: ${positioningWords(spec, r.exercise_key)}`);
      }
    }
  }

  // A capture (v0.41.0): the whole body in the picture, seated or standing, so the posture can be seen and checked.
  if (capture) for (const p of mapped) p.wholeBody = true;

  // ── The session plan (v0.54.0, lib/plan/sessionPlan.ts): the exercises grouped by position, so the patient moves as
  // little as possible and placement asks only for what the current position needs. A capture is one exercise.
  let runList = mapped;
  let runRests = boundaries;
  let planWords: string[] = [];
  if (!capture && mapped.length > 0) {
    const items: PlanItem[] = mapped.map((p) => { const s = positionSetupFor(p); return { slug: p.id, name: p.name, view: s.view, side: s.side }; });
    const plan = planSession(items, { keepOrder: !!(data as { keep_order?: boolean | null }).keep_order, mobility });
    plan.order.forEach((i) => { mapped[i].station = plan.stationOf[i] ?? undefined; });
    runList = plan.order.map((i) => mapped[i]);
    runRests = remapRests(boundaries, plan.order);
    planWords = planLines(plan, items);
  }

  // v0.69.0 (step 4): video of the exercises, when the clinic films sessions and the patient consented (not captures).
  let sessionVideo: { quality: '480' | '360' | '240' } | undefined;
  if (patientId && !capture) {
    const lab = resolveCoachSettings(coachSettings);
    if (lab.therapyVideo && (await videoConsentActive(supabase, patientId))) sessionVideo = { quality: lab.therapyVideoQuality };
  }

  // v0.95.0: a finished session opened again is an extra round (lib/session/repeats.ts), if the physio allows it and
  // today's rounds aren't used up (the clinic's day). A signed-in member of the clinic (a physio trying it) is not.
  let repeat: { round: number | null; leftAfter: number | null; blocked: string | null } | undefined;
  if (patientId && !capture) {
    const setting = cleanRepeat((data as { repeats_allowed?: boolean }).repeats_allowed, (data as { repeat_limit?: number | null }).repeat_limit);
    const how = { status: (data as { status?: string }).status ?? null, pause_reason: (data as { pause_reason?: string | null }).pause_reason ?? null, progress: (data as { progress?: SessionProgress | null }).progress ?? null };
    const staff = await staffCaller().catch(() => null);
    if (!(staff && staff.clinicId === clinicId)) {
      const [{ data: runs }, { data: cl }] = await Promise.all([
        supabase.from('session_results').select('started_at, repeat_round').eq('prescription_id', prescriptionId).not('repeat_round', 'is', null).order('started_at', { ascending: false }).limit(50),
        clinicId ? supabase.from('clinics').select('timezone').eq('id', clinicId).maybeSingle() : Promise.resolve({ data: null }),
      ]);
      const tz = (cl as { timezone?: string | null } | null)?.timezone ?? null;
      const st = repeatState(how, setting, roundsToday((runs ?? []) as { started_at: string; repeat_round: number | null }[], new Date(), tz));
      if (st.finished) repeat = st.may ? { round: st.round, leftAfter: st.leftAfter, blocked: null } : { round: null, leftAfter: 0, blocked: st.why };
    }
  }

  return (
    <SessionPageClient
      repeat={repeat}
      prescriptionId={prescriptionId}
      prescriptions={runList}
      restBoundaries={runRests}
      planLines={[...planWords, ...positioningLines]}
      sessionTitle={data.title}
      patientProfile={patientProfile}
      patientName={patientName}
      patientId={patientId}
      portalActive={portalActive}
      previousSession={previousSession ?? undefined}
      pastSessions={pastSessions}
      lastSetup={lastSetup}
      savedStatus={(data as { status?: string }).status ?? null}
      savedPauseReason={(data as { pause_reason?: string | null }).pause_reason ?? null}
      savedProgress={((data as { progress?: SessionProgress | null }).progress) ?? null}
      coachSettings={coachSettings}
      capture={capture}
      sessionVideo={sessionVideo}
      brief={brief}
    />
  );
}
