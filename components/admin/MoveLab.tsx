"use client";
// ============================================================
// components/admin/MoveLab.tsx — the move lab (docs/LEENA_SKELETON.md, PR B; v0.161.0)
// ============================================================
// The owner, 28 Dec 2026: "Ideally we should build the move lab and refrain from hard coding… simplify it first, test
// it and move to new design." Version 1 is the simplest thing that makes a move: the stick figure (the owner's
// permanent fall back look), turned with a slider; a slider for each joint, held inside normal range; key poses on a
// timeline; Play; save and load as JSON. No capture, no AI, no new looks yet. The draft is kept in this browser.
// ============================================================

import { useEffect, useMemo, useRef, useState } from "react";
import { C, Btn } from "@/components/admin/ui";
import { pointsOf, mirrorPose, type Pose } from "@/lib/pose/skeleton";
import { drawStick } from "@/lib/pose/stickFigure";
import {
  ANGLES, addKey, fromJSON, getAngle, lengthOf, newMove, poseAt, removeKey, setAngle, setKeyPose, setKeyTime,
  shown, startPose, toJSON, type Move,
} from "@/lib/pose/moves";

const DRAFT_KEY = "rehably.moveLab.draft";
const GROUPS = [...new Set(ANGLES.map((a) => a.group))];

function loadDraft(): Move {
  try {
    const t = typeof window !== "undefined" ? window.localStorage.getItem(DRAFT_KEY) : null;
    const r = t ? fromJSON(t) : null;
    if (r && "move" in r) return r.move;
  } catch { /* a broken draft starts fresh */ }
  return newMove();
}

export default function MoveLab() {
  const [move, setMove] = useState<Move>(() => newMove());
  const [sel, setSel] = useState(0);
  const [yaw, setYaw] = useState(35);
  const [playing, setPlaying] = useState(false);
  const [json, setJson] = useState("");
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const [open, setOpen] = useState<string>("Right arm");
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const loaded = useRef(false);

  // The draft is kept in this browser between visits.
  useEffect(() => { setMove(loadDraft()); loaded.current = true; }, []);
  useEffect(() => { if (loaded.current) window.localStorage.setItem(DRAFT_KEY, toJSON(move)); }, [move]);

  const key = move.keys[Math.min(sel, move.keys.length - 1)];
  const pose = key.pose;

  // Draw: the selected key, or the move playing.
  useEffect(() => {
    const cv = canvasRef.current;
    if (!cv) return;
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    let raf = 0;
    const t0 = performance.now();
    const draw = (p: Pose) => {
      ctx.fillStyle = "#141A2E";
      ctx.fillRect(0, 0, cv.width, cv.height);
      // The floor under the first key's feet (a move's feet don't jump), and a chair for a seated move.
      const scale = 108, floorPx = 470;
      const f0 = pointsOf(shown(move, move.keys[0].pose));
      const floorY = Math.max(f0.toe.r.y, f0.toe.l.y, f0.ankle.r.y, f0.ankle.l.y);
      ctx.strokeStyle = "#2A3350"; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(30, floorPx); ctx.lineTo(cv.width - 30, floorPx); ctx.stroke();
      drawStick(ctx, pointsOf(p), { yawDeg: yaw, scale, cx: cv.width / 2, cy: floorPx - (floorY - 1.55) * scale },
        { color: "#CFD6E6", highlight: "#3DDC97", highlightSide: "r",
          chair: move.posture === "seated" ? { seatY: 1.63, floorY, color: "#56607A" } : undefined });
    };
    if (!playing) { draw(shown(move, pose)); return; }
    const tick = () => { draw(poseAt(move, performance.now() - t0)); raf = requestAnimationFrame(tick); };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [pose, yaw, playing, move]);

  const setPose = (p: Pose) => setMove((m) => setKeyPose(m, sel, p));
  const say = (text: string, ok = true) => { setMsg({ text, ok }); window.setTimeout(() => setMsg(null), 3500); };

  const timeline = useMemo(() => move.keys.map((k, i) => ({ i, at: k.at })), [move.keys]);
  const len = lengthOf(move);

  const save = () => {
    const text = toJSON(move);
    setJson(text);
    const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url; a.download = `${move.name.replace(/[^a-z0-9]+/gi, "-").toLowerCase() || "move"}.json`; a.click();
    URL.revokeObjectURL(url);
    say("Saved: downloaded, and shown below to copy.");
  };
  const load = (text: string) => {
    const r = fromJSON(text);
    if ("error" in r) { say(r.error, false); return; }
    setMove(r.move); setSel(0); setPlaying(false); say(`Loaded "${r.move.name}" (${r.move.keys.length} key poses).`);
  };

  const card = { background: C.surface, border: `1px solid ${C.border}`, borderRadius: 12, padding: 18 } as const;
  const label = { fontSize: 11, fontWeight: 700, letterSpacing: "0.06em", color: C.textDim, textTransform: "uppercase" as const };

  return (
    <div data-testid="move-lab" style={{ ...card, display: "flex", flexDirection: "column", gap: 14 }}>
      <div>
        <div style={{ fontSize: 14, fontWeight: 700, color: C.text }}>Move lab</div>
        <div style={{ fontSize: 12, color: C.textMuted }}>
          Make a move for Leena from key poses: pick a key, set its joints with the sliders, add the next key, press Play.
          Every joint is held inside normal range. Saved moves are JSON; nothing here changes sessions yet.
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 16, alignItems: "start" }}>
        {/* The figure */}
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <div style={{ background: "#141A2E", borderRadius: 12, overflow: "hidden" }}>
            <canvas ref={canvasRef} width={480} height={500} data-testid="move-lab-canvas" aria-label="The stick figure showing the move" style={{ width: "100%", display: "block" }} />
          </div>
          <label style={{ fontSize: 12, color: C.textMuted, display: "flex", flexDirection: "column", gap: 4 }}>
            Turn: {yaw === 0 ? "facing" : Math.abs(yaw) === 90 ? "side on" : `${yaw}°`}
            <input aria-label="Turn" type="range" min={-90} max={90} step={5} value={yaw} onChange={(e) => setYaw(Number(e.target.value))} />
          </label>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" as const }}>
            <Btn small variant="primary" onClick={() => setPlaying((p) => !p)} disabled={move.keys.length < 2}>{playing ? "■ Stop" : "▶ Play"}</Btn>
            <Btn small onClick={() => setYaw(0)}>Facing</Btn>
            <Btn small onClick={() => setYaw(35)}>Three-quarter</Btn>
            <Btn small onClick={() => setYaw(90)}>Side on</Btn>
          </div>
          <div style={{ fontSize: 11, color: C.textDim }}>Green is the right side. Shown as a mirror, like the camera preview.</div>
        </div>

        {/* The move */}
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" as const }}>
            <input aria-label="Move name" value={move.name} onChange={(e) => setMove((m) => ({ ...m, name: e.target.value }))}
              style={{ flex: 1, minWidth: 140, padding: "6px 10px", border: `1px solid ${C.border}`, borderRadius: 6, fontSize: 13, fontFamily: "inherit" }} />
            <Btn small onClick={() => { setMove(newMove("New move", "standing")); setSel(0); setPlaying(false); }}>New standing</Btn>
            <Btn small onClick={() => { setMove(newMove("New move", "seated")); setSel(0); setPlaying(false); }}>New seated</Btn>
          </div>

          <div>
            <div style={label}>Key poses · {(len / 1000).toFixed(1)} s, then loops</div>
            <div data-testid="move-lab-keys" style={{ display: "flex", gap: 6, flexWrap: "wrap" as const, marginTop: 6 }}>
              {timeline.map(({ i, at }) => (
                <button key={i} onClick={() => { setSel(i); setPlaying(false); }} aria-pressed={i === sel}
                  style={{ padding: "5px 10px", borderRadius: 6, fontSize: 12, fontFamily: "inherit", cursor: "pointer",
                    border: `1px solid ${i === sel ? C.blue : C.border}`, background: i === sel ? C.blueDim : "transparent", color: C.text }}>
                  Key {i + 1} · {(at / 1000).toFixed(1)} s
                </button>
              ))}
            </div>
            <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" as const, marginTop: 8 }}>
              <Btn small onClick={() => { const r = addKey(move, sel); setMove(r.move); setSel(r.index); setPlaying(false); }}>+ Add key after</Btn>
              <Btn small variant="danger" onClick={() => { setMove((m) => removeKey(m, sel)); setSel((s) => Math.max(0, s - 1)); }} disabled={move.keys.length <= 1}>Delete key</Btn>
              <label style={{ fontSize: 12, color: C.textMuted, display: "flex", gap: 6, alignItems: "center" }}>
                At
                <input aria-label="Key time (seconds)" type="number" min={0} step={0.1} value={(key.at / 1000).toFixed(1)} disabled={sel === 0}
                  onChange={(e) => { const at = Number(e.target.value) * 1000; if (Number.isFinite(at)) { const m2 = setKeyTime(move, sel, at); setMove(m2); setSel(m2.keys.findIndex((k) => k.pose === key.pose)); } }}
                  style={{ width: 64, padding: "4px 6px", border: `1px solid ${C.border}`, borderRadius: 6, fontSize: 12 }} />
                s
              </label>
            </div>
          </div>

          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" as const }}>
            <Btn small onClick={() => setPose(mirrorPose(pose))}>⇆ Mirror pose</Btn>
            <Btn small onClick={() => setPose({ ...pose, l: { ...(pose.r ?? {}) } })}>Copy right to left</Btn>
            <Btn small onClick={() => setPose(startPose(move.posture))}>Reset pose</Btn>
          </div>
          <label style={{ fontSize: 12, color: C.textMuted, display: "flex", gap: 6, alignItems: "center" }}>
            <input type="checkbox" checked={!!move.plant} onChange={(e) => setMove((m) => ({ ...m, plant: e.target.checked || undefined }))} />
            Feet stay planted (the legs follow the hips, as in sit to stand)
          </label>

          {GROUPS.map((g) => (
            <div key={g} style={{ border: `1px solid ${C.border}`, borderRadius: 8 }}>
              <button onClick={() => setOpen((o) => (o === g ? "" : g))} aria-expanded={open === g}
                style={{ width: "100%", textAlign: "left" as const, padding: "8px 12px", background: "transparent", border: "none", fontSize: 13, fontWeight: 600, color: C.text, cursor: "pointer", fontFamily: "inherit" }}>
                {open === g ? "▾" : "▸"} {g}
              </button>
              {open === g && (
                <div style={{ padding: "0 12px 10px", display: "flex", flexDirection: "column", gap: 8 }}>
                  {ANGLES.filter((a) => a.group === g).map((a) => {
                    const v = getAngle(pose, a.path);
                    const worked = !!move.plant && /\.(hipFlex|kneeFlex|hipAbd)$/.test(a.path);
                    const t = a.unit === "torso";
                    return (
                      <label key={a.path} style={{ fontSize: 12, color: C.textMuted, display: "flex", flexDirection: "column", gap: 2 }}>
                        <span style={{ display: "flex", justifyContent: "space-between" }}><span>{a.label}</span><b style={{ color: C.text }}>{worked ? "follows the hips" : t ? v.toFixed(2) : `${Math.round(v)}°`}</b></span>
                        <input aria-label={`${g}: ${a.label}`} type="range" min={a.min} max={a.max} step={t ? 0.01 : 1} value={v} disabled={worked}
                          onChange={(e) => { setPlaying(false); setPose(setAngle(pose, a.path, Number(e.target.value))); }} />
                      </label>
                    );
                  })}
                </div>
              )}
            </div>
          ))}

          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" as const }}>
            <Btn small variant="primary" onClick={save}>Save (JSON)</Btn>
            <Btn small onClick={() => load(json)} disabled={!json.trim()}>Load from the box</Btn>
            <label style={{ fontSize: 12, color: C.textMuted, display: "flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
              <input type="file" accept="application/json,.json" aria-label="Load a move file" style={{ maxWidth: 180 }}
                onChange={async (e) => { const f = e.target.files?.[0]; if (f) load(await f.text()); e.target.value = ""; }} />
            </label>
          </div>
          <textarea aria-label="Move JSON" value={json} onChange={(e) => setJson(e.target.value)} rows={5} placeholder="Saved moves appear here; paste one here to load it."
            style={{ width: "100%", boxSizing: "border-box" as const, fontFamily: "ui-monospace, monospace", fontSize: 11, padding: 8, border: `1px solid ${C.border}`, borderRadius: 6 }} />
          {msg && <div role="status" style={{ fontSize: 12, color: msg.ok ? C.green : C.red }}>{msg.text}</div>}
        </div>
      </div>
    </div>
  );
}
