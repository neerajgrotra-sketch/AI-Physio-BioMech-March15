"use client";
// ============================================================
// components/admin/BillingTab.tsx — plan and usage (v0.68.0; billing itself is for later)
// ============================================================
// The owner: "account settings etc. for account, billing etc. for future". No payments yet: the plan (pilot), what
// the clinic uses (active team members, patients, sessions run this month) and the AI cost this month from
// `ai_usage` (the clinic's staff can read it), by kind of call.
// ============================================================

import { useEffect, useState } from "react";
import { getSupabaseClient } from "@/lib/supabase/client";
import { C, SectionHeader } from "@/components/admin/ui";
import { useClinic } from "@/components/admin/clinicContext";
import { Card, Page } from "@/components/admin/ClinicSettings";
import { ROUTE_NAMES, money, sumUsage, type UsageRow } from "@/lib/ai/pricing";

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div style={{ background: C.bg, border: `1px solid ${C.border}`, borderRadius: 10, padding: "14px 16px" }}>
      <div style={{ fontSize: 11, color: C.textMuted, textTransform: "uppercase" as const, letterSpacing: "0.05em" }}>{label}</div>
      <div style={{ fontSize: 24, fontWeight: 700, marginTop: 4 }}>{value}</div>
      {sub && <div style={{ fontSize: 12, color: C.textDim }}>{sub}</div>}
    </div>
  );
}

export default function BillingTab() {
  const { team, admin, clinic } = useClinic();
  const [usage, setUsage] = useState<UsageRow[] | null>(null);
  const [counts, setCounts] = useState<{ patients: number; runs: number } | null>(null);
  const start = new Date(); start.setDate(1); start.setHours(0, 0, 0, 0);
  const since = start.toISOString();

  useEffect(() => {
    const db = getSupabaseClient();
    (async () => {
      const [u, p, r] = await Promise.all([
        db.from("ai_usage").select("route, model, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, chars, cost_usd").gte("created_at", since).limit(20000),
        db.from("patients").select("id", { count: "exact", head: true }),
        db.from("session_results").select("id", { count: "exact", head: true }).gte("created_at", since),
      ]);
      setUsage((u.data ?? []) as UsageRow[]);
      setCounts({ patients: p.count ?? 0, runs: r.count ?? 0 });
    })();
  }, [since]);

  const sums = usage ? sumUsage(usage) : null;
  const month = start.toLocaleDateString([], { month: "long", year: "numeric" });
  return (
    <Page title="Plan and billing" sub={`${clinic?.name ?? "Your clinic"} · ${month}`}>
      <Card style={{ background: C.blueDim, borderColor: C.blue + "40" }}>
        <div style={{ fontSize: 15, fontWeight: 700 }}>Pilot plan</div>
        <div style={{ fontSize: 13, color: C.textMuted, marginTop: 4, lineHeight: 1.6 }}>
          Free while Rehably is in pilot. Plans, invoices and payment details will appear here. {admin ? "As a clinic admin, you'll manage them." : "Your clinic admin will manage them."}
        </div>
      </Card>
      <Card>
        <SectionHeader title="This month" />
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 12 }}>
          <Stat label="Team members" value={String(team.filter((s) => s.active).length)} sub="active seats" />
          <Stat label="Patients" value={counts ? String(counts.patients) : "…"} />
          <Stat label="Sessions run" value={counts ? String(counts.runs) : "…"} sub="since the 1st" />
          <Stat label="AI cost" value={sums ? money(sums.total.cost) : "…"} sub={sums ? `${sums.total.calls} calls` : undefined} />
        </div>
      </Card>
      {sums && sums.total.calls > 0 && (
        <Card>
          <SectionHeader title="AI use this month" />
          {Object.entries(sums.byRoute).sort((a, b) => b[1].cost - a[1].cost).map(([route, t]) => (
            <div key={route} style={{ display: "flex", justifyContent: "space-between", gap: 12, fontSize: 13, padding: "6px 0", borderTop: `1px solid ${C.border}` }}>
              <span>{ROUTE_NAMES[route] ?? route}</span>
              <span style={{ color: C.textMuted }}>{t.calls} calls · {money(t.cost)}</span>
            </div>
          ))}
          <div style={{ fontSize: 11, color: C.textDim, marginTop: 8 }}>At the providers' prices when each call was made. Voice is an estimate.</div>
        </Card>
      )}
    </Page>
  );
}
