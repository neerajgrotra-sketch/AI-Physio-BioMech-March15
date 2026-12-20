// ============================================================
// /portal — the patient's own page (v0.60.0, the owner's request)
// ============================================================
// Server component. The signed-in user is matched to their patient record
// (lib/server/portalAuth.ts) and every read below filters by that patient's
// id, with the service role (server only). Clinical fields (the physio's
// clinical summary and private notes, degrees) are never sent to the browser.
// ============================================================

import { getServiceClient } from '@/lib/supabase/serviceClient'
import { portalPatient, signedInUser } from '@/lib/server/portalAuth'
import { buildPortal, type ResultRow, type SessionRow } from '@/lib/portal/portal'
import PortalDashboard, { type PortalNote, type PortalNotification } from '@/components/portal/PortalDashboard'
import NotPatient from '@/components/portal/NotPatient'
import { portalGoals } from '@/lib/goals/goals'
import { GOAL_SELECT, toGoal } from '@/lib/goals/load'
import type { PortalAccount, PortalClinic } from '@/lib/portal/account'
import { resolveCoachSettings } from '@/lib/coach/coachSettings'
import { closeOverdue } from '@/lib/session/closeOverdue'

export const dynamic = 'force-dynamic'
export const fetchCache = 'force-no-store'

export default async function PortalPage() {
  const me = await portalPatient()
  if (!me) {
    const user = await signedInUser()
    return <NotPatient email={user?.email ?? null} />
  }
  const db = getServiceClient()
  const pid = me.patient.id

  const [sessionsQ, resultsQ, notesQ, notesNotifQ, clinicQ, goalsQ, meQ, careQ] = await Promise.all([
    db.from('sessions')
      .select('id, title, objective, status, created_at, scheduled_date, estimated_duration_mins, progress, pause_reason, repeats_allowed, repeat_limit, session_blocks(sequence_order, session_block_exercises(sequence_order, exercise_templates(display_name)))')
      .eq('patient_id', pid).is('capture_subject_id', null)
      .order('created_at', { ascending: false }).limit(100),
    db.from('session_results')
      .select('id, prescription_id, started_at, completed_at, duration_ms, mobility_score, summary_patient, patient_feedback, repeat_round, exercise_results(template_id, sequence_order, reps_prescribed, reps_successful, avg_metric_degrees, target_metric_degrees)')
      .eq('patient_id', pid).order('started_at', { ascending: false }).limit(200),
    db.from('patient_notes').select('id, body, author_name, created_at').eq('patient_id', pid).order('created_at', { ascending: false }).limit(100),
    db.from('patient_notifications').select('id, kind, title, body, session_id, created_at, read_at').eq('patient_id', pid).order('created_at', { ascending: false }).limit(40),
    db.from('clinics').select('name, timezone, phone, email, website, address, city, region, postal_code').eq('id', me.patient.clinic_id).maybeSingle(),
    db.from('patient_goals').select(GOAL_SELECT).eq('patient_id', pid).neq('status', 'archived').order('created_at'),
    // v0.106.0: Account (their own contact details) and who their physio is.
    db.from('patients').select('phone, email, portal_activated_at').eq('id', pid).maybeSingle(),
    db.from('patient_physios').select('physio_id, is_primary').eq('patient_id', pid).order('is_primary', { ascending: false }).limit(1),
  ])

  const sessions: SessionRow[] = ((sessionsQ.data ?? []) as any[]).map((s) => {
    const names: string[] = []
    for (const b of [...(s.session_blocks ?? [])].sort((a: any, b: any) => a.sequence_order - b.sequence_order))
      for (const e of [...(b.session_block_exercises ?? [])].sort((a: any, b: any) => a.sequence_order - b.sequence_order))
        if (e.exercise_templates?.display_name) names.push(e.exercise_templates.display_name)
    return {
      id: s.id, title: s.title, objective: s.objective, status: s.status, created_at: s.created_at,
      scheduled_date: s.scheduled_date, estimated_duration_mins: s.estimated_duration_mins,
      progress: s.progress, pause_reason: s.pause_reason, exercises: names,
      repeats_allowed: s.repeats_allowed, repeat_limit: s.repeat_limit,
    }
  })

  // v0.137.0: protocols started but not finished within the clinic's days close themselves (lib/session/closeOverdue.ts).
  {
    const { data: cs } = await db.from('coach_settings').select('settings').eq('clinic_id', me.patient.clinic_id).maybeSingle()
    await closeOverdue(db, sessions, resolveCoachSettings((cs as { settings?: unknown } | null)?.settings ?? null).closeUnfinishedDays)
  }

  const rawResults = (resultsQ.data ?? []) as any[]
  const templateIds = new Set<string>()
  for (const r of rawResults) for (const e of r.exercise_results ?? []) if (e.template_id) templateIds.add(e.template_id)
  const tmpl = new Map<string, { slug: string; name: string }>()
  if (templateIds.size) {
    const { data } = await db.from('exercise_templates').select('id, slug, display_name').in('id', Array.from(templateIds))
    for (const t of data ?? []) tmpl.set(t.id, { slug: t.slug, name: t.display_name ?? t.slug })
  }
  const results: ResultRow[] = rawResults.map((r) => ({
    id: r.id, prescription_id: r.prescription_id, started_at: r.started_at, completed_at: r.completed_at,
    duration_ms: r.duration_ms, mobility_score: r.mobility_score, summary_patient: r.summary_patient,
    patient_feedback: r.patient_feedback, repeat_round: r.repeat_round ?? null,
    exercises: [...(r.exercise_results ?? [])].sort((a: any, b: any) => (a.sequence_order ?? 0) - (b.sequence_order ?? 0)).map((e: any) => ({
      slug: tmpl.get(e.template_id)?.slug ?? '',
      name: tmpl.get(e.template_id)?.name ?? 'Exercise',
      reps_prescribed: e.reps_prescribed, reps_successful: e.reps_successful,
      avg_metric_degrees: e.avg_metric_degrees, target_metric_degrees: e.target_metric_degrees,
    })),
  }))

  const physioId = (careQ.data as any[] | null)?.[0]?.physio_id as string | undefined
  const physio = physioId ? (await db.from('profiles').select('full_name').eq('id', physioId).maybeSingle()).data?.full_name ?? null : null
  const c = clinicQ.data as any
  const clinic: PortalClinic | null = c ? {
    name: c.name ?? null, phone: c.phone ?? null, email: c.email ?? null, website: c.website ?? null,
    address: c.address ?? null, city: c.city ?? null, region: c.region ?? null, postal_code: c.postal_code ?? null,
  } : null
  const account: PortalAccount = {
    fullName: me.patient.full_name ?? me.patient.first_name ?? '',
    email: (meQ.data as any)?.email ?? me.patient.email ?? null,
    phone: (meQ.data as any)?.phone ?? null,
    physio, joinedAt: (meQ.data as any)?.portal_activated_at ?? null, clinic,
  }

  const view = buildPortal(sessions, results, new Date(), (clinicQ.data as any)?.timezone ?? null)
  // v0.66.0: the physio's goals (progress in % and words, never degrees) and the trophies.
  const goals = portalGoals(((goalsQ.data ?? []) as any[]).map(toGoal), results.map((r) => ({
    at: r.started_at,
    exercises: r.exercises.map((e) => ({ slug: e.slug || null, avg: e.avg_metric_degrees, reps: e.reps_successful ?? 0 })),
  })))
  return (
    <PortalDashboard
      view={view}
      goals={goals}
      firstName={me.patient.first_name ?? (me.patient.full_name ?? '').split(' ')[0] ?? ''}
      clinicName={clinicQ.data?.name ?? null}
      notes={(notesQ.data ?? []) as PortalNote[]}
      notifications={(notesNotifQ.data ?? []) as PortalNotification[]}
      account={account}
    />
  )
}
