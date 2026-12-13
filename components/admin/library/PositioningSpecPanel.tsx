"use client";

// components/admin/library/PositioningSpecPanel.tsx
// v0.100.0: an exercise's positioning spec (lib/positioning/positioningSpec.ts), shown under its coaching spec: what the
// camera must see before Leena starts it. The floor (the joints the measurement reads) is shown and locked; the rest is
// the clinic's, saved in positioning_specs (migration 20270102000000_positioning_specs.sql) with the physio's own
// client. It can only ask for more than the floor, so a save applies to sessions opened after it (no approval step).

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getSupabaseClient } from "@/lib/supabase/client";
import { C, Btn, Field, SectionHeader, Badge, Textarea } from "@/components/admin/ui";
import {
  changedPositioning, cleanPositioning, defaultPositioning, fieldsFor, floorOf, isDefault, POINT_GROUPS, POINT_LABEL,
  positioningWords, RANGES, type PositioningSpec,
} from "@/lib/positioning/positioningSpec";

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
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <Btn onClick={save} disabled={busy || !dirty}>{busy ? "Saving…" : "Save positioning"}</Btn>
        {dirty && <Btn small onClick={() => setSpec(saved)}>Undo changes</Btn>}
        {!isDefault(spec) && <Btn small onClick={() => setSpec({ ...defaultPositioning(), ...(spec.note ? { note: spec.note } : {}) })}>Back to the usual rules</Btn>}
      </div>
    </section>
  );
}
