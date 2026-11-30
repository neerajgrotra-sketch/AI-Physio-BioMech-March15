// ============================================================
// lib/pose/exampleCard.ts
// ============================================================
// The guide figure ("the physio"): a small 3D figure in a corner of the
// camera view that demonstrates the movement and, during the patient's
// rep, mirrors their arm against the target. The owner's plan:
//   - seen from any angle (`yawDeg`): side on (90), three-quarter (35, the
//     default: shows both "forward" and "how high"), or facing (0, used to
//     show "in front of you, not out to the side");
//   - seated on a chair or standing, like the patient;
//   - the same arm as the exercise, the other arm resting like theirs.
// It is drawn as a mirror image (the patient's right arm on the screen's
// right), like the camera preview, so it reads like a reflection.
// Draw only; no state. Body proportions in units of torso length.
// ============================================================

export type ExampleCardParams = {
  ctx: CanvasRenderingContext2D;
  W: number;
  H: number;
  /** The moving arm's elevation, from straight down (0) to overhead (180). */
  armDeg: number;
  targetDeg: number;
  seated: boolean;
  /** Which arm moves (both for bilateral). */
  side: "right" | "left" | "both";
  /** Side on: face screen-left (true) or right (false), as the patient does; default from `side`. */
  faceLeft?: boolean;
  /** 0 = facing, 35 = three-quarter, 90 = side on. */
  yawDeg: number;
  caption: string;
  rgb: { r: number; g: number; b: number };
  corner?: "bottom-left" | "bottom-right";
  /** Fill the whole canvas (the guide's own panel) instead of a corner card. */
  full?: boolean;
  /** v0.18.0: "side" raises the arm out to the side (abduction), in the body's plane; default forward.
   *  v0.19.0: "knee" straightens the knee (seated; armDeg is then the knee's interior angle, 90 bent .. 180
   *  straight), "stand" rises from the chair (armDeg is then how far up, 0 seated .. 1 standing). */
  movement?: "forward" | "side" | "knee" | "stand";
  /** Both arms: the left arm's own angle (the right uses armDeg), so the guide mirrors each arm. */
  armDegLeft?: number;
  /** The dotted target line from the shoulder (Coach Lab "Show the target line"); default on. */
  showTargetLine?: boolean;
};

type P3 = { x: number; y: number; z: number }; // x: patient's right (mirrored: screen right), y: down, z: forward

const rad = (d: number) => (d * Math.PI) / 180;

export function drawExampleCard(p: ExampleCardParams): void {
  const { ctx, W, H, armDeg, targetDeg, seated, side, caption, rgb } = p;
  const full = p.full === true;
  const cw = full ? W : Math.round(W * 0.25), ch = full ? H : Math.round(H * 0.44);
  const pad = 10;
  const x0 = full ? 0 : p.corner === "bottom-right" ? W - cw - pad : pad;
  const y0 = full ? 0 : H - ch - pad;
  // Text sizes: big in the panel, to be read from across the room.
  const titlePx = full ? Math.round(H * 0.032) : 12;
  const captionPx = full ? Math.round(H * 0.058) : 13;
  const col = (a: number) => `rgba(${rgb.r},${rgb.g},${rgb.b},${a})`;

  // Turn so the moving arm is on the near side when seen side on.
  // `faceLeft` (side on): the way the patient faces on screen, which wins (v0.22.1).
  const turn = p.faceLeft !== undefined ? (p.faceLeft ? -1 : 1) : side === "left" ? 1 : -1;
  const yaw = rad(p.yawDeg) * turn;
  const u = full ? ch / 4.4 : ch / 4.9;                                   // pixels per torso length
  const cx = x0 + cw / 2, topY = y0 + ch * 0.12;
  // Offsets that centre the figure in the card (set below, once its extent
  // is known: a seated figure is shorter and used to sit at the top).
  let ox = 0, oy = 0;
  const project = (q: P3) => ({
    x: cx + ox + (q.x * Math.cos(yaw) + q.z * Math.sin(yaw)) * u,
    y: topY + oy + q.y * u,
    depth: -q.x * Math.sin(yaw) + q.z * Math.cos(yaw),  // larger = nearer the viewer
  });

  // ── The body (torso length 1) ─────────────────────────────
  const legMove = p.movement === "knee";
  const standMove = p.movement === "stand";
  // Sit to stand: 0 seated .. 1 standing. The feet stay planted; the hips rise
  // forward over them and the trunk leans forward on the way (most at half way).
  const up = standMove ? Math.max(0, Math.min(1, armDeg)) : 0;
  const lean = standMove ? rad(35) * Math.sin(Math.PI * up) : 0;
  // Where the upper body goes: hips from the seat (0, 1.55, 0) to over the feet (0, 0.8, 0.75),
  // the rest turned forward by `lean` about the hips.
  const hipShift = { y: -0.75 * up, z: 0.75 * up };
  const trunk = (q: P3): P3 => {
    if (!standMove) return q;
    const dy = q.y - 1.55, dz = q.z; // relative to the hip centre on the seat
    const y = 1.55 + hipShift.y + dy * Math.cos(lean) - dz * Math.sin(lean);
    const z = hipShift.z + dz * Math.cos(lean) - dy * Math.sin(lean);
    return { x: q.x, y, z };
  };
  const shY = 0.55, hipY = shY + 1;
  const sh = { r: trunk({ x: 0.36, y: shY, z: 0 }), l: trunk({ x: -0.36, y: shY, z: 0 }) };
  const hip = { r: trunk({ x: 0.2, y: hipY, z: 0 }), l: trunk({ x: -0.2, y: hipY, z: 0 }) };
  const head: P3 = trunk({ x: 0, y: 0.15, z: 0.02 });
  const upper = 0.58, fore = 0.52, thigh = 0.75, shin = 0.75;
  const sideways = p.movement === "side";
  // Where a straight arm points at elevation e: forward (z), or out to the side (x, away from the body).
  const dir = (s: P3, e: number, out: boolean) => out
    ? { x: Math.sign(s.x) * Math.sin(e), y: Math.cos(e), z: 0 }
    : { x: 0, y: Math.cos(e), z: Math.sin(e) };
  const armPts = (s: P3, elev: number, restOnLap: boolean, out = false) => {
    const d = dir(s, rad(elev), out);
    const el = { x: s.x + d.x * upper, y: s.y + d.y * upper, z: s.z + d.z * upper };
    if (restOnLap) return { el, wr: { x: el.x * 0.8, y: el.y + 0.05, z: el.z + fore } }; // forearm along the thigh
    return { el, wr: { x: el.x + d.x * fore, y: el.y + d.y * fore, z: el.z + d.z * fore } };
  };
  const movingSide = (k: "r" | "l") => side === "both" || (side === "right" ? k === "r" : k === "l");
  const moving = (k: "r" | "l") => !legMove && !standMove && movingSide(k);
  const restDeg = seated ? 25 : 4;
  const arms = (["r", "l"] as const).map((k) =>
    moving(k)
      ? { k, ...armPts(sh[k], k === "l" && p.armDegLeft !== undefined ? p.armDegLeft : armDeg, false, sideways), moving: true }
      : { k, ...armPts(sh[k], standMove ? 12 : restDeg, seated && !standMove), moving: false }
  );
  const legs = (["r", "l"] as const).map((k) => {
    const h = hip[k];
    if (standMove) {
      // Feet planted, knees over them; only the hips move.
      const knee = { x: h.x, y: hipY, z: thigh };
      return { h, knee, ankle: { x: knee.x, y: knee.y + shin, z: knee.z }, moving: true };
    }
    const knee = seated ? { x: h.x, y: h.y, z: thigh } : { x: h.x, y: h.y + thigh, z: 0 };
    if (legMove && movingSide(k)) {
      // The knee's interior angle: 90 = shin straight down, 180 = leg straight out in front.
      const e = rad(Math.max(60, Math.min(185, k === "l" && p.armDegLeft !== undefined ? p.armDegLeft : armDeg)) - 90);
      return { h, knee, ankle: { x: knee.x, y: knee.y + Math.cos(e) * shin, z: knee.z + Math.sin(e) * shin }, moving: true };
    }
    const ankle = { x: knee.x, y: knee.y + shin, z: knee.z };
    return { h, knee, ankle, moving: false };
  });

  // Segments to draw, sorted far to near.
  type Seg = { a: P3; b: P3; w: number; style: "body" | "move" | "chair" };
  const segs: Seg[] = [];
  const mid = (a: P3, b: P3): P3 => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2 });
  if (seated || standMove) {
    const seatY = hipY + 0.08;
    const c = [[-0.35, 0.85], [0.35, 0.85], [0.35, -0.1], [-0.35, -0.1]].map(([x, z]) => ({ x, y: seatY, z }));
    for (let i = 0; i < 4; i++) segs.push({ a: c[i], b: c[(i + 1) % 4], w: 0.05, style: "chair" });
    for (const q of c) segs.push({ a: q, b: { ...q, y: seatY + 0.8 }, w: 0.05, style: "chair" });
    segs.push({ a: { x: -0.35, y: seatY, z: -0.1 }, b: { x: -0.35, y: seatY - 1.0, z: -0.15 }, w: 0.05, style: "chair" });
    segs.push({ a: { x: 0.35, y: seatY, z: -0.1 }, b: { x: 0.35, y: seatY - 1.0, z: -0.15 }, w: 0.05, style: "chair" });
    segs.push({ a: { x: -0.35, y: seatY - 1.0, z: -0.15 }, b: { x: 0.35, y: seatY - 1.0, z: -0.15 }, w: 0.05, style: "chair" });
  }
  segs.push({ a: mid(sh.r, sh.l), b: mid(hip.r, hip.l), w: 0.5, style: "body" });   // torso
  segs.push({ a: sh.r, b: sh.l, w: 0.14, style: "body" });
  segs.push({ a: hip.r, b: hip.l, w: 0.14, style: "body" });
  for (const L of legs) {
    segs.push({ a: L.h, b: L.knee, w: 0.17, style: standMove ? "move" : "body" });
    segs.push({ a: L.knee, b: L.ankle, w: 0.15, style: legMove && L.moving ? "move" : "body" });
  }
  for (const a of arms) {
    const s = sh[a.k];
    segs.push({ a: s, b: a.el, w: 0.14, style: a.moving ? "move" : "body" });
    segs.push({ a: a.el, b: a.wr, w: 0.12, style: a.moving ? "move" : "body" });
  }

  // Centre the figure (body and chair, raised arm included) between the
  // title and the caption.
  {
    const pts = segs.flatMap((sg) => [project(sg.a), project(sg.b)]).concat([project({ ...head, y: head.y - 0.3 })]);
    // Sit to stand: frame the standing figure too, so the guide doesn't jump as it rises.
    if (standMove) pts.push(project({ x: 0, y: 0.15 - 0.75 - 0.3, z: 0.75 }), project({ x: 0, y: hipY + shin + 0.1, z: 0 }));
    const minX = Math.min(...pts.map((q) => q.x)), maxX = Math.max(...pts.map((q) => q.x));
    const minY = Math.min(...pts.map((q) => q.y)), maxY = Math.max(...pts.map((q) => q.y));
    const areaTop = y0 + (full ? titlePx * 2.4 : 26), areaBottom = y0 + ch - (full ? captionPx * 2.2 : 26);
    oy = (areaTop + areaBottom) / 2 - (minY + maxY) / 2;
    ox = (x0 + cw / 2) - (minX + maxX) / 2;
  }

  ctx.save();
  // Card (in the panel: the panel's own colour, no border).
  ctx.fillStyle = full ? "#141A2E" : "rgba(10,14,30,0.8)";
  ctx.strokeStyle = "rgba(255,255,255,0.18)";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  (ctx as any).roundRect ? (ctx as any).roundRect(x0, y0, cw, ch, 12) : ctx.rect(x0, y0, cw, ch);
  ctx.fill();
  if (!full) ctx.stroke();
  ctx.save();
  ctx.beginPath(); ctx.rect(x0, y0, cw, ch); ctx.clip();
  ctx.fillStyle = "rgba(255,255,255,0.75)";
  ctx.font = `700 ${titlePx}px Inter, system-ui, sans-serif`;
  ctx.textAlign = "left";
  ctx.fillText("YOUR GUIDE", x0 + (full ? titlePx * 1.2 : 10), y0 + (full ? titlePx * 1.8 : 18));

  // Target: dashed line from the moving shoulder at the target angle (forward, or out to the side).
  const reached = standMove ? up >= 0.98
    : Math.min(armDeg, side === "both" && p.armDegLeft !== undefined ? p.armDegLeft : armDeg) >= targetDeg - 1;
  // Knee: the line runs from the knee along where the shin should point.
  for (const L of legs.filter((x) => legMove && x.moving && p.showTargetLine !== false)) {
    const e = rad(targetDeg - 90), len = shin * 1.15;
    const pk = project(L.knee), pt = project({ x: L.knee.x, y: L.knee.y + Math.cos(e) * len, z: L.knee.z + Math.sin(e) * len });
    ctx.setLineDash([u * 0.12, u * 0.1]);
    ctx.strokeStyle = col(0.8);
    ctx.lineWidth = Math.max(1.5, u * 0.05);
    ctx.beginPath(); ctx.moveTo(pk.x, pk.y); ctx.lineTo(pt.x, pt.y); ctx.stroke();
    ctx.setLineDash([]);
  }
  for (const a of arms.filter((x) => x.moving && p.showTargetLine !== false)) {
    const s = sh[a.k];
    const d = dir(s, rad(targetDeg), sideways), len = (upper + fore) * 1.08;
    const tgt = { x: s.x + d.x * len, y: s.y + d.y * len, z: s.z + d.z * len };
    const ps = project(s), pt = project(tgt);
    ctx.setLineDash([u * 0.12, u * 0.1]);
    ctx.strokeStyle = col(0.8);
    ctx.lineWidth = Math.max(1.5, u * 0.05);
    ctx.beginPath(); ctx.moveTo(ps.x, ps.y); ctx.lineTo(pt.x, pt.y); ctx.stroke();
    ctx.setLineDash([]);
  }

  // Body, far to near.
  const drawn = segs
    .map((sg) => ({ sg, d: (project(sg.a).depth + project(sg.b).depth) / 2 }))
    .sort((m, n) => m.d - n.d);
  const headP = project(head);
  let headDrawn = false;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const { sg, d } of drawn) {
    if (!headDrawn && d > headP.depth) {
      drawHead(); headDrawn = true;
    }
    const a = project(sg.a), b = project(sg.b);
    const far = d < -0.1;
    ctx.strokeStyle =
      sg.style === "chair" ? "rgba(235,240,255,0.22)"
      : sg.style === "move" ? (reached ? "rgba(63,185,80,1)" : col(1))
      : far ? "rgba(200,210,235,0.55)" : "rgba(235,240,255,0.92)";
    ctx.lineWidth = Math.max(1.5, sg.w * u);
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
  }
  if (!headDrawn) drawHead();
  function drawHead() {
    ctx.fillStyle = "rgba(235,240,255,0.95)";
    ctx.beginPath(); ctx.arc(headP.x, headP.y, u * 0.27, 0, Math.PI * 2); ctx.fill();
    // A nose, so you can see which way the figure faces.
    const nose = project({ x: 0, y: head.y + 0.02, z: 0.3 });
    ctx.strokeStyle = "rgba(235,240,255,0.95)";
    ctx.lineWidth = Math.max(1.5, u * 0.08);
    ctx.beginPath(); ctx.moveTo(headP.x, headP.y); ctx.lineTo(nose.x, nose.y); ctx.stroke();
  }
  ctx.restore();

  // Caption.
  ctx.fillStyle = "rgba(255,255,255,0.95)";
  ctx.font = `${full ? 800 : 600} ${captionPx}px Inter, system-ui, sans-serif`;
  ctx.textAlign = "center";
  ctx.fillText(caption, x0 + cw / 2, y0 + ch - (full ? captionPx * 0.8 : 10), cw - 20);
  ctx.restore();
}
