'use client'
// Shown at /portal to a signed-in account that isn't linked to a patient (v0.60.0).
import { getSupabaseClient } from '@/lib/supabase/client'
import { AuthFrame, Button } from '@/components/portal/ui'

export default function NotPatient({ email }: { email: string | null }) {
  const signOut = async () => { await getSupabaseClient().auth.signOut(); window.location.href = '/portal/login' }
  return (
    <AuthFrame title="No patient portal for this account" sub={`${email ? `${email} isn't` : "This account isn't"} linked to a patient. If you're clinic staff, use the clinic sign-in. If you're a patient, ask your physio to send you a portal link.`}>
      <div style={{ display: 'grid', gap: 10 }}>
        <Button onClick={() => { window.location.href = '/admin' }}>Go to the clinic app</Button>
        <Button variant="ghost" onClick={signOut}>Sign out</Button>
      </div>
    </AuthFrame>
  )
}
