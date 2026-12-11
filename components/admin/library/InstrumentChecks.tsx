"use client";

// components/admin/library/InstrumentChecks.tsx (v0.76.0)
// A template's checks against an instrument (angle_checks, saved from the session screen's 📏 Check with the measured
// angles on): how far the app's angle is from the goniometer's or inclinometer's, per joint, and per camera view and
// posture when there are several (lib/review/angleChecks.ts `summarise`: bias, mean absolute difference, 95% limits of
// agreement, within 5° / 10°), each check (delete a mistaken one), and the lot as CSV. Read with the physio's own
// client, so RLS keeps it to their clinic.

import { useCallback, useEffect, useMemo, useState } from "react";
import { getSupabaseClient } from "@/lib/supabase/client";
import { C, Btn, SectionHeader } from "@/components/admin/ui";
import { assignmentCode } from "@/lib/app/assignment";
import { checkDiff, signed, summarise, toCsv, type StoredCheck } from "@/lib/review/angleChecks";

const COLS = "id, session_id, exercise_slug, taken_at, joint, label, app_deg, counted_deg, instrument, instrument_deg, view, posture, phase, note, app_version";
const pct = (v: number | null) => (v === null ? "—" : `${Math.round(v * 100)}%`);

export function InstrumentChecks({ slug, showToast, preload }: {
  slug: string; showToast: (msg: string, ok?: boolean) => void;
  /** Already loaded (a preview); nothing is fetched. */
  preload?: StoredCheck[];
}) {
  const supabase = useMemo(() => getSupabaseClient(), []);
  const [checks, setChecks] = useState<StoredCheck[] | null>(preload ?? null);
  const [showAll, setShowAll] = useState(false);

  const load = useCallback(async () => {
    if (preload) return;
    const { data, error } = await supabase.from("angle_checks").select(COLS).eq("exercise_slug", slug).order("taken_at", { ascending: false }).limit(2000);
    if (error) { showToast(`Couldn't load the instrument checks: ${error.message}`, false); setChecks([]); return; }
    setChecks((data ?? []) as StoredCheck[]);
  }, [preload, supabase, slug, showToast]);
  useEffect(() => { void load(); }, [load]);

  const groups = useMemo(() => summarise(checks ?? []), [checks]);

  const remove = async (c: StoredCheck) => {
    if (!window.confirm(`Delete this check (${c.label}, instrument ${c.instrument_deg}°)?`)) return;
    const { error } = await supabase.from("angle_checks").delete().eq("id", c.id);
    if (error) { showToast(`Not deleted: ${error.message}`, false); return; }
    setChecks((xs) => (xs ?? []).filter((x) => x.id !== c.id));
    showToast("Check deleted.");
  };

  const download = () => {
    const blob = new Blob([toCsv(checks ?? [], assignmentCode)], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = `angle-checks-${slug}.csv`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };

  const th: React.CSSProperties = { padding: "8px 10px", borderBottom: `1px solid ${C.border}`, whiteSpace: "nowrap" };
  const td: React.CSSProperties = { padding: "6px 10px", whiteSpace: "nowrap" };
  const list = showAll ? checks ?? [] : (checks ?? []).slice(0, 15);

  return (
    <div style={{ color: C.text }}>
      <SectionHeader title="Checked against an instrument" action={checks?.length ? <Btn small onClick={download}>Download CSV</Btn> : undefined} />
      {checks === null ? <div style={{ fontSize: 13, color: C.textMuted }}>Loading…</div> : !checks.length ? (
        <p style={{ fontSize: 13, color: C.textMuted, margin: 0 }}>
          No checks yet. Turn on Coach Lab &quot;Show the measured angles (for checking)&quot;, run this exercise, hold the goniometer on the
          patient and press 📏 Check (or C) on the session screen, then type its reading.
        </p>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ overflowX: "auto", border: `1px solid ${C.border}`, borderRadius: 10, background: C.surface }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
              <thead>
                <tr style={{ textAlign: "left", color: C.textMuted, fontSize: 11, textTransform: "uppercase", letterSpacing: "0.05em" }}>
                  <th style={th}>Joint</th><th style={th}>Camera · posture</th><th style={th}>Checks</th>
                  <th style={th} title="Mean of app − instrument: + the app reads high">Bias</th>
                  <th style={th}>Mean error</th>
                  <th style={th} title="Bias ± 1.96 SD: 95% of differences fall here">95% limits</th>
                  <th style={th}>Within 5°</th><th style={th}>Within 10°</th>
                </tr>
              </thead>
              <tbody>
                {groups.map((g) => (
                  <tr key={`${g.joint}|${g.view}|${g.posture}`} style={{ borderBottom: `1px solid ${C.border}`, fontWeight: g.view === "all" ? 600 : 400 }}>
                    <td style={td}>{g.view === "all" ? g.label : ""}</td>
                    <td style={{ ...td, color: g.view === "all" ? C.text : C.textMuted }}>{g.view === "all" ? "all" : `${g.view} · ${g.posture}`}</td>
                    <td style={td}>{g.agreement.n}</td>
                    <td style={td}>{signed(g.agreement.bias)}</td>
                    <td style={td}>{g.agreement.meanAbs === null ? "—" : `${g.agreement.meanAbs.toFixed(1)}°`}</td>
                    <td style={td}>{g.agreement.loa ? `${signed(g.agreement.loa[0])} to ${signed(g.agreement.loa[1])}` : "—"}</td>
                    <td style={td}>{pct(g.agreement.within5)}</td>
                    <td style={td}>{pct(g.agreement.within10)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p style={{ fontSize: 12, color: C.textMuted, margin: 0 }}>
            Difference = app − instrument (+ the app reads high). A side bend&apos;s lean is compared as a size. Limits need two or more checks;
            treat a handful as a first look, not a result.
          </p>
          <div style={{ overflowX: "auto", border: `1px solid ${C.border}`, borderRadius: 10, background: C.surface }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
              <thead>
                <tr style={{ textAlign: "left", color: C.textMuted, fontSize: 11, textTransform: "uppercase", letterSpacing: "0.05em" }}>
                  <th style={th}>When</th><th style={th}>Assignment</th><th style={th}>Joint</th><th style={th}>App</th><th style={th}>Instrument</th>
                  <th style={th}>Difference</th><th style={th}>Camera · posture · stage</th><th style={th}>Note</th><th style={th} />
                </tr>
              </thead>
              <tbody>
                {list.map((c) => (
                  <tr key={c.id} style={{ borderBottom: `1px solid ${C.border}` }}>
                    <td style={td}>{new Date(c.taken_at).toLocaleString([], { dateStyle: "short", timeStyle: "short" })}</td>
                    <td style={{ ...td, fontFamily: "ui-monospace, monospace", fontSize: 12 }}>{assignmentCode(c.session_id)}</td>
                    <td style={td}>{c.label}</td>
                    <td style={td}>{c.app_deg === null ? "not seen" : `${Math.round(c.app_deg)}°`}</td>
                    <td style={td}>{c.instrument_deg}° <span style={{ color: C.textMuted }}>{c.instrument}</span></td>
                    <td style={{ ...td, fontWeight: 600 }}>{signed(checkDiff(c))}</td>
                    <td style={{ ...td, color: C.textMuted }}>{[c.view, c.posture, c.phase].filter(Boolean).join(" · ")}</td>
                    <td style={{ ...td, whiteSpace: "normal", maxWidth: 260 }}>{c.note ?? ""}</td>
                    <td style={td}><Btn small variant="danger" onClick={() => remove(c)}>Delete</Btn></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {checks.length > 15 && <div><Btn small onClick={() => setShowAll((v) => !v)}>{showAll ? "Show the latest 15" : `Show all ${checks.length}`}</Btn></div>}
        </div>
      )}
    </div>
  );
}
