"use client";
// ============================================================
// components/admin/CoachPreview.tsx
// ============================================================
// v0.132.0 (step 3 of 3): the Coach Lab's "Try on recordings". Before saving, the clinic's latest therapy recordings
// are replayed in the browser, as they ran and with only the changed settings (lib/testing/preview.ts), and what would
// have been different is listed. Changes the replay can't show (the voice's choices) are named.
// ============================================================

import { useState } from "react";
import type { CoachSettings } from "@/lib/coach/coachSettings";
import { COACH_SETTING_DEFS } from "@/lib/coach/coachSettings";
import { changedKeys } from "@/lib/testing/previewKeys";
import type { PreviewRow } from "@/lib/testing/preview";
import { downloadRecording } from "@/components/admin/library/recordingFile";
import { getSupabaseClient } from "@/lib/supabase/client";
import { C } from "@/components/admin/ui";

const RECENT = 12;
const diffRef: { fn: ((r: PreviewRow) => string) | null } = { fn: null };
const labelOf = (k: keyof CoachSettings) => COACH_SETTING_DEFS.find((d) => d.key === k)?.label ?? String(k);

export default function CoachPreview({ saved, draft }: { saved: CoachSettings; draft: CoachSettings }) {
  const [rows, setRows] = useState<PreviewRow[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const ch = changedKeys(saved, draft);

  async function run() {
    setErr(null); setRows([]); setBusy("Finding recordings…");
    try {
      const db = getSupabaseClient();
      const { data, error } = await db.from("session_recordings").select("id, slug, storage_path, created_at")
        .not("storage_path", "is", null).order("created_at", { ascending: false }).limit(RECENT);
      if (error) throw error;
      const list = (data ?? []) as Array<{ id: string; slug: string; storage_path: string; created_at: string }>;
      if (!list.length) { setBusy(null); setErr("No recordings yet."); return; }
      const { previewOne, diffWords } = await import("@/lib/testing/preview"); // the replay, loaded only now
      diffRef.fn = diffWords;
      const out: PreviewRow[] = [];
      for (let i = 0; i < list.length; i++) {
        const r = list[i];
        setBusy(`Replaying ${i + 1} of ${list.length}: ${r.slug.replace(/_/g, " ")}…`);
        await new Promise((res) => setTimeout(res, 0)); // let the page draw
        try {
          const rec = await downloadRecording(db, r.storage_path);
          const when = new Date(r.created_at).toLocaleString("en-CA", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
          out.push(previewOne(rec, saved, draft, `${r.slug.replace(/_/g, " ")} · ${when}`));
          setRows([...out]);
        } catch { /* a recording that won't load is skipped */ }
      }
      setBusy(null);
    } catch (e) {
      setBusy(null); setErr(e instanceof Error ? e.message : "Couldn't load the recordings.");
    }
  }

  const changed = rows?.filter((r) => r.changed) ?? [];
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: "0.06em", color: C.textDim, textTransform: "uppercase" as const }}>Try on recordings</div>
      <div style={{ fontSize: 12, color: C.textMuted }}>
        Replays the clinic&apos;s last {RECENT} recorded exercises, as they ran and with your unsaved changes, and lists what would have been different.
      </div>
      {ch.replayed.length === 0 && <div style={{ fontSize: 12, color: C.textDim }}>Change a setting the replay uses (holding, easing, side bends, letting a guess go, explaining) to try it.</div>}
      {ch.voiceOnly.length > 0 && <div style={{ fontSize: 12, color: C.orange }}>
        Not in the replay (shows in the next live session): {ch.voiceOnly.map(labelOf).join(", ")}.</div>}
      <button onClick={run} disabled={!!busy || ch.replayed.length === 0}
        style={{ alignSelf: "flex-start", padding: "6px 12px", borderRadius: 8, border: `1px solid ${C.border}`, background: C.surface, color: C.text, cursor: busy ? "wait" : "pointer", fontSize: 13 }}>
        {busy ? "Replaying…" : `▶ Try ${ch.replayed.length} change${ch.replayed.length === 1 ? "" : "s"} on recordings`}
      </button>
      {busy && <div style={{ fontSize: 12, color: C.textDim }}>{busy}</div>}
      {err && <div style={{ fontSize: 12, color: C.orange }}>{err}</div>}
      {rows && !busy && rows.length > 0 && (
        <div style={{ fontSize: 12, color: C.text }}>
          {changed.length === 0 ? `No difference on ${rows.length} recordings.` : `Different on ${changed.length} of ${rows.length} recordings:`}
        </div>
      )}
      {changed.map((r, i) => (
        <div key={i} style={{ fontSize: 12, color: C.textMuted, borderTop: `1px solid ${C.border}`, paddingTop: 6 }}>
          <div style={{ color: C.text }}>{r.label}</div>
          <div>{diffRef.fn ? diffRef.fn(r) : ""}</div>
        </div>
      ))}
    </div>
  );
}
