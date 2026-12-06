'use client'
// /portal/login — patients sign in (v0.60.0). No registration: accounts come from the physio's invite.

import { useState } from 'react'
import { getSupabaseClient } from '@/lib/supabase/client'
import { AuthFrame, Button, ErrorLine, Field, P } from '@/components/portal/ui'

export default function PortalLogin() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  const signIn = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true); setError(null)
    const { error } = await getSupabaseClient().auth.signInWithPassword({ email: email.trim(), password })
    if (error) { setError(error.message === 'Invalid login credentials' ? 'That email and password don’t match. Try again, or ask your physio for a new link.' : error.message); setLoading(false) }
    else window.location.href = '/portal'
  }

  return (
    <AuthFrame title="Sign in to your exercises" sub="Use the email and password you set from your physio's link.">
      <form onSubmit={signIn}>
        <ErrorLine text={error} />
        <Field label="Email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        <Field label="Password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        <Button type="submit" disabled={loading}>{loading ? 'Signing in…' : 'Sign in'}</Button>
      </form>
      <p style={{ color: P.ink3, fontSize: 14, marginTop: 18, lineHeight: 1.5 }}>Forgot your password, or never got a link? Ask your physio to send you a new one.</p>
    </AuthFrame>
  )
}
