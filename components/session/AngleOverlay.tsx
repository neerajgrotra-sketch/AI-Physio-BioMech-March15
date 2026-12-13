"use client";

// ============================================================
// components/session/AngleOverlay.tsx: every measured angle on the live camera (v0.74.0)
// ============================================================
// Coach Lab "Show the measured angles (for checking)" (`showAnglesLive`, off by default; for testing and validation,
// not patients). Draws, every frame and for every exercise, an arc and number at each joint the exercise is measured
// at, both sides (lib/review/angleSet.ts: both shoulders and the worked elbow, both knees, the trunk's lean), and a
// panel on the left with the number the repetitions are counted with and every reading, so someone holding a
// goniometer can compare in the moment. Its own canvas at the picture's real size (the ghost canvas is 640 x 480
// stretched, which would stretch the text). Mirrored like the preview. Reads the loop's live getters, not React state.
// ============================================================

import { useEffect, useRef } from "react";
import type { PoseFrame } from "@/lib/types/pose";
import type { ExercisePrescription } from "@/lib/types/exercise";
import { angleRows, angleValues, rowNotes } from "@/lib/review/angleSet";
import { drawReadings, panelSide, torsoX, withMiddles, type Pt } from "@/lib/review/angleDraw";
import { bendSideOf, heldMs, LineWatch, type RepVerdict } from "@/lib/review/coachReadout";
import type { RuntimeRepState } from "@/lib/engine/runtimeTypes";
import { getEffectiveActiveMetricValue } from "@/lib/interpreter/movementInterpreter";

type Arm = { elbowDeg: number | null } | null;

export default function AngleOverlay({ frameRef, getFeatures, getWorld3D, getPrescription, getCoachState }: {
  frameRef: { current: PoseFrame | null };
  getFeatures: () => unknown;
  getWorld3D: () => { right: Arm; left: Arm };
  getPrescription: () => ExercisePrescription | null;
  /** v0.75.0: the rep state and the last judged rep, for the coach's lines, stage and verdict beside the angles. */
  getCoachState?: () => { rep: RuntimeRepState | null; last: RepVerdict | null };
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const live = useRef({ getFeatures, getWorld3D, getPrescription, getCoachState });
  live.current = { getFeatures, getWorld3D, getPrescription, getCoachState };
  // Moves of the lines (calibration, the resting place, an eased target), noted per exercise.
  const moves = useRef<{ for: ExercisePrescription | null; watch: LineWatch }>({ for: null, watch: new LineWatch() });
  // The panel's side, kept steady (panelSide): it moved with the raised hand and jumped sides every rep (v0.87.2).
  const side = useRef<"left" | "right" | null>(null);

  useEffect(() => {
    let raf = 0;
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const cv = ref.current; if (!cv) return;
      const W = cv.clientWidth, H = cv.clientHeight;
      if (W < 2 || H < 2) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
      const ctx = cv.getContext("2d"); if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      const { getFeatures: gf, getWorld3D: gw, getPrescription: gp, getCoachState: gc } = live.current;
      const p = gp();
      const slug = p?.id ?? null;
      if (!p || !slug) return;
      const rows = angleRows(slug);
      if (!rows.length) return;
      const frame = frameRef.current;
      const seen = !!frame?.personDetected;
      const f = seen ? (gf() as Record<string, unknown> | null) : null;
      const w3 = seen ? gw() : null;
      const pts = new Map<string, Pt>();
      if (seen && frame) {
        for (const [name, l] of Object.entries(frame.landmarks as Record<string, { x: number; y: number; score?: number | null } | undefined>)) {
          if (l && typeof l.x === "number") pts.set(name, { x: (1 - l.x) * W, y: l.y * H, ok: (l.score ?? 0) >= 0.35 });
        }
        withMiddles(pts);
      }
      const metric = f ? getEffectiveActiveMetricValue(f as never, p) : null;
      const now = Date.now(); // the loop's clock (rep state times are Date.now())
      const lines = { start: p.startThreshold, target: p.targetThreshold, finish: p.finishThreshold ?? p.startThreshold };
      if (moves.current.for !== p) moves.current = { for: p, watch: new LineWatch() };
      moves.current.watch.update(now, lines);
      const cs = gc?.() ?? null;
      const coach = cs ? {
        phase: cs.rep?.phase ?? "ready", repCount: cs.rep?.repCount ?? 0, repTarget: p.repTarget, lines,
        stretch: p.brief?.stretch ?? null, ceiling: p.brief?.ceiling ?? null,
        held: cs.rep ? heldMs(cs.rep, now) : null, holdNeed: p.hold?.required ? p.hold.durationMs : null,
        last: cs.last, changes: moves.current.watch.recent(now),
      } : null;
      drawReadings(ctx, pts, {
        rows, values: angleValues(slug, f, w3), metric,
        lines: { start: p.startThreshold, target: p.targetThreshold },
        notes: rowNotes(rows, { right: w3?.right?.elbowDeg != null, left: w3?.left?.elbowDeg != null }),
        coach, slug, bendSide: bendSideOf(p.target.metric),
      }, Math.max(2, H / 110), { x: 0, y: 0, w: W, h: H }, (side.current = panelSide(side.current, torsoX(pts), { x: 0, w: W })) === "right" ? "right-middle" : "left-middle");
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [frameRef]);

  return <canvas ref={ref} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", pointerEvents: "none", display: "block" }} />;
}
