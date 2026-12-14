'use client'
// ============================================================
// components/portal/PortalDashboard.tsx — the patient portal (v0.60.0)
// ============================================================
// A side menu (v0.106.0; a drawer under ☰ on narrow screens, the section in the URL hash): Home (sessions waiting,
// this week, the latest), Progress (check-ins, streak, reach of the physio's target per exercise over time), History
// (every finished session with Leena's words for the patient), Notes (from the physio), then Account and Billing
// (components/portal/AccountPages.tsx), Sign out and the app's version. A bell lists notifications (a new protocol,
// a new note). Everything comes from app/portal/page.tsx, already filtered to this patient. No degrees.
// ============================================================

import { AccountPage, BillingPage } from '@/components/portal/AccountPages'
import { versionLabel } from '@/lib/app/version'
import type { PortalAccount } from '@/lib/portal/account'
import { useEffect, useState } from 'react'
import { BrandLogo } from '@/components/brand/brand'
import { getSupabaseClient } from '@/lib/supabase/client'
import { greetingLine, type ExerciseProgress, type PortalView } from '@/lib/portal/portal'
import { Card, P } from '@/components/portal/ui'
import type { PortalGoal, Trophy } from '@/lib/goals/goals'

export type PortalGoals = { active: PortalGoal[]; trophies: Trophy[] }

export type PortalNote = { id: string; body: string; author_name: string | null; created_at: string }
export type PortalNotification = { id: string; kind: string; title: string; body: string | null; session_id: string | null; created_at: string; read_at: string | null }

type Tab = 'home' | 'progress' | 'history' | 'notes' | 'account' | 'billing'
const TABS: Tab[] = ['home', 'progress', 'history', 'notes', 'account', 'billing']

const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })
const dayShort = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
const ago = (iso: string) => {
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000)
  if (m < 60) return m <= 1 ? 'just now' : `${m} min ago`
  const h = Math.round(m / 60)
  if (h < 24) return `${h} h ago`
  const d = Math.round(h / 24)
  return d === 1 ? 'yesterday' : `${d} days ago`
}
const startUrl = (id: string) => `/session?prescription=${encodeURIComponent(id)}`
const feelWord = (f: string | null) => (f === 'great' ? '🙌 Felt good' : f === 'hard' ? '😮‍💨 Felt hard' : f === 'okay' ? '😐 Okay' : null)

export default function PortalDashboard({ view, goals, firstName, clinicName, notes, notifications, account }: {
  view: PortalView; goals: PortalGoals; firstName: string; clinicName: string | null; notes: PortalNote[]; notifications: PortalNotification[]
  account: PortalAccount
}) {
  const [tab, setTab] = useState<Tab>('home')
  const [menu, setMenu] = useState(false)
  useEffect(() => {
    const h = window.location.hash.slice(1) as Tab
    if (TABS.includes(h)) setTab(h)
  }, [])
  // v0.64.0: the History card that is open; `?session=<result id>` opens one (from a link or, later, a notification).
  const [openRun, setOpenRun] = useState<string | null>(view.done[0]?.id ?? null)
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get('session')
    if (id && view.done.some((d) => d.id === id)) { setOpenRun(id); setTab('history') }
  }, [view.done])
  const showRun = (id: string) => { setOpenRun(id); setTab('history'); window.scrollTo(0, 0) }
  const [bell, setBell] = useState(false)
  const [notifs, setNotifs] = useState(notifications)
  const unread = notifs.filter((n) => !n.read_at).length
  const unreadNotes = notifs.filter((n) => n.kind === 'note' && !n.read_at).length

  const markAll = async () => {
    setNotifs((ns) => ns.map((n) => (n.read_at ? n : { ...n, read_at: new Date().toISOString() })))
    await fetch('/api/portal/read', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ all: true }) }).catch(() => {})
  }
  const openNotif = async (n: PortalNotification) => {
    if (!n.read_at) {
      setNotifs((ns) => ns.map((x) => (x.id === n.id ? { ...x, read_at: new Date().toISOString() } : x)))
      fetch('/api/portal/read', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids: [n.id] }) }).catch(() => {})
    }
    setBell(false)
    go(n.kind === 'note' ? 'notes' : n.kind === 'goal_set' || n.kind === 'goal_achieved' ? 'progress' : 'home')
  }
  const go = (t: Tab) => {
    setTab(t); setMenu(false)
    if (window.location.hash.slice(1) !== t) history.replaceState(null, '', t === 'home' ? window.location.pathname + window.location.search : `#${t}`)
    window.scrollTo(0, 0)
    if (t !== 'notes') return
    const ids = notifs.filter((n) => n.kind === 'note' && !n.read_at).map((n) => n.id)
    if (!ids.length) return
    setNotifs((ns) => ns.map((n) => (ids.includes(n.id) ? { ...n, read_at: new Date().toISOString() } : n)))
    fetch('/api/portal/read', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids }) }).catch(() => {})
  }
  const signOut = async () => { await getSupabaseClient().auth.signOut(); window.location.href = '/portal/login' }

  const tabs: { id: Tab; label: string; icon: string; badge?: number }[] = [
    { id: 'home', label: 'Home', icon: '🏠', badge: view.waiting.length || undefined },
    { id: 'progress', label: 'Progress', icon: '📈' },
    { id: 'history', label: 'History', icon: '🗓️' },
    { id: 'notes', label: 'Notes', icon: '📝', badge: unreadNotes || undefined },
  ]
  const mine: { id: Tab; label: string; icon: string }[] = [
    { id: 'account', label: 'Account', icon: '👤' },
    { id: 'billing', label: 'Billing', icon: '💳' },
  ]
  const item = (t: { id: Tab; label: string; icon: string; badge?: number }) => (
    <button key={t.id} onClick={() => go(t.id)} aria-current={tab === t.id ? 'page' : undefined} className="pt-item" style={{
      display: 'flex', alignItems: 'center', gap: 12, width: '100%', textAlign: 'left', padding: '12px 14px', borderRadius: 12, border: 'none',
      background: tab === t.id ? P.violetDim : 'transparent', color: tab === t.id ? P.violet : P.ink2, cursor: 'pointer',
      fontSize: 16, fontWeight: tab === t.id ? 700 : 500, fontFamily: 'inherit',
    }}>
      <span style={{ fontSize: 19, width: 24, textAlign: 'center' }}>{t.icon}</span>
      <span style={{ flex: 1 }}>{t.label}</span>
      {t.badge ? <span style={{ background: tab === t.id ? P.violet : P.ink4, color: P.white, borderRadius: 10, padding: '1px 8px', fontSize: 12, fontWeight: 700 }}>{t.badge}</span> : null}
    </button>
  )

  return (
    <div style={{ minHeight: '100dvh', background: P.off, fontFamily: P.fontBody, color: P.ink }}>
      <style>{`
        .pt-aside { position: fixed; top: 67px; bottom: 0; left: 0; width: 240px; background: ${P.white}; border-right: 1px solid ${P.border};
          padding: 14px 12px; box-sizing: border-box; display: flex; flex-direction: column; gap: 2px; overflow-y: auto; z-index: 15; }
        .pt-main { margin-left: 240px; }
        .pt-burger, .pt-shade { display: none; }
        .pt-item:hover { background: ${P.violetDim} !important; }
        @media (max-width: 900px) {
          .pt-burger { display: block; }
          .pt-main { margin-left: 0; }
          .pt-aside { transform: translateX(-105%); transition: transform .2s ease; width: min(280px, 85vw); box-shadow: 0 12px 40px rgba(15,17,23,.18); z-index: 30; }
          .pt-aside.open { transform: none; }
          .pt-shade.open { display: block; position: fixed; inset: 67px 0 0 0; background: rgba(15,17,23,.25); z-index: 25; }
        }
      `}</style>
      <header style={{ background: P.white, borderBottom: `1px solid ${P.border}`, position: 'sticky', top: 0, zIndex: 20 }}>
        <div style={{ padding: '12px 16px', display: 'flex', alignItems: 'center', gap: 12 }}>
          <button className="pt-burger" aria-label="Menu" aria-expanded={menu} onClick={() => setMenu((m) => !m)}
            style={{ width: 42, height: 42, borderRadius: 12, border: `1px solid ${P.border}`, background: P.white, cursor: 'pointer', fontSize: 20, padding: 0, flexShrink: 0, color: P.ink }}>☰</button>
          <BrandLogo size={30} href="/portal" />
          {clinicName && <span style={{ color: P.ink3, fontSize: 14, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>· {clinicName}</span>}
          <div style={{ flex: 1 }} />
          <div style={{ position: 'relative' }}>
            <button aria-label={`Notifications${unread ? `, ${unread} new` : ''}`} onClick={() => setBell((b) => !b)}
              style={{ position: 'relative', width: 42, height: 42, borderRadius: 12, border: `1px solid ${P.border}`, background: P.white, cursor: 'pointer', fontSize: 19, padding: 0 }}>
              🔔
              {unread > 0 && <span style={{ position: 'absolute', top: -5, right: -5, minWidth: 20, height: 20, borderRadius: 10, background: P.red, color: P.white, fontSize: 12, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '0 5px' }}>{unread}</span>}
            </button>
            {bell && (
              <div style={{ position: 'absolute', right: 0, top: 50, width: 'min(360px, calc(100vw - 32px))', background: P.white, border: `1px solid ${P.border}`, borderRadius: 14, boxShadow: '0 12px 40px rgba(15,17,23,.14)', overflow: 'hidden' }}>
                <div style={{ display: 'flex', alignItems: 'center', padding: '12px 14px', borderBottom: `1px solid ${P.border}` }}>
                  <strong style={{ flex: 1 }}>Notifications</strong>
                  {unread > 0 && <button onClick={markAll} style={{ border: 'none', background: 'none', color: P.violet, fontWeight: 600, cursor: 'pointer', fontSize: 14 }}>Mark all read</button>}
                </div>
                <div style={{ maxHeight: 380, overflowY: 'auto' }}>
                  {notifs.length === 0 && <div style={{ padding: 18, color: P.ink3, fontSize: 14 }}>Nothing yet. When your physio sends new exercises or a note, it shows here.</div>}
                  {notifs.map((n) => (
                    <button key={n.id} onClick={() => openNotif(n)} style={{ display: 'flex', gap: 10, width: '100%', textAlign: 'left', padding: '12px 14px', border: 'none', borderBottom: `1px solid ${P.border}`, background: n.read_at ? P.white : P.violetDim, cursor: 'pointer' }}>
                      <span style={{ fontSize: 20 }}>{n.kind === 'note' ? '📝' : n.kind === 'portal_welcome' ? '👋' : n.kind === 'goal_achieved' ? '🏆' : n.kind === 'goal_set' ? '🎯' : '🏋️'}</span>
                      <span style={{ flex: 1, minWidth: 0 }}>
                        <span style={{ display: 'block', fontWeight: n.read_at ? 500 : 700, fontSize: 14, color: P.ink }}>{n.title}</span>
                        {n.body && <span style={{ display: 'block', fontSize: 13, color: P.ink3, marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{n.body}</span>}
                        <span style={{ display: 'block', fontSize: 12, color: P.ink4, marginTop: 3 }}>{ago(n.created_at)}</span>
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </header>

      <div className={`pt-shade${menu ? ' open' : ''}`} onClick={() => setMenu(false)} />
      <aside className={`pt-aside${menu ? ' open' : ''}`} aria-label="Menu">
        {tabs.map(item)}
        <div style={{ height: 1, background: P.border, margin: '10px 6px' }} />
        {mine.map(item)}
        <div style={{ flex: 1, minHeight: 16 }} />
        <button onClick={signOut} className="pt-item" style={{ display: 'flex', alignItems: 'center', gap: 12, width: '100%', textAlign: 'left', padding: '12px 14px', borderRadius: 12, border: 'none', background: 'transparent', color: P.ink2, cursor: 'pointer', fontSize: 16, fontFamily: 'inherit' }}>
          <span style={{ fontSize: 19, width: 24, textAlign: 'center' }}>↩︎</span><span>Sign out</span>
        </button>
        <div style={{ fontSize: 12, color: P.ink4, padding: '8px 14px 2px' }}>{versionLabel()}</div>
      </aside>

      <div className="pt-main"><div style={{ maxWidth: 960, margin: '0 auto', padding: '20px 16px 48px' }}>
        {tab === 'home' && <Home view={view} goals={goals} firstName={firstName} notes={notes} goNotes={() => go('notes')} goProgress={() => go('progress')} showRun={showRun} />}
        {tab === 'progress' && <Progress view={view} goals={goals} />}
        {tab === 'history' && <History view={view} open={openRun} setOpen={setOpenRun} />}
        {tab === 'notes' && <Notes notes={notes} />}
        {tab === 'account' && <AccountPage account={account} onSignOut={signOut} />}
        {tab === 'billing' && <BillingPage account={account} />}
      </div></div>
    </div>
  )
}

// ─── Home ────────────────────────────────────────────────────────────────────

function Home({ view, goals, firstName, notes, goNotes, goProgress, showRun }: { view: PortalView; goals: PortalGoals; firstName: string; notes: PortalNote[]; goNotes: () => void; goProgress: () => void; showRun: (id: string) => void }) {
  const last = view.done[0]
  const lastRunOf = (sessionId: string) => view.done.find((d) => d.sessionId === sessionId)
  return (
    <div style={{ display: 'grid', gap: 18 }}>
      <div>
        <h1 style={{ fontFamily: P.fontHead, fontSize: 'clamp(24px, 4vw, 32px)', margin: '4px 0 6px' }}>{greetingLine(view, firstName)}</h1>
        <p style={{ color: P.ink3, margin: 0, fontSize: 16 }}>
          {view.waiting.length ? `You have ${view.waiting.length} session${view.waiting.length === 1 ? '' : 's'} waiting.` : 'No sessions waiting right now. Your physio will send the next one.'}
        </p>
      </div>

      <NewTrophy trophies={goals.trophies} onOpen={goProgress} />

      <Stats view={view} />

      {goals.active.length > 0 && (
        <section>
          <SectionTitle>Your goals</SectionTitle>
          <GoalList goals={goals.active} />
          <button onClick={goProgress} style={{ marginTop: 10, border: 'none', background: 'none', color: P.violet, fontWeight: 600, cursor: 'pointer', padding: 0, fontSize: 14 }}>
            {goals.trophies.length ? `Your trophies (${goals.trophies.length}) →` : 'See your progress →'}
          </button>
        </section>
      )}

      <section>
        <SectionTitle>Waiting for you</SectionTitle>
        {view.waiting.length === 0 && <Card><span style={{ color: P.ink3 }}>All caught up. 🎉</span></Card>}
        <div style={{ display: 'grid', gap: 12 }}>
          {view.waiting.map((w, i) => (
            <Card key={w.id} style={{ display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap', borderColor: i === 0 ? 'rgba(108,99,255,.35)' : P.border }}>
              <div style={{ flex: '1 1 260px', minWidth: 0 }}>
                <div style={{ fontSize: 13, fontWeight: 700, color: w.started ? P.amber : P.violet, textTransform: 'uppercase', letterSpacing: '.04em' }}>{w.label}</div>
                <div style={{ fontFamily: P.fontHead, fontSize: 20, fontWeight: 700, margin: '4px 0' }}>{w.title ?? 'Your session'}</div>
                <div style={{ color: P.ink3, fontSize: 14 }}>
                  {w.exercises.length ? `${w.exercises.length} exercise${w.exercises.length === 1 ? '' : 's'}` : ''}
                  {w.estimated_duration_mins ? ` · about ${w.estimated_duration_mins} min` : ''}
                  {` · sent ${dayShort(w.created_at)}`}
                </div>
                {w.exercises.length > 0 && <div style={{ color: P.ink2, fontSize: 14, marginTop: 8, lineHeight: 1.5 }}>{w.exercises.join(' · ')}</div>}
              </div>
              {(() => {
                const run = w.status !== 'pending' ? lastRunOf(w.id) : undefined
                return run ? <button onClick={() => showRun(run.id)} style={{ flex: '0 0 auto', border: `1px solid ${P.border}`, background: P.white, color: P.violet, fontWeight: 700, fontSize: 15, padding: '12px 16px', borderRadius: 12, cursor: 'pointer' }}>How it went</button> : null
              })()}
              <a href={startUrl(w.id)} style={{ flex: '0 0 auto', textDecoration: 'none', background: P.grad, color: P.white, fontWeight: 700, fontSize: 16, padding: '13px 22px', borderRadius: 12, boxShadow: P.glow }}>
                {w.started ? 'Continue ▶' : w.again ? 'Start again ▶' : 'Start ▶'}
              </a>
            </Card>
          ))}
        </div>
        {view.waiting.length > 0 && <p style={{ color: P.ink3, fontSize: 13, margin: '10px 2px 0' }}>Use a laptop or tablet with a camera, with room to move. Leena, your coach, will guide you.</p>}
      </section>

      {/* v0.95.0: finished sessions the physio lets them do again (an extra round, marked for the physio). */}
      {(view.repeatable ?? []).length > 0 && (
        <section>
          <SectionTitle>Want to go again?</SectionTitle>
          <div style={{ display: 'grid', gap: 12 }}>
            {view.repeatable.map((r) => (
              <Card key={r.id} style={{ display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap' }}>
                <div style={{ flex: '1 1 260px', minWidth: 0 }}>
                  <div style={{ fontSize: 13, fontWeight: 700, color: P.green, textTransform: 'uppercase', letterSpacing: '.04em' }}>🔁 Extra round</div>
                  <div style={{ fontFamily: P.fontHead, fontSize: 20, fontWeight: 700, margin: '4px 0' }}>{r.title}</div>
                  <div style={{ color: P.ink3, fontSize: 14 }}>{r.label}{r.minutes ? ` · about ${r.minutes} min` : ''}</div>
                </div>
                <a href={startUrl(r.id)} style={{ flex: '0 0 auto', textDecoration: 'none', border: `1px solid ${P.border}`, background: P.white, color: P.violet, fontWeight: 700, fontSize: 16, padding: '12px 20px', borderRadius: 12 }}>
                  Do it again ▶
                </a>
              </Card>
            ))}
          </div>
          <p style={{ color: P.ink3, fontSize: 13, margin: '10px 2px 0' }}>Only if you feel up to it: go gently, and stop if anything hurts.</p>
        </section>
      )}

      <div style={{ display: 'grid', gap: 18, gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))' }}>
        <section>
          <SectionTitle>Last session</SectionTitle>
          {last ? (
            <Card>
              <div style={{ fontWeight: 700, fontSize: 17 }}>{last.title}</div>
              <div style={{ color: P.ink3, fontSize: 14, margin: '4px 0 10px' }}>{day(last.at)}{last.minutes ? ` · ${last.minutes} min` : ''} · {last.reps} reps{feelWord(last.feedback) ? ` · ${feelWord(last.feedback)}` : ''}</div>
              {last.summary && <LeenaSays s={last.summary} />}
              <button onClick={() => showRun(last.id)} style={{ marginTop: 12, border: 'none', background: 'none', color: P.violet, fontWeight: 600, cursor: 'pointer', padding: 0, fontSize: 14 }}>See this session →</button>
            </Card>
          ) : <Card><span style={{ color: P.ink3 }}>Your finished sessions will show here.</span></Card>}
        </section>
        <section>
          <SectionTitle>From your physio</SectionTitle>
          {notes[0] ? (
            <Card>
              <NoteBody note={notes[0]} clamp />
              <button onClick={goNotes} style={{ marginTop: 12, border: 'none', background: 'none', color: P.violet, fontWeight: 600, cursor: 'pointer', padding: 0, fontSize: 14 }}>All notes →</button>
            </Card>
          ) : <Card><span style={{ color: P.ink3 }}>No notes yet.</span></Card>}
        </section>
      </div>
    </div>
  )
}

function Stats({ view }: { view: PortalView }) {
  const items = [
    { label: 'Check-ins', value: String(view.checkIns), sub: 'sessions done' },
    { label: 'Streak', value: view.streak ? `${view.streak} 🔥` : '0', sub: view.streak === 1 ? 'day' : 'days in a row' },
    { label: 'This week', value: String(view.thisWeek), sub: 'in the last 7 days' },
    { label: 'Reps', value: String(view.repsTotal), sub: view.minutesTotal ? `${view.minutesTotal} min moving` : 'counted' },
  ]
  return (
    <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))' }}>
      {items.map((s) => (
        <Card key={s.label} style={{ padding: 16 }}>
          <div style={{ fontSize: 13, color: P.ink3, fontWeight: 600 }}>{s.label}</div>
          <div style={{ fontFamily: P.fontHead, fontSize: 30, fontWeight: 800, margin: '2px 0', color: P.ink }}>{s.value}</div>
          <div style={{ fontSize: 13, color: P.ink3 }}>{s.sub}</div>
        </Card>
      ))}
    </div>
  )
}

// ─── Progress ────────────────────────────────────────────────────────────────

function Progress({ view, goals }: { view: PortalView; goals: PortalGoals }) {
  return (
    <div style={{ display: 'grid', gap: 18 }}>
      <div>
        <h1 style={{ fontFamily: P.fontHead, fontSize: 28, margin: '4px 0 6px' }}>Your progress</h1>
        <p style={{ color: P.ink3, margin: 0, fontSize: 15, lineHeight: 1.5 }}>Your goals, your trophies, and how far you reached in each exercise as a share of the target your physio set (100% = right on target), session by session.</p>
      </div>
      {goals.active.length > 0 && <section><SectionTitle>Your goals</SectionTitle><GoalList goals={goals.active} /></section>}
      <TrophyShelf trophies={goals.trophies} hasGoals={goals.active.length > 0} />
      <Stats view={view} />
      <CheckInCalendar view={view} />
      {view.progress.length === 0 && <Card><span style={{ color: P.ink3 }}>Finish a session and your progress starts here.</span></Card>}
      <div style={{ display: 'grid', gap: 14, gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))' }}>
        {view.progress.map((p) => <ExerciseCard key={p.slug} p={p} />)}
      </div>
    </div>
  )
}

/** The last 5 weeks, a square per day, filled on days with a session. */
function CheckInCalendar({ view }: { view: PortalView }) {
  const days = new Map<string, number>()
  for (const d of view.done) { const k = new Date(d.at).toDateString(); days.set(k, (days.get(k) ?? 0) + 1) }
  const today = new Date(); today.setHours(0, 0, 0, 0)
  const start = new Date(today); start.setDate(start.getDate() - 34 - ((today.getDay() + 6) % 7) + 6)
  while ((start.getDay() + 6) % 7 !== 0) start.setDate(start.getDate() - 1)
  const cells: { d: Date; n: number }[] = []
  for (const d = new Date(start); d <= today; d.setDate(d.getDate() + 1)) cells.push({ d: new Date(d), n: days.get(d.toDateString()) ?? 0 })
  return (
    <Card>
      <div style={{ fontWeight: 700, marginBottom: 12 }}>Check-ins, last 5 weeks</div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 36px))', gap: 6 }}>
        {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((l, i) => <div key={i} style={{ fontSize: 12, color: P.ink4, textAlign: 'center' }}>{l}</div>)}
        {cells.map(({ d, n }) => (
          <div key={d.toISOString()} title={`${day(d.toISOString())}: ${n ? `${n} session${n === 1 ? '' : 's'}` : 'no session'}`}
            style={{ aspectRatio: '1', borderRadius: 8, background: n ? P.violet : P.off, border: `1px solid ${n ? P.violet : P.border}`, color: n ? P.white : P.ink4, fontSize: 11, display: 'flex', alignItems: 'center', justifyContent: 'center', outline: d.getTime() === today.getTime() ? `2px solid ${P.teal}` : 'none', outlineOffset: 1 }}>
            {d.getDate()}
          </div>
        ))}
      </div>
    </Card>
  )
}

function ExerciseCard({ p }: { p: ExerciseProgress }) {
  const last = p.points[p.points.length - 1]
  return (
    <Card>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
        <div style={{ fontWeight: 700, fontSize: 17, flex: 1 }}>{p.name}</div>
        <div style={{ fontSize: 13, color: P.ink3 }}>{p.times}×</div>
      </div>
      <div style={{ display: 'flex', gap: 18, margin: '8px 0 6px', flexWrap: 'wrap' }}>
        <Mini label="Latest" value={p.lastReach !== null ? `${p.lastReach}%` : '–'} />
        <Mini label="Best" value={p.bestReach !== null ? `${p.bestReach}%` : '–'} />
        <Mini label="Reps last time" value={last ? `${last.reps}/${last.planned}` : '–'} />
        {p.change !== null && <Mini label="Since first" value={`${p.change > 0 ? '+' : ''}${p.change}%`} tone={p.change > 0 ? P.green : P.ink2} />}
      </div>
      <ReachChart p={p} />
    </Card>
  )
}

function Mini({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return <div><div style={{ fontSize: 12, color: P.ink3 }}>{label}</div><div style={{ fontSize: 18, fontWeight: 700, color: tone ?? P.ink }}>{value}</div></div>
}

/** One series: reach % per session, with the 100% target as a dashed line. Hover a point for its value. */
function ReachChart({ p }: { p: ExerciseProgress }) {
  const pts = p.points.filter((x) => x.reach !== null) as { at: string; reach: number; reps: number; planned: number }[]
  const [hover, setHover] = useState<number | null>(null)
  if (pts.length === 0) return <div style={{ color: P.ink3, fontSize: 13, marginTop: 8 }}>Counted by reps for this exercise.</div>
  const W = 300, H = 120, L = 34, R = 10, T = 10, B = 22
  const max = Math.max(120, ...pts.map((x) => x.reach))
  const x = (i: number) => (pts.length === 1 ? (L + W - R) / 2 : L + (i * (W - L - R)) / (pts.length - 1))
  const y = (v: number) => T + (1 - v / max) * (H - T - B)
  const path = pts.map((q, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(q.reach).toFixed(1)}`).join(' ')
  const h = hover !== null ? pts[hover] : null
  return (
    <div style={{ position: 'relative' }}>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={`${p.name}: reach of target per session, latest ${pts[pts.length - 1].reach}%`} style={{ display: 'block', overflow: 'visible' }}
        onMouseLeave={() => setHover(null)}>
        {[0, 50, 100].map((v) => (
          <g key={v}>
            <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke={P.border} strokeWidth={1} strokeDasharray={v === 100 ? '4 4' : undefined} />
            <text x={L - 6} y={y(v) + 4} fontSize={10} textAnchor="end" fill={P.ink3}>{v === 100 ? 'goal' : `${v}%`}</text>
          </g>
        ))}
        <text x={L} y={H - 6} fontSize={10} fill={P.ink3}>{dayShort(pts[0].at)}</text>
        {pts.length > 1 && <text x={W - R} y={H - 6} fontSize={10} textAnchor="end" fill={P.ink3}>{dayShort(pts[pts.length - 1].at)}</text>}
        <path d={path} fill="none" stroke={P.violet} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        {pts.map((q, i) => (
          <g key={i} onMouseEnter={() => setHover(i)} onTouchStart={() => setHover(i)}>
            <circle cx={x(i)} cy={y(q.reach)} r={12} fill="transparent" />
            <circle cx={x(i)} cy={y(q.reach)} r={hover === i ? 5.5 : 4} fill={P.violet} stroke={P.white} strokeWidth={2} />
          </g>
        ))}
        {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={T} y2={H - B} stroke={P.ink4} strokeWidth={1} />}
      </svg>
      {h && hover !== null && (
        <div style={{ position: 'absolute', left: `${(x(hover) / W) * 100}%`, top: 0, transform: `translateX(${hover > pts.length / 2 ? '-105%' : '5%'})`, background: P.ink, color: P.white, borderRadius: 8, padding: '6px 9px', fontSize: 12, pointerEvents: 'none', whiteSpace: 'nowrap' }}>
          {day(h.at)}<br /><strong>{h.reach}%</strong> of goal · {h.reps}/{h.planned} reps
        </div>
      )}
    </div>
  )
}

// ─── Goals and trophies (v0.66.0) ────────────────────────────────────────────

const GOAL_ICON: Record<string, string> = { movement: '💪', consistency: '📅', personal: '⭐' }

function GoalList({ goals }: { goals: PortalGoal[] }) {
  return (
    <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))' }}>
      {goals.map((g) => {
        const pct = Math.max(0, Math.min(100, g.progress.pct))
        const done = g.progress.reached
        return (
          <Card key={g.id} style={{ padding: 18 }}>
            <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
              <span aria-hidden style={{ fontSize: 22, lineHeight: 1.2 }}>{GOAL_ICON[g.kind] ?? '🎯'}</span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 700, fontSize: 17, lineHeight: 1.35 }}>{g.title}</div>
                {g.why && <div style={{ color: P.ink3, fontSize: 14, marginTop: 3, lineHeight: 1.45 }}>{g.why}</div>}
              </div>
            </div>
            <div role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={`${g.title}: ${g.progress.words}`}
              style={{ height: 12, borderRadius: 6, background: P.off, border: `1px solid ${P.border}`, overflow: 'hidden', margin: '14px 0 8px' }}>
              <div style={{ width: `${pct}%`, height: '100%', background: done ? P.green : P.grad, borderRadius: 6, transition: 'width .6s ease' }} />
            </div>
            <div style={{ display: 'flex', gap: 8, fontSize: 14, alignItems: 'baseline' }}>
              <span style={{ flex: 1, color: done ? P.green : P.ink2, fontWeight: 600 }}>{g.progress.words}</span>
              {g.due && <span style={{ color: P.ink4, fontSize: 13 }}>by {dayShort(g.due)}</span>}
            </div>
          </Card>
        )
      })}
    </div>
  )
}

const isNew = (t: Trophy) => Date.now() - Date.parse(t.at) < 7 * 24 * 3600 * 1000

/** A banner on Home for a goal reached in the last week. */
function NewTrophy({ trophies, onOpen }: { trophies: Trophy[]; onOpen: () => void }) {
  const fresh = trophies.filter(isNew)
  if (!fresh.length) return null
  return (
    <button onClick={onOpen} style={{ display: 'flex', gap: 14, alignItems: 'center', textAlign: 'left', width: '100%', padding: '16px 18px', borderRadius: 16, cursor: 'pointer', fontFamily: 'inherit',
      border: '1px solid rgba(217,119,6,.35)', background: 'linear-gradient(135deg, rgba(250,204,21,.18), rgba(217,119,6,.08))' }}>
      <span aria-hidden style={{ fontSize: 40, lineHeight: 1 }}>🏆</span>
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ display: 'block', fontSize: 13, fontWeight: 800, color: P.amber, textTransform: 'uppercase', letterSpacing: '.05em' }}>{fresh.length === 1 ? 'New trophy' : `${fresh.length} new trophies`}</span>
        <span style={{ display: 'block', fontFamily: P.fontHead, fontSize: 19, fontWeight: 700, color: P.ink, marginTop: 2 }}>{fresh[0].title}</span>
        <span style={{ display: 'block', fontSize: 14, color: P.ink3, marginTop: 2 }}>Goal achieved {dayShort(fresh[0].at)}. Well done!</span>
      </span>
    </button>
  )
}

function TrophyShelf({ trophies, hasGoals }: { trophies: Trophy[]; hasGoals: boolean }) {
  if (!trophies.length && !hasGoals) return null
  return (
    <section>
      <SectionTitle>Your trophies</SectionTitle>
      <Card style={{ background: 'linear-gradient(180deg, #fff, #FFFBEB)' }}>
        {trophies.length === 0 ? (
          <div style={{ display: 'flex', gap: 12, alignItems: 'center', color: P.ink3, fontSize: 15 }}>
            <span aria-hidden style={{ fontSize: 34, filter: 'grayscale(1)', opacity: 0.4 }}>🏆</span>
            Reach a goal and its trophy goes here.
          </div>
        ) : (
          <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))' }}>
            {trophies.map((t) => (
              <div key={t.id} style={{ textAlign: 'center', padding: '14px 10px', borderRadius: 14, background: P.white, border: `1px solid ${isNew(t) ? 'rgba(217,119,6,.45)' : P.border}`, position: 'relative' }}>
                {isNew(t) && <span style={{ position: 'absolute', top: 8, right: 8, fontSize: 11, fontWeight: 800, color: P.white, background: P.amber, borderRadius: 8, padding: '1px 6px' }}>NEW</span>}
                <div aria-hidden style={{ fontSize: 40, lineHeight: 1 }}>🏆</div>
                <div style={{ fontWeight: 700, fontSize: 14, marginTop: 8, lineHeight: 1.35, color: P.ink }}>{t.title}</div>
                <div style={{ fontSize: 12, color: P.ink3, marginTop: 4 }}>{dayShort(t.at)}</div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </section>
  )
}

// ─── History ─────────────────────────────────────────────────────────────────

function History({ view, open, setOpen }: { view: PortalView; open: string | null; setOpen: (id: string | null) => void }) {
  return (
    <div style={{ display: 'grid', gap: 14 }}>
      <h1 style={{ fontFamily: P.fontHead, fontSize: 28, margin: '4px 0 0' }}>Your sessions</h1>
      {view.done.length === 0 && <Card><span style={{ color: P.ink3 }}>Nothing finished yet. Your first session is on the Home tab.</span></Card>}
      {view.done.map((d) => (
        <Card key={d.id} style={{ padding: 0, overflow: 'hidden' }}>
          <button onClick={() => setOpen(open === d.id ? null : d.id)} style={{ display: 'flex', width: '100%', gap: 12, alignItems: 'center', padding: 18, border: 'none', background: 'none', cursor: 'pointer', textAlign: 'left' }}>
            {/* v0.62.2: a tick only for a session done in full; finished early is amber and says so. */}
            <span aria-hidden style={{ width: 40, height: 40, borderRadius: 12, background: d.ended === 'complete' ? P.greenDim : 'rgba(245,158,11,.14)', color: d.ended === 'complete' ? P.green : P.amber, display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 800, flexShrink: 0 }}>{d.ended === 'complete' ? '✓' : '!'}</span>
            <span style={{ flex: 1, minWidth: 0 }}>
              <span style={{ display: 'block', fontWeight: 700, fontSize: 16, color: P.ink }}>{d.title}</span>
              <span style={{ display: 'block', fontSize: 13, fontWeight: 700, marginTop: 2, color: d.ended === 'complete' ? P.green : P.amber }}>{d.status}</span>
              <span style={{ display: 'block', color: P.ink3, fontSize: 14, marginTop: 2 }}>{day(d.at)}{d.minutes ? ` · ${d.minutes} min` : ''} · {d.reps}{d.repsPlanned ? `/${d.repsPlanned}` : ''} reps{feelWord(d.feedback) ? ` · ${feelWord(d.feedback)}` : ''}</span>
            </span>
            <span style={{ color: P.ink4, fontSize: 18 }}>{open === d.id ? '▴' : '▾'}</span>
          </button>
          {open === d.id && (
            <div style={{ padding: '0 18px 18px', borderTop: `1px solid ${P.border}` }}>
              {d.ended !== 'complete' && <p style={{ color: P.ink2, fontSize: 15, lineHeight: 1.55, margin: '14px 0 4px' }}>
                {d.ended === 'closed' ? 'Your physio closed this session.' : d.reps === 0
                  ? 'This session was ended before any exercise was counted, so there is no score for it.'
                  : 'This session was ended before every exercise was done.'}
                {d.ended === 'early' ? ' You can carry on where you left off, or start it again, from the Home tab.' : ''}
              </p>}
              {d.score !== null && <p style={{ color: P.ink2, fontSize: 15, margin: '14px 0 0' }}>Session score: <strong>{d.score}/100</strong> <span style={{ color: P.ink3 }}>· how many of your reps counted</span></p>}
              {d.summary && <div style={{ margin: '14px 0' }}><LeenaSays s={d.summary} /></div>}
              <div style={{ display: 'grid', gap: 8, marginTop: d.summary ? 0 : 14 }}>
                {d.exercises.map((e, i) => (
                  <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 14 }}>
                    <span style={{ flex: 1, color: P.ink }}>{e.name}</span>
                    <span style={{ color: P.ink3 }}>{e.reps}/{e.planned} reps</span>
                    {e.reach !== null && <span style={{ minWidth: 84, textAlign: 'right', fontWeight: 600, color: e.reach >= 100 ? P.green : P.ink2 }}>{e.reach}% of goal</span>}
                  </div>
                ))}
                {d.notDone.map((n, i) => (
                  <div key={`n${i}`} style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 14 }}>
                    <span style={{ flex: 1, color: P.ink3 }}>{n}</span>
                    <span style={{ color: P.ink4 }}>not done</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </Card>
      ))}
    </div>
  )
}

/** v0.64.0: Leena's two lines for the patient: what went well, and one thing for next time. */
function LeenaSays({ s }: { s: { well: string; next: string } }) {
  return (
    <div style={{ display: 'grid', gap: 8 }}>
      <div style={{ background: P.greenDim, borderRadius: 12, padding: '10px 12px' }}>
        <div style={{ fontSize: 12, fontWeight: 700, color: P.green, textTransform: 'uppercase', letterSpacing: '.04em' }}>✓ What went well</div>
        <div style={{ fontSize: 15, color: P.ink, lineHeight: 1.5, marginTop: 2 }}>{s.well}</div>
      </div>
      <div style={{ background: P.violetDim, borderRadius: 12, padding: '10px 12px' }}>
        <div style={{ fontSize: 12, fontWeight: 700, color: P.violet, textTransform: 'uppercase', letterSpacing: '.04em' }}>→ For next time</div>
        <div style={{ fontSize: 15, color: P.ink, lineHeight: 1.5, marginTop: 2 }}>{s.next}</div>
      </div>
    </div>
  )
}

// ─── Notes ───────────────────────────────────────────────────────────────────

function Notes({ notes }: { notes: PortalNote[] }) {
  return (
    <div style={{ display: 'grid', gap: 14 }}>
      <h1 style={{ fontFamily: P.fontHead, fontSize: 28, margin: '4px 0 0' }}>Notes from your physio</h1>
      {notes.length === 0 && <Card><span style={{ color: P.ink3 }}>No notes yet. When your physio writes to you, it shows here.</span></Card>}
      {notes.map((n) => <Card key={n.id}><NoteBody note={n} /></Card>)}
    </div>
  )
}

function NoteBody({ note, clamp }: { note: PortalNote; clamp?: boolean }) {
  return (
    <div>
      <div style={{ fontSize: 13, color: P.ink3, marginBottom: 8 }}>📝 {note.author_name || 'Your physio'} · {day(note.created_at)}</div>
      <div style={{ whiteSpace: 'pre-wrap', fontSize: 15, lineHeight: 1.6, color: P.ink2, ...(clamp ? { display: '-webkit-box', WebkitLineClamp: 5, WebkitBoxOrient: 'vertical' as const, overflow: 'hidden' } : {}) }}>{note.body}</div>
    </div>
  )
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return <h2 style={{ fontSize: 14, fontWeight: 700, color: P.ink3, textTransform: 'uppercase', letterSpacing: '.05em', margin: '0 0 10px' }}>{children}</h2>
}
