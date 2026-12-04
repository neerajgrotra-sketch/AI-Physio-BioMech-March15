"use client";

// components/session/CaptureOverlay.tsx
// "Record new" (docs/ARCHITECTURE.md D4, step 0b PR 3), on the session screen of a capture:
//   CaptureBanner: what is being recorded (the person's code, the script), the current attempt's instruction, which one
//     is next, ◀ ▶ to correct the count (it moves on by itself whenever the engine judges an attempt), and Finish.
//   CaptureCheck: at the end, the operator checks each planned attempt: as planned, didn't go as planned (and what was
//     done instead), or not done; extra attempts can be added. Saved as the recording's labels (app/api/session/labels).
// The rules are in lib/library/captureScripts.ts.

import { useState } from "react";
import type { Attempt, Fault } from "@/lib/testing/labels";
import { attemptTag, FAULT_TAG, labelRows, MARKABLE, stepText, type Check, type CaptureInfo } from "@/lib/library/captureScripts";

const RED = "#F85149";

/** Room the session screen leaves at the bottom for the banner (its height and its gap from the edge). */
export const CAPTURE_BAR_PX = 124;

/** v0.43.0: the video's state for the banner: filming now, and how much of the allowance is used. */
export type VideoUi = { filming: boolean; usedS: number; maxS: number };
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

export function CaptureBanner({ capture, planned, step, onStep, onFinish, canFinish, video }: {
  capture: CaptureInfo; planned: Attempt[]; step: number; onStep: (n: number) => void; onFinish: () => void; canFinish: boolean;
  video?: VideoUi | null;
}) {
  const n = planned.length;
  const cur = n ? planned[Math.min(step, n - 1)] : null;
  const done = n > 0 && step >= n;
  return (
    <div role="status" style={{
      position: "fixed", left: "50%", bottom: 14, transform: "translateX(-50%)", zIndex: 40, width: "min(760px, calc(100vw - 24px))",
      background: "rgba(20,26,46,0.96)", border: `2px solid ${RED}`, borderRadius: 16, padding: "12px 16px", color: "#EEF2FF",
      display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap", boxShadow: "0 10px 30px rgba(0,0,0,0.45)", fontFamily: "inherit",
    }}>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 2, minWidth: 74 }}>
        <span style={{ display: "flex", alignItems: "center", gap: 6, color: RED, fontWeight: 800, fontSize: 12, letterSpacing: "0.08em" }}>
          <span style={{ width: 10, height: 10, borderRadius: 5, background: RED, animation: "capBlink 1.2s infinite" }} /> REC
        </span>
        <span style={{ fontFamily: "ui-monospace, monospace", fontSize: 12, color: "#AEB8D6" }}>{capture.subjectCode}</span>
        {video && (
          <span title={video.filming ? "Filming now (only the calibration and the attempts are filmed)" : "Video paused between attempts"}
            style={{ fontFamily: "ui-monospace, monospace", fontSize: 12, color: video.filming ? "#FFB4AE" : "#8B95B5", whiteSpace: "nowrap" }}>
            🎥 {mmss(video.usedS)} / {mmss(video.maxS)}
          </span>
        )}
      </div>
      <div style={{ flex: "1 1 260px", minWidth: 0 }}>
        {cur ? (
          <>
            <div style={{ fontSize: 13, color: "#AEB8D6", fontWeight: 700, letterSpacing: "0.04em" }}>
              {done ? `ALL ${n} ATTEMPTS DONE` : `ATTEMPT ${step + 1} OF ${n}`}
            </div>
            <div style={{ fontSize: 20, fontWeight: 800, lineHeight: 1.25 }}>
              {done ? "Press Finish, then check each attempt." : stepText(cur)}
            </div>
            {!done && step + 1 < n && <div style={{ fontSize: 13, color: "#8B95B5", marginTop: 2 }}>Next: {stepText(planned[step + 1])}</div>}
          </>
        ) : (
          <div style={{ fontSize: 17, fontWeight: 700 }}>Free movement: no script. Press Finish when you are done.</div>
        )}
      </div>
      {n > 0 && (
        <div style={{ display: "flex", gap: 6, marginLeft: "auto" }}>
          <button aria-label="Previous attempt" onClick={() => onStep(Math.max(0, step - 1))} style={navBtn}>◀</button>
          <button aria-label="Next attempt" onClick={() => onStep(Math.min(n, step + 1))} style={navBtn}>▶</button>
        </div>
      )}
      <button onClick={onFinish} disabled={!canFinish} style={{
        background: RED, color: "white", border: "none", borderRadius: 12, padding: "12px 16px", fontSize: 16, fontWeight: 800,
        cursor: canFinish ? "pointer" : "default", opacity: canFinish ? 1 : 0.5, whiteSpace: "nowrap",
      }}>■ Finish</button>
      <style>{`@keyframes capBlink { 0%, 60% { opacity: 1 } 61%, 100% { opacity: 0.2 } }`}</style>
    </div>
  );
}

const navBtn: React.CSSProperties = {
  background: "rgba(255,255,255,0.08)", color: "#EEF2FF", border: "1px solid rgba(255,255,255,0.16)", borderRadius: 10,
  width: 42, height: 42, fontSize: 16, cursor: "pointer",
};

type Status = { kind: "idle" } | { kind: "saving"; msg: string } | { kind: "saved"; n: number } | { kind: "none" } | { kind: "error"; msg: string };

/** Leave the finished capture: close the tab Record new opened, else go back to the admin. */
function leave() {
  window.close();
  setTimeout(() => { window.location.assign("/admin"); }, 300);
}

export function CaptureCheck({ capture, planned, sessionId, index, reached }: {
  capture: CaptureInfo; planned: Attempt[]; sessionId: string; index: number;
  /** v0.42.2: attempts the session got to (the banner's step); the rest start as "Not done". */
  reached?: number;
}) {
  const [checks, setChecks] = useState<Check[]>(() => planned.map((_, i) => (reached != null && i >= reached ? { kind: "skipped" } : { kind: "planned" })));
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const free = planned.length === 0;
  const set = (i: number, c: Check) => setChecks((cs) => cs.map((x, k) => (k === i ? c : x)));
  const different = (i: number): Extract<Check, { kind: "different" }> => {
    const c = checks[i];
    if (c?.kind === "different") return c;
    const p = planned[i];
    return { kind: "different", reached: p?.reached ?? true, held: p?.held ?? true, faults: [...(p?.faults ?? [])].filter((f) => f !== "too_low" && f !== "hold") };
  };

  const save = async () => {
    const rows = labelRows(planned, checks);
    // v0.42.2 (the owner: ended early, every attempt "Not done", and the card had no way out): nothing to label is a
    // finish, not an error.
    if (!rows.length) { setStatus({ kind: "none" }); return; }
    // The recording may still be uploading: try for up to a minute.
    for (let tryNo = 0; tryNo < 12; tryNo++) {
      setStatus({ kind: "saving", msg: tryNo ? "Waiting for the recording to finish uploading…" : "Saving…" });
      try {
        const r = await fetch("/api/session/labels", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sessionId, index, rows }) });
        if (r.ok) { setStatus({ kind: "saved", n: rows.length }); return; }
        const err = await r.json().catch(() => ({}));
        if (!(r.status === 409 && err?.error === "not_yet")) { setStatus({ kind: "error", msg: err?.error ?? `HTTP ${r.status}` }); return; }
      } catch (e) { setStatus({ kind: "error", msg: e instanceof Error ? e.message : String(e) }); return; }
      await new Promise((res) => setTimeout(res, 5000));
    }
    setStatus({ kind: "error", msg: "The recording didn't arrive. It may not have been saved (see the log)." });
  };

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="capTitle" style={{
      position: "fixed", inset: 0, zIndex: 60, background: "rgba(5,8,18,0.82)", display: "flex", alignItems: "flex-start",
      justifyContent: "center", padding: "24px 12px", overflowY: "auto",
    }}>
      <div style={{ width: "100%", maxWidth: 760, background: "#141A2E", border: "1px solid rgba(255,255,255,0.1)", borderRadius: 20, padding: 24, color: "#EEF2FF", display: "flex", flexDirection: "column", gap: 14 }}>
        <div>
          <div id="capTitle" style={{ fontSize: 24, fontWeight: 800 }}>Recording finished</div>
          <div style={{ fontSize: 14, color: "#AEB8D6", marginTop: 4 }}>
            {capture.subjectCode} · {free ? "free movement, saved unlabelled" : "check each attempt: did it go as the script planned?"}
          </div>
        </div>

        {!free && status.kind !== "saved" && status.kind !== "none" && (
          <>
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {checks.map((c, i) => {
                const p = planned[i];
                const d = c.kind === "different" ? c : null;
                return (
                  <div key={i} style={{ background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.08)", borderRadius: 12, padding: "10px 12px" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                      <span style={{ fontWeight: 800, minWidth: 26 }}>{i + 1}</span>
                      <span style={{ flex: 1, minWidth: 140, fontSize: 15 }}>{p ? attemptTag(p) : "Extra attempt"}</span>
                      {p && <Choice on={c.kind === "planned"} onClick={() => set(i, { kind: "planned" })}>✓ As planned</Choice>}
                      <Choice on={c.kind === "different"} warn onClick={() => set(i, different(i))}>{p ? "Didn't go as planned" : "What was done"}</Choice>
                      <Choice on={c.kind === "skipped"} onClick={() => set(i, { kind: "skipped" })}>Not done</Choice>
                    </div>
                    {d && (
                      <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 10, paddingLeft: 36 }}>
                        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                          <Chip on={d.reached && d.held && !d.faults.length} onClick={() => set(i, { ...d, reached: true, held: true, faults: [] })}>Clean</Chip>
                          <Chip on={!d.reached} onClick={() => set(i, { ...d, reached: !d.reached })}>Short of target</Chip>
                          <Chip on={d.reached && !d.held} onClick={() => set(i, { ...d, reached: true, held: !d.held })}>Not held</Chip>
                          {MARKABLE.map((f: Fault) => (
                            <Chip key={f} on={d.faults.includes(f)} onClick={() => set(i, { ...d, faults: d.faults.includes(f) ? d.faults.filter((x) => x !== f) : [...d.faults, f] })}>{FAULT_TAG[f]}</Chip>
                          ))}
                        </div>
                        <input value={d.note ?? ""} maxLength={300} onChange={(e) => set(i, { ...d, note: e.target.value })} placeholder="What happened (optional)"
                          style={{ background: "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.14)", borderRadius: 8, padding: "8px 10px", color: "#EEF2FF", fontSize: 14, fontFamily: "inherit" }} />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            <button onClick={() => setChecks((cs) => [...cs, { kind: "different", reached: true, held: true, faults: [] }])} style={{ ...quiet, alignSelf: "flex-start" }}>+ Add an attempt that wasn&apos;t in the script</button>
            <button onClick={save} disabled={status.kind === "saving"} style={{
              background: "#3FB950", color: "#08240F", border: "none", borderRadius: 14, padding: "14px 20px", fontSize: 18, fontWeight: 800,
              cursor: status.kind === "saving" ? "default" : "pointer", opacity: status.kind === "saving" ? 0.7 : 1,
            }}>{status.kind === "saving" ? status.msg : "Save the labels"}</button>
            <button onClick={() => setStatus({ kind: "none" })} disabled={status.kind === "saving"} style={{ ...quiet, alignSelf: "center" }}>Finish without labelling</button>
          </>
        )}
        {status.kind === "error" && <div style={{ color: RED, fontSize: 14 }}>Not saved: {status.msg}</div>}
        {(status.kind === "saved" || status.kind === "none" || free) && (
          <>
            <div style={{ fontSize: 16, lineHeight: 1.5 }}>
              {status.kind === "saved" ? `Saved: ${status.n} labelled attempt${status.n === 1 ? "" : "s"}. The recording is in the Movement Library.`
                : status.kind === "none" ? "No labels saved. Anything recorded stays in the Movement Library, unlabelled; a physio can still review it there."
                : "The recording is in the Movement Library."}
            </div>
            <button onClick={leave} style={{
              background: "#3FB950", color: "#08240F", border: "none", borderRadius: 14, padding: "14px 20px", fontSize: 18, fontWeight: 800, cursor: "pointer",
            }}>Close</button>
          </>
        )}
      </div>
    </div>
  );
}

function Choice({ on, warn, onClick, children }: { on: boolean; warn?: boolean; onClick: () => void; children: React.ReactNode }) {
  const col = warn ? "#E3B341" : "#3FB950";
  return (
    <button onClick={onClick} aria-pressed={on} style={{
      background: on ? `${col}22` : "transparent", color: on ? col : "#AEB8D6", border: `1px solid ${on ? col : "rgba(255,255,255,0.16)"}`,
      borderRadius: 999, padding: "6px 12px", fontSize: 13, fontWeight: 700, cursor: "pointer", fontFamily: "inherit",
    }}>{children}</button>
  );
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button onClick={onClick} aria-pressed={on} style={{
      background: on ? "#58A6FF26" : "transparent", color: on ? "#79B8FF" : "#AEB8D6", border: `1px solid ${on ? "#58A6FF" : "rgba(255,255,255,0.14)"}`,
      borderRadius: 8, padding: "5px 10px", fontSize: 13, cursor: "pointer", fontFamily: "inherit",
    }}>{children}</button>
  );
}

const quiet: React.CSSProperties = {
  background: "transparent", color: "#AEB8D6", border: "1px dashed rgba(255,255,255,0.2)", borderRadius: 10, padding: "8px 12px", fontSize: 14, cursor: "pointer", fontFamily: "inherit",
};
