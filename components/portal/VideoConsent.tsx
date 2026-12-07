'use client'
// ============================================================
// components/portal/VideoConsent.tsx — the patient's own choice about video of their sessions (v0.69.0, step 4)
// ============================================================
// Shown when their clinic films sessions, or when they have already answered. They read the wording and agree
// (given in the portal), or turn it off (their videos are deleted). /api/portal/video-consent.
// ============================================================

import { useEffect, useState } from 'react'
import { Button, Card, P } from '@/components/portal/ui'

type State = { state: 'none' | 'active' | 'withdrawn'; since: string | null; text: string | null; clinicFilms: boolean }

export default function VideoConsent() {
  const [s, setS] = useState<State | null>(null)
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const load = () => fetch('/api/portal/video-consent', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then(setS).catch(() => {})
  useEffect(() => { load() }, [])
  if (!s || (!s.clinicFilms && s.state === 'none')) return null

  const act = async (action: 'give' | 'withdraw') => {
    setBusy(true); setMsg(null)
    const r = await fetch('/api/portal/video-consent', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action }) })
    const j = await r.json().catch(() => ({}))
    setBusy(false)
    if (!r.ok) { setMsg(j.error ?? 'Something went wrong.'); return }
    setMsg(action === 'give' ? 'Thank you. Your exercises will be filmed for your physio from your next session.' : `Turned off.${j.deleted ? ` ${j.deleted} video${j.deleted === 1 ? '' : 's'} deleted.` : ''}`)
    setOpen(false); load()
  }

  const on = s.state === 'active'
  return (
    <section style={{ marginTop: 18 }}>
      <Card>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'baseline', flexWrap: 'wrap' }}>
          <div style={{ fontWeight: 700, fontSize: 17 }}>🎥 Video of your sessions</div>
          <span style={{ fontSize: 14, fontWeight: 700, color: on ? P.green : P.ink3 }}>{on ? 'On' : 'Off'}</span>
        </div>
        <p style={{ color: P.ink3, fontSize: 15, lineHeight: 1.5, margin: '6px 0 12px' }}>
          {on
            ? 'A video of your exercises is saved for your physio to watch, so they can guide you better. Only the exercises, no sound.'
            : 'Your physio can watch a video of your exercises to guide you better, if you agree. Only the exercises are filmed, with no sound. It is up to you, and your care is the same either way.'}
        </p>
        {open && s.text && <div style={{ fontSize: 14, color: P.ink2, whiteSpace: 'pre-wrap', lineHeight: 1.55, background: P.off, border: `1px solid ${P.border}`, borderRadius: 10, padding: '12px 14px', marginBottom: 12 }}>{s.text}</div>}
        {on
          ? <Button variant="ghost" disabled={busy} onClick={() => { if (confirm('Turn off video? Your session videos will be deleted.')) act('withdraw') }}>Turn off and delete my videos</Button>
          : open
            ? <div style={{ display: 'grid', gap: 8 }}><Button disabled={busy} onClick={() => act('give')}>I agree</Button><Button variant="ghost" onClick={() => setOpen(false)}>Not now</Button></div>
            : <Button variant="ghost" onClick={() => setOpen(true)}>Read more and decide</Button>}
        {msg && <p style={{ color: P.ink3, fontSize: 14, margin: '10px 0 0' }}>{msg}</p>}
      </Card>
    </section>
  )
}
