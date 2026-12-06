"use client";
// The patient's side of their portal link (v0.62.0): choose a password, then straight into the portal.
import { useState } from "react";
import { getSupabaseClient } from "@/lib/supabase/client";
import { AuthFrame, Button, ErrorLine, Field, P } from "@/components/portal/ui";

export default function JoinForm({ token, found }: { token: string; found: { first: string; email: string; reset: boolean } | null }) {
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  if (!found) return (
    <AuthFrame title="This link has been used or has expired" sub="If you've already chosen a password, just sign in. Otherwise ask your physio to send you a new link.">
      <Button onClick={() => { window.location.href = "/portal/login"; }}>Sign in</Button>
    </AuthFrame>
  );

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < 8) { setError("Please use at least 8 characters."); return; }
    if (password !== again) { setError("The two passwords don’t match."); return; }
    setSaving(true); setError(null);
    try {
      const res = await fetch("/api/portal/join", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token, password }) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) { setError(j.error ?? "Something went wrong. Please try again."); setSaving(false); return; }
      const supabase = getSupabaseClient();
      await supabase.auth.signOut().catch(() => {});
      const { error: signErr } = await supabase.auth.signInWithPassword({ email: j.email ?? found.email, password });
      window.location.href = signErr ? "/portal/login" : "/portal";
    } catch { setError("Couldn't reach the server. Please try again."); setSaving(false); }
  };

  const hi = found.first ? `, ${found.first}` : "";
  return (
    <AuthFrame title={found.reset ? `Choose a new password${hi}` : `Welcome${hi}!`} sub={found.reset ? "Then you'll go straight to your exercises." : "Choose a password for your exercise portal. You'll use it with your email to sign in."}>
      <form onSubmit={save}>
        <ErrorLine text={error} />
        <div style={{ fontSize: 14, color: P.ink3, marginBottom: 14 }}>Your sign-in email: <strong style={{ color: P.ink }}>{found.email}</strong></div>
        <input type="email" autoComplete="username" value={found.email} readOnly hidden />
        <Field label="Password" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        <Field label="Type it again" type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} required />
        <Button type="submit" disabled={saving}>{saving ? "Setting up…" : "Save and open my portal"}</Button>
        <p style={{ color: P.ink3, fontSize: 13, marginTop: 14 }}>At least 8 characters.</p>
      </form>
    </AuthFrame>
  );
}
