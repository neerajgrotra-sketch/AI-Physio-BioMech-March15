'use client'
// /join/<token> — a new team member's invite link (v0.68.0). Says which clinic, asks for a password
// (app/api/clinic/join), signs them in and opens the clinic portal.

import { useEffect, useState } from 'react'
import { getSupabaseClient } from '@/lib/supabase/client'
import { AuthFrame, Button, ErrorLine, Field, P } from '@/components/portal/ui'

export default function JoinStaff({ params }: { params: { token: string } }) {
  const [info, setInfo] = useState<{ email: string; name: string | null; clinic: string | null } | null | 'bad'>(null)
  const [password, setPassword] = useState('')
  const [again, setAgain] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    fetch(`/api/clinic/join?token=${encodeURIComponent(params.token)}`, { cache: 'no-store' })
      .then(async (r) => setInfo(r.ok ? await r.json() : 'bad'))
      .catch(() => setInfo('bad'))
  }, [params.token])

  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    if (password.length < 8) { setError('Please use at least 8 characters.'); return }
    if (password !== again) { setError('The two passwords don’t match.'); return }
    setSaving(true); setError(null)
    const r = await fetch('/api/clinic/join', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: params.token, password }) })
    const j = await r.json().catch(() => ({}))
    if (!r.ok) { setError(j.error ?? 'Something went wrong.'); setSaving(false); return }
    const { error } = await getSupabaseClient().auth.signInWithPassword({ email: j.email, password })
    window.location.href = error ? '/login' : '/admin'
  }

  if (info === null) return <AuthFrame title="Opening your invite…" sub="One moment.">{null}</AuthFrame>
  if (info === 'bad') return (
    <AuthFrame title="This link has expired" sub="Invite links work once, for 14 days. Ask your clinic admin to send you a new one.">
      <Button variant="ghost" onClick={() => { window.location.href = '/login' }}>I already have a password</Button>
    </AuthFrame>
  )
  return (
    <AuthFrame title={`Welcome${info.name ? `, ${info.name.split(' ')[0]}` : ''}!`} sub={`You've been added to ${info.clinic ?? 'a clinic'} on Rehably. Choose a password to sign in with ${info.email}.`}>
      <form onSubmit={save}>
        <ErrorLine text={error} />
        <Field label="New password" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        <Field label="Type it again" type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} required />
        <Button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save and open Rehably'}</Button>
        <p style={{ color: P.ink3, fontSize: 13, marginTop: 14 }}>At least 8 characters.</p>
      </form>
    </AuthFrame>
  )
}
