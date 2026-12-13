"use client";

// components/admin/library/PositioningSpecPanel.tsx
// v0.100.0: an exercise's positioning spec (lib/positioning/positioningSpec.ts), shown under its coaching spec: what the
// camera must see before Leena starts it. The floor (the joints the measurement reads) is shown and locked; the rest is
// the clinic's, saved in positioning_specs (migration 20270102000000_positioning_specs.sql) with the physio's own
// client. It can only ask for more than the floor, so a save applies to sessions opened after it (no approval step).
// v0.101.0 (docs/LEENA.md P2): "Try it on the saved recordings" replays this movement's recordings in the Library
// (library_recordings: captures and consented therapy recordings) through the real opening, under the saved spec and
// the edited one (lib/positioning/specTrial.ts), and says how many would place later or never.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getSupabaseClient } from "@/lib/supabase/client";
import { C, Btn, Field, SectionHeader, Badge, Textarea } from "@/components/admin/ui";
import {
  changedPositioning, cleanPositioning, defaultPositioning, fieldsFor, floorOf, isDefault, POINT_GROUPS, POINT_LABEL,
  positioningWords, RANGES, type PositioningSpec,
} from "@/lib/positioning/positioningSpec";
import { rowWords, summarise, summaryWords, trialRow, verdictOf, type TrialRow, type Verdict } from "@/lib/positioning/specTrial";
import { specKeyOf } from "@/lib/coach/coachingSpec";
import { assignmentCode } from "@/lib/app/assignment";
import { downloadRecording } from "@/components/admin/library/recordingFile";
import type { Recording } from "@/lib/testing/recording";

/** The newest recordings tried (each is replayed twice in the browser). */
const TRIAL_MAX = 30;
const VERDICT: Record<Verdict, { label: string; color: string }> = {
  same: { label: "same", color: C.textMuted }, later: { label: "later", color: C.orange }, earlier: { label: "earlier", color: C.green },
  never: { label: "never placed", color: C.red }, now_placed: { label: "now placed", color: C.green }, neither: { label: "never either way", color: C.textMuted },
};
type TrialRec = { id: string; ref: string; rec: Recording };
type Trial = { key: string; rows: Array<TrialRow & { ref: string }>; skipped: number };

const ARM_ONLY = new Set(["other_arm"]);

export function PositioningSpecPanel({ exerciseKey, showToast }: {
  exerciseKey: string; showToast: (msg: string, ok?: boolean) => void;
}) {
  const supabase = useMemo(() => getSupabaseClient(), []);
  const toastRef = useRef(showToast);
  toastRef.current = showToast;
  const [rowId, setRowId] = useState<string | null>(null);
  const [saved, setSaved] = useState<PositioningSpec>(defaultPositioning());
  const [spec, setSpec] = useState<PositioningSpec>(defaultPositioning());
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const recsRef = useRef<TrialRec[] | null>(null);
  const [trial, setTrial] = useState<Trial | null>(null);
  const [trying, setTrying] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await supabase.from("positioning_specs").select("id, spec").eq("exercise_key", exerciseKey).maybeSingle();
    if (error) toastRef.current(`Couldn't load the positioning: ${error.message}`, false);
    const s = cleanPositioning((data as { spec?: unknown } | null)?.spec);
    setRowId((data as { id?: string } | null)?.id ?? null);
    setSaved(s); setSpec(s); setLoaded(true);
  }, [exerciseKey, supabase]);
  useEffect(() => { load(); }, [load]);

  const fields = new Set(fieldsFor(exerciseKey));
  if (!fields.size) return null;
  if (!loaded) return <p style={{ color: C.textMuted, fontSize: 13 }}>Loading positioning…</p>;

  const dirty = JSON.stringify(changedPositioning(spec)) !== JSON.stringify(changedPositioning(saved));
  const edit = (p: Partial<PositioningSpec>) => setSpec(cleanPositioning({ ...spec, ...p }));
  const arm = exerciseKey === "shoulder_flexion" || exerciseKey === "shoulder_abduction";

  const save = async () => {
    setBusy(true);
    const { data: me } = await supabase.auth.getUser();
    const fieldsOut = { spec: changedPositioning(spec), updated_by: me.user?.id ?? null };
    const { error } = rowId
      ? await supabase.from("positioning_specs").update(fieldsOut).eq("id", rowId)
      : await supabase.from("positioning_specs").insert({ exercise_key: exerciseKey, ...fieldsOut });
    setBusy(false);
    if (error) { showToast(`Couldn't save the positioning: ${error.message}`, false); return; }
    showToast("Positioning saved. Sessions opened from now on use it.");
    load();
  };

  const specKey = (x: PositioningSpec) => JSON.stringify(changedPositioning(x));
  const tryIt = async () => {
    setTrying("Finding the recordings…");
    let skipped = 0;
    try {
      if (!recsRef.current) {
        const { data, error } = await supabase.from("library_recordings").select("id, session_id, slug, storage_path, created_at")
          .not("storage_path", "is", null).order("created_at", { ascending: false }).limit(2000);
        if (error) throw error;
        const mine = ((data ?? []) as Array<{ id: string; session_id: string | null; slug: string; storage_path: string }>)
          .filter((r) => specKeyOf(r.slug) === exerciseKey).slice(0, TRIAL_MAX);
        const recs: TrialRec[] = [];
        for (const [i, r] of mine.entries()) {
          setTrying(`Downloading ${i + 1} of ${mine.length}…`);
          try {
            recs.push({ id: r.id, ref: `${r.session_id ? assignmentCode(r.session_id) : "capture"} · ${r.slug}`, rec: await downloadRecording(supabase, r.storage_path) });
          } catch { skipped++; }
        }
        recsRef.current = recs;
      }
      const rows: Trial["rows"] = [];
      for (const [i, r] of recsRef.current.entries()) {
        setTrying(`Replaying ${i + 1} of ${recsRef.current.length}…`);
        await new Promise((ok) => setTimeout(ok, 0)); // let the progress line paint
        try { rows.push({ ...trialRow(r.rec, isDefault(saved) ? null : saved, isDefault(spec) ? null : spec), ref: r.ref }); } catch { skipped++; }
      }
      setTrial({ key: specKey(spec) + "|" + specKey(saved), rows, skipped });
    } catch (e) {
      showToast(`Couldn't try it: ${(e as Error).message}`, false);
    } finally { setTrying(null); }
  };
  const trialFresh = !!trial && trial.key === specKey(spec) + "|" + specKey(saved);
  const sum = trial ? summarise(trial.rows) : null;

  const num = (k: "reachMarginDeg" | "minScore" | "edge" | "minUpperArm", label: string, hint: string, show: (v: number) => string) => {
    if (!fields.has(k)) return null;
    const r = RANGES[k];
    return (
      <Field label={`${label}: ${show(spec[k])}`} hint={hint}>
        <input type="range" min={r.min} max={r.max} step={r.step} value={spec[k]} onChange={(e) => edit({ [k]: Number(e.target.value) })} />
      </Field>
    );
  };

  return (
    <section style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <SectionHeader title="Positioning: what the camera must see" action={
        <Badge label={isDefault(saved) ? "The usual rules" : "Set for this clinic"} color={isDefault(saved) ? C.textMuted : C.green} />
      } />
      <span style={{ fontSize: 12, color: C.textMuted }}>
        Leena places the patient for this exercise to these rules before it starts. Exercises done in the same position are
        placed once, for the strictest of them. Asking for more makes placing slower; the usual rules are what the
        measurement needs.
      </span>
      <div style={{ border: `1px solid ${C.border}`, borderRadius: 8, padding: "10px 14px", fontSize: 13 }}>
        <strong>Always needed (the measurement reads these):</strong>
        <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>{floorOf(exerciseKey).map((f) => <li key={f}>🔒 {f}</li>)}</ul>
      </div>
      {fields.has("mustSee") && (
        <Field label="Also must be in the picture" hint="Placement waits until these are seen too, and Leena says which are missing.">
          <div style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
            {POINT_GROUPS.filter((g) => arm || !ARM_ONLY.has(g)).map((g) => (
              <label key={g} style={{ fontSize: 13, display: "flex", gap: 6, alignItems: "center" }}>
                <input type="checkbox" checked={spec.mustSee.includes(g)}
                  onChange={(e) => edit({ mustSee: e.target.checked ? [...spec.mustSee, g] : spec.mustSee.filter((x) => x !== g) })} />
                {POINT_LABEL[g]}
              </label>
            ))}
          </div>
        </Field>
      )}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 14 }}>
        {num("reachMarginDeg", "Room above the target", "Room for the hand this far past the target (or the stretch). Usual: 15°.", (v) => `${v}°`)}
        {num("minScore", "How sure the camera must be of a joint", "Higher waits for clearer tracking (light, clothing). Usual: 0.50.", (v) => v.toFixed(2))}
        {num("edge", "Distance from the picture's edge", "A joint closer than this to the edge counts as out of the picture. Usual: 2%.", (v) => `${Math.round(v * 100)}%`)}
        {num("minUpperArm", "Smallest upper arm", "Further away than this and the arm is too small to track well. Usual: 6.5% of the picture.", (v) => `${(v * 100).toFixed(1)}%`)}
      </div>
      {fields.has("framingAdvice") && (
        <label style={{ fontSize: 13, display: "flex", gap: 8, alignItems: "center" }}>
          <input type="checkbox" checked={!spec.framingAdvice} onChange={(e) => edit({ framingAdvice: !e.target.checked })} />
          Framing must be right too (too close, off centre or the camera tilted holds the start, even when the exercise can be
          measured). Usual: off, Leena gives it as advice.
        </label>
      )}
      <Field label="Notes for the physio (not given to Leena)"><Textarea rows={2} value={spec.note ?? ""} onChange={(v) => edit({ note: v })} /></Field>
      <span style={{ fontSize: 12, color: C.textMuted }}>In force: {positioningWords(spec, exerciseKey)}.</span>
      <div style={{ border: `1px solid ${C.border}`, borderRadius: 8, padding: "10px 14px", display: "flex", flexDirection: "column", gap: 8 }}>
        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <Btn small onClick={tryIt} disabled={!!trying}>{trying ?? (trial ? "Try it again" : "Try it on the saved recordings")}</Btn>
          <span style={{ fontSize: 12, color: C.textMuted }}>
            Replays up to {TRIAL_MAX} recordings of this exercise through Leena&apos;s placement: when each patient would have been
            placed under the saved rules, and under these.
          </span>
        </div>
        {trial && sum && (<>
          <span style={{ fontSize: 13, fontWeight: 600, color: sum.never ? C.red : sum.later ? C.orange : C.text }}>
            {summaryWords(sum)}{trial.skipped ? ` (${trial.skipped} couldn't be read.)` : ""}
            {!trialFresh && <span style={{ color: C.textMuted, fontWeight: 400 }}> Changed since: try it again.</span>}
          </span>
          {trial.rows.length > 0 && (
            <table style={{ fontSize: 12, borderCollapse: "collapse" }}>
              <thead><tr style={{ color: C.textMuted, textAlign: "left" }}><th>Recording</th><th>Placed: saved → these</th><th></th><th>Live</th></tr></thead>
              <tbody>{trial.rows.map((r, i) => {
                const v = VERDICT[verdictOf(r)];
                return (
                  <tr key={i} style={{ borderTop: `1px solid ${C.border}` }}>
                    <td style={{ padding: "3px 8px 3px 0" }}>{r.ref}</td>
                    <td style={{ padding: "3px 8px" }}>{rowWords(r)}</td>
                    <td style={{ padding: "3px 8px", color: v.color }}>{v.label}</td>
                    <td style={{ padding: "3px 8px", color: C.textMuted }}>{r.live === null ? "never" : `${Math.round(r.live / 100) / 10} s`}</td>
                  </tr>
                );
              })}</tbody>
            </table>
          )}
          <span style={{ fontSize: 11, color: C.textMuted }}>Times are from each recording&apos;s start; &quot;Live&quot; is when that session placed
            them, under the rules it ran with. Body points only: no picture is used.</span>
        </>)}
      </div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <Btn onClick={save} disabled={busy || !dirty}>{busy ? "Saving…" : "Save positioning"}</Btn>
        {dirty && <Btn small onClick={() => setSpec(saved)}>Undo changes</Btn>}
        {!isDefault(spec) && <Btn small onClick={() => setSpec({ ...defaultPositioning(), ...(spec.note ? { note: spec.note } : {}) })}>Back to the usual rules</Btn>}
      </div>
    </section>
  );
}
