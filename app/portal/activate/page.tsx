'use client'
// /portal/activate?token_hash=…&type=invite|recovery — the link the physio sends (v0.60.0).
// It verifies the one-time token (which signs the patient in), then asks for a password.

import { Suspense, useEffect, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { getSupabaseClient } from '@/lib/supabase/client'
import { AuthFrame, Button, ErrorLine, Field, P } from '@/components/portal/ui'

function Activate() {
  const q = useSearchParams()
  const [stage, setStage] = useState<'checking' | 'password' | 'bad'>('checking')
  const [password, setPassword] = useState('')
  const [again, setAgain] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    const token_hash = q.get('token_hash')
    const type = q.get('type') === 'recovery' ? 'recovery' : 'invite'
    const supabase = getSupabaseClient()
    ;(async () => {
      if (token_hash) {
        const { error } = await supabase.auth.verifyOtp({ token_hash, type })
        if (!error) { setStage('password'); return }
      }
      // Already used the link in this browser? Then they are signed in and can still set a password.
      const { data } = await supabase.auth.getUser()
      setStage(data.user ? 'password' : 'bad')
    })()
  }, [q])

  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    if (password.length < 8) { setError('Please use at least 8 characters.'); return }
    if (password !== again) { setError('The two passwords don’t match.'); return }
    setSaving(true); setError(null)
    const { error } = await getSupabaseClient().auth.updateUser({ password })
    if (error) { setError(error.message); setSaving(false); return }
    await fetch('/api/portal/activated', { method: 'POST' }).catch(() => {})
    window.location.href = '/portal'
  }

  if (stage === 'checking') return <AuthFrame title="Opening your portal…" sub="One moment." >{null}</AuthFrame>
  if (stage === 'bad') return (
    <AuthFrame title="This link has expired" sub="Links work once and only for a short while. Ask your physio to send you a new one.">
      <Button variant="ghost" onClick={() => { window.location.href = '/portal/login' }}>I already have a password</Button>
    </AuthFrame>
  )
  return (
    <AuthFrame title="Welcome! Set your password" sub="You'll use it with your email to sign in to your exercises and progress.">
      <form onSubmit={save}>
        <ErrorLine text={error} />
        <Field label="New password" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        <Field label="Type it again" type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} required />
        <Button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save and open my portal'}</Button>
        <p style={{ color: P.ink3, fontSize: 13, marginTop: 14 }}>At least 8 characters.</p>
      </form>
    </AuthFrame>
  )
}

export default function Page() {
  return <Suspense fallback={null}><Activate /></Suspense>
}
