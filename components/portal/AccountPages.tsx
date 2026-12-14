'use client'
// ============================================================
// components/portal/AccountPages.tsx — the patient's Account and Billing (v0.106.0, the owner's request)
// ============================================================
// Account: their name and sign-in email (shown), their phone (/api/portal/account), a new password
// (supabase.auth.updateUser), session video (VideoConsent, moved here from Home), their physio and clinic, the app's
// version, and signing out. Billing: no payments in the portal; who to ask about fees.
// ============================================================

import { useState } from 'react'
import VideoConsent from '@/components/portal/VideoConsent'
import { Button, Card, ErrorLine, Field, P } from '@/components/portal/ui'
import { getSupabaseClient } from '@/lib/supabase/client'
import { checkPassword } from '@/lib/clinic/team'
import { billingLines, clinicAddress, websiteUrl, type PortalAccount, type PortalClinic } from '@/lib/portal/account'
import { versionLabel } from '@/lib/app/version'

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' }) : null)

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(110px, 160px) 1fr', gap: 12, padding: '10px 0', borderBottom: `1px solid ${P.border}`, fontSize: 15 }}>
      <span style={{ color: P.ink3 }}>{label}</span>
      <span style={{ color: P.ink, minWidth: 0, overflowWrap: 'anywhere' }}>{children}</span>
    </div>
  )
}

function Heading({ title, sub }: { title: string; sub?: string }) {
  return (
    <div>
      <h1 style={{ fontFamily: P.fontHead, fontSize: 28, margin: '4px 0 4px' }}>{title}</h1>
      {sub && <p style={{ color: P.ink3, margin: 0, fontSize: 15 }}>{sub}</p>}
    </div>
  )
}

const H2 = ({ children }: { children: React.ReactNode }) => <h2 style={{ fontSize: 18, margin: '0 0 8px', fontFamily: P.fontHead }}>{children}</h2>
const Ok = ({ text }: { text: string | null }) => (text ? <div style={{ background: P.greenDim, color: P.green, borderRadius: 10, padding: '10px 12px', fontSize: 14, marginBottom: 14 }}>{text}</div> : null)

export function AccountPage({ account, onSignOut }: { account: PortalAccount; onSignOut: () => void }) {
  const [phone, setPhone] = useState(account.phone ?? '')
  const [savedPhone, setSavedPhone] = useState(account.phone ?? '')
  const [pw, setPw] = useState({ a: '', b: '' })
  const [busy, setBusy] = useState<'' | 'phone' | 'pw'>('')
  const [msg, setMsg] = useState<{ phone?: string; pw?: string }>({})
  const [err, setErr] = useState<{ phone?: string; pw?: string }>({})

  const savePhone = async () => {
    setBusy('phone'); setErr({}); setMsg({})
    const r = await fetch('/api/portal/account', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone }) }).catch(() => null)
    const j = r ? await r.json().catch(() => ({})) : {}
    setBusy('')
    if (!r || !r.ok) { setErr({ phone: j.error ?? 'Couldn\'t save. Please try again.' }); return }
    setPhone(j.phone ?? ''); setSavedPhone(j.phone ?? ''); setMsg({ phone: 'Saved.' })
  }
  const savePw = async () => {
    setErr({}); setMsg({})
    const bad = checkPassword(pw.a, pw.b)
    if (bad) { setErr({ pw: bad }); return }
    setBusy('pw')
    const { error } = await getSupabaseClient().auth.updateUser({ password: pw.a })
    setBusy('')
    if (error) { setErr({ pw: error.message }); return }
    setPw({ a: '', b: '' }); setMsg({ pw: 'Your password is changed. Use it next time you sign in.' })
  }

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <Heading title="Your account" sub="Your details, your password and your privacy choices." />
      <Card>
        <H2>Your details</H2>
        <Row label="Name">{account.fullName || '—'}</Row>
        <Row label="Sign-in email">{account.email || '—'}</Row>
        {account.joinedAt && <Row label="Portal since">{when(account.joinedAt)}</Row>}
        <p style={{ color: P.ink3, fontSize: 13, margin: '10px 0 16px' }}>To change your name or email, please ask your physio.</p>
        <ErrorLine text={err.phone ?? null} />
        <Ok text={msg.phone ?? null} />
        <Field label="Phone" type="tel" autoComplete="tel" value={phone} placeholder="Add a phone number" onChange={(e) => setPhone(e.target.value)} />
        <Button onClick={savePhone} disabled={busy === 'phone' || phone.trim() === savedPhone.trim()} style={{ width: 'auto', padding: '11px 22px' }}>
          {busy === 'phone' ? 'Saving…' : 'Save phone'}
        </Button>
      </Card>
      <Card>
        <H2>Password</H2>
        <ErrorLine text={err.pw ?? null} />
        <Ok text={msg.pw ?? null} />
        <Field label="New password" type="password" autoComplete="new-password" value={pw.a} onChange={(e) => setPw({ ...pw, a: e.target.value })} />
        <Field label="Type it again" type="password" autoComplete="new-password" value={pw.b} onChange={(e) => setPw({ ...pw, b: e.target.value })} />
        <Button onClick={savePw} disabled={busy === 'pw' || !pw.a} style={{ width: 'auto', padding: '11px 22px' }}>{busy === 'pw' ? 'Changing…' : 'Change password'}</Button>
      </Card>
      <VideoConsent />
      <CareTeam account={account} />
      <Card>
        <H2>About this app</H2>
        <Row label="Version">{versionLabel()}</Row>
        <div style={{ marginTop: 16 }}><Button variant="ghost" onClick={onSignOut} style={{ width: 'auto', padding: '11px 22px' }}>Sign out</Button></div>
      </Card>
    </div>
  )
}

function CareTeam({ account }: { account: PortalAccount }) {
  const c = account.clinic
  if (!c && !account.physio) return null
  return (
    <Card>
      <H2>Your care team</H2>
      {account.physio && <Row label="Your physio">{account.physio}</Row>}
      <ClinicRows clinic={c} />
    </Card>
  )
}

function ClinicRows({ clinic: c }: { clinic: PortalClinic | null }) {
  if (!c) return null
  const addr = clinicAddress(c)
  const web = websiteUrl(c.website)
  return (
    <>
      {c.name && <Row label="Clinic">{c.name}</Row>}
      {c.phone && <Row label="Phone"><a href={`tel:${c.phone.replace(/[^\d+]/g, '')}`} style={{ color: P.violet }}>{c.phone}</a></Row>}
      {c.email && <Row label="Email"><a href={`mailto:${c.email}`} style={{ color: P.violet }}>{c.email}</a></Row>}
      {web && <Row label="Website"><a href={web} target="_blank" rel="noreferrer" style={{ color: P.violet }}>{c.website}</a></Row>}
      {addr && <Row label="Address">{addr}</Row>}
    </>
  )
}

export function BillingPage({ account }: { account: PortalAccount }) {
  const c = account.clinic
  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <Heading title="Billing" sub="Payments and fees." />
      <Card>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12 }}>
          <span style={{ fontSize: 28 }}>💳</span>
          <strong style={{ fontSize: 18 }}>Nothing to pay here</strong>
        </div>
        {billingLines(c?.name ?? null).map((l) => <p key={l} style={{ margin: '0 0 8px', fontSize: 15, lineHeight: 1.55, color: P.ink2 }}>{l}</p>)}
      </Card>
      {c && (c.phone || c.email || c.website) && (
        <Card>
          <H2>Contact your clinic</H2>
          <ClinicRows clinic={c} />
        </Card>
      )}
    </div>
  )
}
