"use client";
// ============================================================
// components/admin/CareTeamPanel.tsx — a patient's care team, on their page (v0.68.0)
// ============================================================
// The owner: "no way to associate the patient to one or more physios". Any of the clinic's staff can add a colleague,
// make one the primary (one per patient; the database unsets the others) or remove one (`patient_physios`, RLS:
// the clinic's active staff). Whoever registers a patient starts as their primary.
// ============================================================

import { useState } from "react";
import { getSupabaseClient } from "@/lib/supabase/client";
import { C, Btn, Select } from "@/components/admin/ui";
import { useClinic } from "@/components/admin/clinicContext";
import { careTeamOf, staffName } from "@/lib/clinic/team";

export default function CareTeamPanel({ patientId }: { patientId: string }) {
  const { links, team, names, me, reloadLinks } = useClinic();
  const [adding, setAdding] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const care = careTeamOf(links, patientId);
  const others = team.filter((s) => s.active && !care.some((l) => l.physio_id === s.id));
  const db = getSupabaseClient();

  const run = async (op: () => PromiseLike<{ error: { message: string } | null }>) => {
    setBusy(true); setErr(null);
    const { error } = await op();
    if (error) setErr(error.message);
    await reloadLinks(); setBusy(false);
  };
  const add = (id: string) => run(() => db.from("patient_physios").insert({ patient_id: patientId, physio_id: id, is_primary: care.length === 0 }));
  const primary = (id: string) => run(() => db.from("patient_physios").update({ is_primary: true }).eq("patient_id", patientId).eq("physio_id", id));
  const remove = (id: string) => run(() => db.from("patient_physios").delete().eq("patient_id", patientId).eq("physio_id", id));

  return (
    <div style={{ marginBottom: 16, background: C.bg, border: `1px solid ${C.border}`, borderRadius: 8, padding: "12px 16px" }}>
      <div style={{ fontSize: 11, color: C.textDim, textTransform: "uppercase" as const, letterSpacing: "0.04em", marginBottom: 8 }}>Care team</div>
      {care.length === 0 && <div style={{ fontSize: 13, color: C.textMuted, marginBottom: 8 }}>No physio assigned yet.</div>}
      {care.map((l) => {
        const s = team.find((t) => t.id === l.physio_id);
        return (
          <div key={l.physio_id} style={{ display: "flex", alignItems: "center", gap: 8, padding: "5px 0", flexWrap: "wrap" as const }}>
            <span style={{ fontSize: 13, fontWeight: 600, color: C.text }}>{names[l.physio_id] ?? "Former staff"}{l.physio_id === me?.id ? " (you)" : ""}</span>
            {s?.title && <span style={{ fontSize: 12, color: C.textMuted }}>{s.title}</span>}
            {s && !s.active && <span style={{ fontSize: 11, color: C.textDim }}>deactivated</span>}
            {l.is_primary
              ? <span style={{ fontSize: 11, fontWeight: 700, color: C.blue, background: C.blueDim, borderRadius: 10, padding: "1px 8px" }}>★ Primary</span>
              : <button disabled={busy} onClick={() => primary(l.physio_id)} style={{ fontSize: 11, color: C.textMuted, background: "none", border: `1px solid ${C.border}`, borderRadius: 10, padding: "1px 8px", cursor: "pointer", fontFamily: "inherit" }}>Make primary</button>}
            <button disabled={busy} onClick={() => { if (confirm(`Remove ${names[l.physio_id] ?? "them"} from this patient's care team?`)) remove(l.physio_id); }} style={{ marginLeft: "auto", fontSize: 12, color: C.textDim, background: "none", border: "none", cursor: "pointer" }} title="Remove">✕</button>
          </div>
        );
      })}
      {others.length > 0 && (
        <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
          <div style={{ flex: 1 }}>
            <Select value={adding} onChange={setAdding}>
              <option value="">Add a team member…</option>
              {others.map((s) => <option key={s.id} value={s.id}>{staffName(s)}{s.title ? ` · ${s.title}` : ""}</option>)}
            </Select>
          </div>
          <Btn onClick={() => { if (adding) { add(adding); setAdding(""); } }} disabled={!adding || busy}>Add</Btn>
        </div>
      )}
      {err && <div style={{ fontSize: 12, color: C.red, marginTop: 6 }}>{err}</div>}
    </div>
  );
}
