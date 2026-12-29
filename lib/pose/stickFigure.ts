// ============================================================
// lib/pose/stickFigure.ts
// ============================================================
// The stick figure drawn on the skeleton (docs/LEENA_SKELETON.md: the owner, 28 Dec 2026, "we should always keep an
// option to keep the stick figure as our fall back plan"). Lines and a head, nothing that can go wrong; the move lab
// (PR B) shows it, and Coach Lab will offer it as Leena's look. Seen from any angle (`yawDeg`: 0 facing, 90 side on),
// drawn as a mirror image like the camera preview (the patient's right on the screen's right), far parts first.
// ============================================================

import type { BodyPoints, P3 } from "./skeleton";

export type StickView = {
  /** 0 = facing, 90 = side on (turned to face the screen's left), -90 the other way. */
  yawDeg: number;
  /** Pixels per torso length, and where the pelvis is drawn. */
  scale: number;
  cx: number;
  cy: number;
};

export type Projected = { x: number; y: number; depth: number };

/** A point on the screen; `depth` larger is nearer the viewer. */
export function project(q: P3, v: StickView): Projected {
  const yaw = (v.yawDeg * Math.PI) / 180;
  return {
    x: v.cx + (q.x * Math.cos(yaw) + q.z * Math.sin(yaw)) * v.scale,
    y: v.cy + (q.y - 1.55) * v.scale,
    depth: -q.x * Math.sin(yaw) + q.z * Math.cos(yaw),
  };
}

/** The bones to draw, each with the side it belongs to ("c" the middle). */
export function bones(b: BodyPoints): { a: P3; b: P3; side: "r" | "l" | "c" }[] {
  const out: { a: P3; b: P3; side: "r" | "l" | "c" }[] = [
    { a: b.sh.r, b: b.sh.l, side: "c" },
    { a: b.hip.r, b: b.hip.l, side: "c" },
    { a: b.neck, b: b.head, side: "c" },
  ];
  // v0.163.0: the spine in its segments, so a side bend shows its curve.
  for (let i = 0; i + 1 < b.spine.length; i++) out.push({ a: b.spine[i], b: b.spine[i + 1], side: "c" });
  for (const k of ["r", "l"] as const) {
    out.push({ a: b.sh[k], b: b.el[k], side: k }, { a: b.el[k], b: b.wr[k], side: k },
      { a: b.hip[k], b: b.knee[k], side: k }, { a: b.knee[k], b: b.ankle[k], side: k }, { a: b.ankle[k], b: b.toe[k], side: k });
  }
  return out;
}

export type StickStyle = { color: string; highlight?: string; highlightSide?: "r" | "l" | "both"; width?: number;
  /** A plain chair under a seated figure: the seat's height and the floor's (torso-length y), drawn behind her. */
  chair?: { seatY: number; floorY: number; color: string } };

/** Draws the figure. Bones of `highlightSide` (the moving side) use `highlight`. */
export function drawStick(ctx: CanvasRenderingContext2D, b: BodyPoints, v: StickView, st: StickStyle): void {
  const w = st.width ?? Math.max(2, v.scale * 0.07);
  const items: { depth: number; draw: () => void }[] = bones(b).map((bn) => {
    const pa = project(bn.a, v), pb = project(bn.b, v);
    const hot = st.highlight && bn.side !== "c" && (st.highlightSide === "both" || st.highlightSide === bn.side);
    return {
      depth: (pa.depth + pb.depth) / 2,
      draw: () => {
        ctx.strokeStyle = hot ? st.highlight! : st.color;
        ctx.lineWidth = w;
        ctx.lineCap = "round";
        ctx.beginPath(); ctx.moveTo(pa.x, pa.y); ctx.lineTo(pb.x, pb.y); ctx.stroke();
      },
    };
  });
  if (st.chair) {
    // Seat corners (x across, z front to back), legs to the floor, and a back.
    const { seatY, floorY, color } = st.chair;
    const c: P3[] = [[-0.35, 0.6], [0.35, 0.6], [0.35, -0.15], [-0.35, -0.15]].map(([x, z]) => ({ x, y: seatY, z }));
    const lines: [P3, P3][] = [];
    for (let i = 0; i < 4; i++) lines.push([c[i], c[(i + 1) % 4]], [c[i], { ...c[i], y: floorY }]);
    lines.push([c[2], { ...c[2], y: seatY - 0.9 }], [c[3], { ...c[3], y: seatY - 0.9 }], [{ ...c[2], y: seatY - 0.9 }, { ...c[3], y: seatY - 0.9 }]);
    for (const [a, b2] of lines) {
      const pa = project(a, v), pb = project(b2, v);
      items.push({ depth: Math.min(pa.depth, pb.depth) - 0.3, draw: () => {
        ctx.strokeStyle = color; ctx.lineWidth = Math.max(1.5, w * 0.45); ctx.lineCap = "round";
        ctx.beginPath(); ctx.moveTo(pa.x, pa.y); ctx.lineTo(pb.x, pb.y); ctx.stroke();
      } });
    }
  }
  // The head: a circle, with a dot toward the way the face looks.
  const h = project(b.head, v), n = project(b.nose, v), r = v.scale * 0.17;
  items.push({ depth: h.depth, draw: () => {
    ctx.fillStyle = st.color;
    ctx.beginPath(); ctx.arc(h.x, h.y, r, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = st.highlight ?? "#fff";
    ctx.beginPath(); ctx.arc(h.x + (n.x - h.x) * 0.9, h.y + (n.y - h.y) * 0.9, r * 0.25, 0, Math.PI * 2); ctx.fill();
  } });
  items.sort((m, k) => m.depth - k.depth).forEach((it) => it.draw());
}
