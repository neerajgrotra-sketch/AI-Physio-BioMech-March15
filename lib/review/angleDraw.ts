// ============================================================
// lib/review/angleDraw.ts
// ============================================================
// Draws measured angles over a picture of the body (canvas, no React): an arc at each joint with its number, and a
// panel listing every reading with the number the app counts with (v0.74.0). Shared by the replay / Library review
// (components/admin/library/BodyView.tsx) and the live session camera (components/session/AngleOverlay.tsx).
// Points are already in canvas pixels (mirrored as the patient sees themselves).
// ============================================================

import { angleTone, type JointSpec, type Tone } from "@/lib/library/videoOverlay";
import { angleRows, readout, rowNotes, type AngleRow } from "@/lib/review/angleSet";
import { coachRows, reasonWordsFor, recentNotes, tickAngle, type CoachInfo, type Lines, type RepVerdict } from "@/lib/review/coachReadout";

export type Pt = { x: number; y: number; ok: boolean };
export const TONE: Record<Tone, string> = { below: "#94a3b8", rising: "#fbbf24", target: "#22c55e", none: "#64748b" };
const OTHER = "#e2e8f0";

export function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

/** Adds the hips' and shoulders' middles (the trunk's arc). */
export function withMiddles(pts: Map<string, Pt>): Map<string, Pt> {
  const mid = (a: string, b: string, name: string) => {
    const p = pts.get(a), q = pts.get(b);
    if (p && q) pts.set(name, { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2, ok: p.ok && q.ok });
  };
  mid("left_hip", "right_hip", "mid_hip"); mid("left_shoulder", "right_shoulder", "mid_shoulder");
  return pts;
}

/** Where a joint's arc is: the joint, the reference direction's angle `a1` and the limb `d` away (signed, canvas
 *  radians), and its radius. Null when the joint or either arm isn't seen. */
export function arcGeom(pts: Map<string, Pt>, j: JointSpec, unit: number): { p: Pt; a1: number; d: number; r: number; f: { x: number; y: number } } | null {
  const p = pts.get(j.at); if (!p || !p.ok) return null;
  const dir = (name: string): { x: number; y: number } | null => {
    if (name === "down") return { x: 0, y: 1 };
    if (name === "up") return { x: 0, y: -1 };
    const q = pts.get(name); if (!q || !q.ok) return null;
    const dx = q.x - p.x, dy = q.y - p.y, n = Math.hypot(dx, dy);
    return n > 1 ? { x: dx / n, y: dy / n } : null;
  };
  const f = dir(j.from), t = dir(j.to); if (!f || !t) return null;
  const a1 = Math.atan2(f.y, f.x);
  let d = Math.atan2(t.y, t.x) - a1;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return { p, a1, d, r: unit * 9, f };
}

/** One arc at a joint with its number (`label` overrides the plain degrees). */
export function arc(ctx: CanvasRenderingContext2D, pts: Map<string, Pt>, j: JointSpec, v: number | null, col: string, unit: number, label?: string) {
  const g = arcGeom(pts, j, unit); if (!g) return;
  const { p, a1, d, r, f } = g;
  // The reference line (straight down or up) when it isn't a body segment.
  if (j.from === "down" || j.from === "up") {
    ctx.setLineDash([unit * 1.5, unit * 1.5]); ctx.strokeStyle = "rgba(248,250,252,0.7)"; ctx.lineWidth = unit * 0.6;
    ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x + f.x * r * 1.5, p.y + f.y * r * 1.5); ctx.stroke(); ctx.setLineDash([]);
  }
  ctx.fillStyle = col + "40"; ctx.strokeStyle = col; ctx.lineWidth = unit * 0.8;
  ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.arc(p.x, p.y, r, a1, a1 + d, d < 0); ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.arc(p.x, p.y, r, a1, a1 + d, d < 0); ctx.stroke();
  if (v == null) return;
  // The number just outside the arc, along its middle.
  const am = a1 + d / 2, lx = p.x + Math.cos(am) * r * 1.75, ly = p.y + Math.sin(am) * r * 1.75;
  const fs = Math.round(unit * 5.5);
  ctx.font = `700 ${fs}px ui-sans-serif, system-ui, sans-serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  const text = label ?? `${Math.round(v)}°`;
  const w = ctx.measureText(text).width + fs * 0.6;
  ctx.fillStyle = "rgba(15,23,42,0.8)"; roundRect(ctx, lx - w / 2, ly - fs * 0.7, w, fs * 1.4, fs * 0.3); ctx.fill();
  ctx.fillStyle = col; ctx.fillText(text, lx, ly + 1);
  ctx.textBaseline = "alphabetic";
}

const TICK = {
  target: { col: "#22c55e", width: 1.1, dash: [] as number[], from: 0.55, to: 1.45 },
  start: { col: "rgba(226,232,240,0.85)", width: 0.6, dash: [1, 1], from: 0.7, to: 1.25 },
  finish: { col: "rgba(148,163,184,0.85)", width: 0.6, dash: [1, 1], from: 0.7, to: 1.25 },
  stretch: { col: "#60a5fa", width: 0.7, dash: [1.5, 1], from: 0.6, to: 1.35 },
  ceiling: { col: "#f87171", width: 1, dash: [], from: 0.55, to: 1.45 },
};

/** The coach's lines drawn as ticks on a joint's arc, at the measured scale (so a limb drawn short of the target
 *  tick has not reached it by the app's measure). `fallback`: the direction to use when the limb lies on the reference
 *  line; `force` uses it always (the trunk: the side being leaned to). */
export function ticks(ctx: CanvasRenderingContext2D, pts: Map<string, Pt>, j: JointSpec, unit: number,
  c: { lines: Lines; stretch: number | null; ceiling: number | null }, fallback: 1 | -1, force = false) {
  const g = arcGeom(pts, j, unit); if (!g) return;
  const d = force ? 0 : g.d;
  const draw = (value: number, k: keyof typeof TICK) => {
    const s = TICK[k];
    const a = tickAngle(g.a1, d, value, fallback);
    ctx.setLineDash(s.dash.map((x) => x * unit)); ctx.strokeStyle = s.col; ctx.lineWidth = unit * s.width;
    ctx.beginPath();
    ctx.moveTo(g.p.x + Math.cos(a) * g.r * s.from, g.p.y + Math.sin(a) * g.r * s.from);
    ctx.lineTo(g.p.x + Math.cos(a) * g.r * s.to, g.p.y + Math.sin(a) * g.r * s.to);
    ctx.stroke();
  };
  draw(c.lines.finish, "finish"); draw(c.lines.start, "start");
  if (c.stretch != null) draw(c.stretch, "stretch");
  if (c.ceiling != null) draw(c.ceiling, "ceiling");
  draw(c.lines.target, "target");
  ctx.setLineDash([]);
}

export type Readings = {
  rows: AngleRow[];
  values: Array<number | null>;
  /** The number the app counts with now, and its lines. */
  metric: number | null;
  lines: { start: number; target: number } | null;
  /** Per row, a short note after the number ("3D" / "2D" for an elbow). */
  notes?: Array<string | null>;
  /** v0.75.0: what the coach works to now (the lines, the stage, the last verdict), drawn as ticks on the counted
   *  joints and as rows in the panel. */
  coach?: CoachInfo | null;
  /** The exercise, for the fault's words and the side a side bend leans to. */
  slug?: string;
  /** A side bend's side being leaned to now (the target is for it). */
  bendSide?: "left" | "right" | null;
};

/** The middle of the seen shoulders and hips, x only (the hands move with every lift; the torso doesn't). */
export function torsoX(pts: Map<string, Pt>): number | null {
  const xs = ["left_shoulder", "right_shoulder", "left_hip", "right_hip"].map((k) => pts.get(k)).filter((p): p is Pt => !!p && p.ok).map((p) => p.x);
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
}

/** Hysteresis for the live panel's side (v0.87.2, run A-25DE63B1): the torso's middle must pass the picture's centre by
 *  this share of its width before the panel moves to the other side. */
export const SIDE_SWITCH = 0.12;

/** Which side of the picture the live panel sits on: the side the torso isn't on. `torsoX` is the middle of the
 *  shoulders and hips only (in the box's units, null when not seen). It averaged every point seen, the raised hand too,
 *  so a patient sitting near the middle moved it across with each lift and the panel jumped sides every rep. Pure. */
export function panelSide(prev: "left" | "right" | null, torsoX: number | null, box: { x: number; w: number }): "left" | "right" {
  if (torsoX === null) return prev ?? "left";
  const mid = box.x + box.w / 2;
  const off = (torsoX - mid) / box.w; // < 0: the torso is on the left half
  if (prev === null) return off < 0 ? "right" : "left";
  if (prev === "left" && off < -SIDE_SWITCH) return "right";
  if (prev === "right" && off > SIDE_SWITCH) return "left";
  return prev;
}

/** The arcs at every joint and the panel of readings. `corner`: where the panel sits ("top-left"; "side-middle": half
 *  way down, on the side of the picture the body isn't on; "left-middle" / "right-middle": half way down on that side,
 *  chosen by the caller with `panelSide`). */
export function drawReadings(ctx: CanvasRenderingContext2D, pts: Map<string, Pt>, r: Readings, unit: number,
  box: { x: number; y: number; w: number; h: number }, corner: "top-left" | "side-middle" | "left-middle" | "right-middle" = "top-left") {
  const toneOf = (v: number | null) => (r.lines ? TONE[angleTone(v, r.lines)] : OTHER);
  r.rows.forEach((row, i) => {
    const v = r.values[i] ?? null;
    const col = row.counted && row.kind !== "trunk" ? toneOf(v) : row.kind === "trunk" ? toneOf(v === null ? null : Math.abs(v)) : OTHER;
    arc(ctx, pts, row, v, col, unit, v === null ? undefined : readout(row, v));
    if (r.coach && row.counted) {
      // From straight down, the patient's right arm goes to the screen's right (mirrored): the angle decreases.
      const trunk = row.kind === "trunk";
      const fb: 1 | -1 = trunk ? (r.bendSide === "left" ? -1 : 1) : row.side === "left" ? 1 : -1;
      ticks(ctx, pts, row, unit, r.coach, fb, trunk);
    }
  });
  // The panel: the counted number large, then each reading.
  const fs = Math.round(Math.max(10, box.h / 34));
  const big = Math.round(fs * 2);
  const lineH = fs * 1.45;
  const pad = fs * 0.7;
  ctx.font = `600 ${fs}px ui-sans-serif, system-ui, sans-serif`;
  let wLabel = 0, wVal = 0;
  r.rows.forEach((row, i) => {
    wLabel = Math.max(wLabel, ctx.measureText(row.short).width);
    wVal = Math.max(wVal, ctx.measureText(readout(row, r.values[i] ?? null) + (r.notes?.[i] ? `  ${r.notes[i]}` : "")).width);
  });
  const cRows = r.coach ? coachRows(r.coach, reasonWordsFor(r.slug ?? "")) : [];
  const cfs = Math.round(fs * 0.85), cLineH = cfs * 1.45;
  ctx.font = `600 ${cfs}px ui-sans-serif, system-ui, sans-serif`;
  const wCoach = cRows.reduce((m, c) => Math.max(m, ctx.measureText(c.text).width), 0);
  const w = Math.max(wLabel + wVal + fs * 1.2, big * 3.6, wCoach) + pad * 2;
  const coachH = cRows.length ? fs * 0.6 + cRows.length * cLineH : 0;
  const h = pad * 2 + big * 1.05 + fs * 1.3 + r.rows.length * lineH + coachH;
  const seen = [...pts.values()].filter((p) => p.ok);
  const bodyX = seen.length ? seen.reduce((a, p) => a + p.x, 0) / seen.length : box.x;
  const right = corner === "right-middle" || (corner === "side-middle" && bodyX < box.x + box.w / 2);
  const x = right ? box.x + box.w - w - 8 : box.x + 8;
  const y = corner === "top-left" ? box.y + 8 : box.y + Math.max(8, (box.h - h) / 2);
  ctx.fillStyle = "rgba(15,23,42,0.8)"; roundRect(ctx, x, y, w, h, 8); ctx.fill();
  ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
  ctx.font = `700 ${big}px ui-sans-serif, system-ui, sans-serif`;
  ctx.fillStyle = toneOf(r.metric);
  ctx.fillText(r.metric == null ? "—" : `${Math.round(r.metric)}°`, x + pad, y + pad + big * 0.85);
  ctx.font = `500 ${Math.round(fs * 0.85)}px ui-sans-serif, system-ui, sans-serif`;
  ctx.fillStyle = "#cbd5e1";
  ctx.fillText(r.lines ? `counted · target ${Math.round(r.lines.target)}°` : "counted", x + pad, y + pad + big * 1.05 + fs * 0.9);
  r.rows.forEach((row, i) => {
    const ly = y + pad + big * 1.05 + fs * 1.3 + (i + 1) * lineH - fs * 0.35;
    const v = r.values[i] ?? null;
    ctx.font = `${row.counted ? 700 : 500} ${fs}px ui-sans-serif, system-ui, sans-serif`;
    ctx.fillStyle = row.counted ? "#f8fafc" : "#cbd5e1";
    ctx.textAlign = "left"; ctx.fillText(row.short, x + pad, ly);
    ctx.textAlign = "right";
    const note = r.notes?.[i];
    if (note) {
      ctx.font = `500 ${Math.round(fs * 0.75)}px ui-sans-serif, system-ui, sans-serif`; ctx.fillStyle = "#94a3b8";
      ctx.fillText(note, x + w - pad, ly);
    }
    const nw = note ? ctx.measureText(note).width + fs * 0.5 : 0;
    ctx.font = `700 ${fs}px ui-sans-serif, system-ui, sans-serif`;
    ctx.fillStyle = row.counted ? toneOf(row.kind === "trunk" && v !== null ? Math.abs(v) : v) : OTHER;
    ctx.fillText(readout(row, v), x + w - pad - nw, ly);
  });
  // The coach's rows under a thin rule.
  if (cRows.length) {
    const top = y + pad + big * 1.05 + fs * 1.3 + r.rows.length * lineH + fs * 0.3;
    ctx.strokeStyle = "rgba(148,163,184,0.35)"; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(x + pad, top); ctx.lineTo(x + w - pad, top); ctx.stroke();
    const COL = { lines: "#e2e8f0", extra: "#93c5fd", stage: "#fbbf24", ok: "#22c55e", bad: "#f87171", change: "#c4b5fd" } as const;
    ctx.textAlign = "left";
    cRows.forEach((c, i) => {
      ctx.font = `${c.tone === "ok" || c.tone === "bad" || c.tone === "stage" ? 700 : 500} ${cfs}px ui-sans-serif, system-ui, sans-serif`;
      ctx.fillStyle = c.tone === "stage" && !/^Holding|^Hold paused/.test(c.text) ? "#cbd5e1" : COL[c.tone];
      ctx.fillText(c.text, x + pad, top + (i + 1) * cLineH - cfs * 0.2);
    });
  }
  ctx.textAlign = "left";
}

/** The readings for frame i of a replay (`replayRecording`'s `readings`, `elbow3d`, `metric`, and since v0.75.0 its
 *  `coach`, `verdicts` and `lineNotes` with the prescription's rep target, hold, stretch and ceiling). */
export function readingsAt(slug: string, a: {
  readings: Array<Array<number | null>>; elbow3d: Array<{ right: boolean; left: boolean }>; metric: Array<number | null>;
  lines: { start: number; target: number }; t?: number[];
  coach?: Array<{ lines: Lines; phase: string; held: number | null; reps: number; bend?: "left" | "right" | null }>;
  verdicts?: RepVerdict[]; lineNotes?: Array<{ t: number; text: string }>;
  plan?: { repTarget: number; holdMs: number | null; stretch: number | null; ceiling: number | null };
}, i: number): Readings | null {
  const rows = angleRows(slug);
  if (!rows.length) return null;
  const c = a.coach?.[i];
  const t = a.t?.[i];
  let coach: CoachInfo | null = null;
  if (c && a.plan && t !== undefined) {
    const last = [...(a.verdicts ?? [])].reverse().find((v) => v.t <= t) ?? null;
    coach = {
      phase: c.phase, repCount: c.reps, repTarget: a.plan.repTarget, lines: c.lines, stretch: a.plan.stretch, ceiling: a.plan.ceiling,
      held: c.held, holdNeed: a.plan.holdMs, last, changes: recentNotes(a.lineNotes ?? [], t),
    };
  }
  return {
    rows, values: a.readings[i] ?? rows.map(() => null), metric: a.metric[i] ?? null,
    lines: c ? { start: c.lines.start, target: c.lines.target } : a.lines, notes: rowNotes(rows, a.elbow3d[i]),
    coach, slug, bendSide: c?.bend ?? null,
  };
}
