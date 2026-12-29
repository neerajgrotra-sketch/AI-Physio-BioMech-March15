"use client";
import { useEffect, useRef } from "react";
import { drawExampleCard } from "@/lib/pose/exampleCard";
import type { Figure } from "@/lib/exercises/movements/guide";
import { CHEER_MS, NO_MS, POINT_MS, WAVE_MS, cheerAt, gestureAt, noAt, pointAt, waveAt } from "@/lib/coach/leena";
import type { ExampleCardParams } from "@/lib/pose/exampleCard";
import { poseAt, type Move } from "@/lib/pose/moves";
import crossKnee from "@/lib/pose/library/cross-knee-raise.json";
import elbowKnee from "@/lib/pose/library/elbow-to-knee.json";

// v0.165.0: library moves shown on their own (?move=cross-knee-raise), through time, from three sides.
const MOVES_SHOWN: Record<string, Move> = { "cross-knee-raise": crossKnee as unknown as Move, "elbow-to-knee": elbowKnee as unknown as Move };
function MoveCell({ move, ms, yaw }: { move: Move; ms: number; yaw: number }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const c = ref.current; const ctx = c?.getContext("2d"); if (!c || !ctx) return;
    ctx.fillStyle = "#141A2E"; ctx.fillRect(0, 0, c.width, c.height);
    drawExampleCard({ ctx, W: c.width, H: c.height, full: true, armDeg: 0, targetDeg: 180, seated: false, side: "right", yawDeg: yaw,
      caption: "", title: "", rgb: { r: 96, g: 190, b: 250 }, character: "woman", pose: poseAt(move, ms, false) });
  }, [move, ms, yaw]);
  return <canvas ref={ref} width={150} height={165} style={{ display: "block", border: "2px solid #3DDC97", borderRadius: 4 }} />;
}
function MoveSheet({ name }: { name: string }) {
  const move = MOVES_SHOWN[name];
  if (!move) return <main style={{ color: "#fff" }}>No move called {name}</main>;
  const end = move.keys[move.keys.length - 1].at;
  const times = [0, 0.18, 0.38, 0.5, 0.72, 0.85].map((k) => Math.round(k * end));
  return (
    <main data-testid="sheet" style={{ background: "#0f1420", color: "#fff", fontFamily: "sans-serif", padding: 12, width: "max-content" }}>
      <div style={{ fontSize: 14, marginBottom: 8 }}>{(move as { name?: string }).name} through time; facing, three-quarter, side on.</div>
      {[0, 35, 90].map((yaw) => (
        <div key={yaw} style={{ display: "flex", gap: 4, marginBottom: 6 }}>
          {times.map((ms) => <MoveCell key={ms} move={move} ms={ms} yaw={yaw} />)}
        </div>
      ))}
    </main>
  );
}

// ?gestures=1: Leena's own gestures (PR D) at moments through each, facing and three-quarter.
type G = { label: string; seated?: boolean; at: (k: number) => Partial<ExampleCardParams> };
const G_ROWS: G[] = [
  { label: "Wave", at: (k) => ({ wave: waveAt(WAVE_MS * (0.08 + 0.12 * k)) }) },
  { label: "Wave, seated", seated: true, at: (k) => ({ wave: waveAt(WAVE_MS * (0.08 + 0.12 * k)) }) },
  { label: "No, no (left arm)", at: (k) => { const n = noAt(NO_MS * (0.1 + 0.13 * k)); return { wave: { lift: n.lift, swing: n.swing }, waveArm: "l", headShake: n.shake }; } },
  { label: "Point", at: (k) => ({ point: pointAt(POINT_MS * (0.03 + 0.07 * k)), gesture: gestureAt(0, 0) }) },
  { label: "Point, seated", seated: true, at: (k) => ({ point: pointAt(POINT_MS * (0.03 + 0.07 * k)), gesture: gestureAt(0, 0) }) },
  { label: "Cheer: claps", at: (k) => ({ cheer: cheerAt(1500 * (k / 6)) }) },
  { label: "Cheer: arms up", at: (k) => ({ cheer: cheerAt(1500 + (CHEER_MS - 1500) * (0.04 + 0.05 * k)) }) },
  { label: "Talking hands", at: (k) => ({ point: 0, gesture: gestureAt(700 * k, 1) }) },
  { label: "Talking hands, seated", seated: true, at: (k) => ({ point: 0, gesture: gestureAt(700 * k, 1) }) },
];
function GCell({ row, k, yaw, fromMoves }: { row: G; k: number; yaw: number; fromMoves: boolean }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const c = ref.current; const ctx = c?.getContext("2d"); if (!c || !ctx) return;
    ctx.fillStyle = "#141A2E"; ctx.fillRect(0, 0, c.width, c.height);
    drawExampleCard({ ctx, W: c.width, H: c.height, full: true, armDeg: 0, targetDeg: 180, seated: !!row.seated, side: "right", yawDeg: yaw,
      caption: "", title: "", rgb: { r: 96, g: 190, b: 250 }, showTargetLine: false, character: "woman", fromMoves, ...row.at(k) });
  }, [row, k, yaw, fromMoves]);
  return <canvas ref={ref} width={130} height={150} style={{ display: "block", border: `2px solid ${fromMoves ? "#3DDC97" : "#56607A"}`, borderRadius: 4 }} />;
}
function Gestures({ yaw }: { yaw: number }) {
  return (
    <main data-testid="sheet" style={{ background: "#0f1420", color: "#fff", fontFamily: "sans-serif", padding: 12, width: "max-content" }}>
      <div style={{ fontSize: 14, marginBottom: 8 }}>Leena&apos;s gestures. Grey border: today&apos;s drawing. Green: from moves. Moments through each.</div>
      {G_ROWS.map((row) => (
        <div key={row.label} style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 6 }}>
          <div style={{ width: 110, fontSize: 12 }}>{row.label}</div>
          {[0, 2, 4, 6].map((k) => (
            <div key={k} style={{ display: "flex", gap: 2, marginRight: 6 }}>
              <GCell row={row} k={k} yaw={yaw} fromMoves={false} />
              <GCell row={row} k={k} yaw={yaw} fromMoves />
            </div>
          ))}
        </div>
      ))}
    </main>
  );
}

type Row = { figure: Figure; label: string; target: number; rest: number; seated: boolean; side: "right" | "left" | "both"; character?: "woman" | "man" | "stick" };
const ROWS: Row[] = [
  { figure: "forward", label: "Arm raise, standing", target: 150, rest: 4, seated: false, side: "right" },
  { figure: "forward", label: "Arm raise, seated, man", target: 150, rest: 25, seated: true, side: "left", character: "man" },
  { figure: "forward", label: "Both arms, standing", target: 150, rest: 4, seated: false, side: "both" },
  { figure: "side", label: "Arm out, standing", target: 150, rest: 4, seated: false, side: "right" },
  { figure: "side", label: "Arm out, seated", target: 150, rest: 25, seated: true, side: "left" },
  { figure: "curl", label: "Bicep curl, standing", target: 130, rest: 0, seated: false, side: "right" },
  { figure: "curl", label: "Both arms curl, man", target: 130, rest: 0, seated: false, side: "both", character: "man" },
  { figure: "knee", label: "Seated knee extension", target: 180, rest: 90, seated: true, side: "right" },
  { figure: "stand", label: "Sit to stand", target: 1, rest: 0, seated: true, side: "right" },
  { figure: "bend", label: "Side bend right", target: 30, rest: 0, seated: false, side: "right" },
  { figure: "bend", label: "Side bend left, seated", target: 30, rest: 0, seated: true, side: "left" },
  { figure: "bend", label: "Side bend right, 15° (the library's target)", target: 15, rest: 0, seated: false, side: "right" },
  { figure: "raise", label: "Knee raise (new: moves only)", target: 85, rest: 0, seated: false, side: "right" },
  { figure: "raise", label: "Knee raise left, man", target: 85, rest: 0, seated: false, side: "left", character: "man" },
  { figure: "raise", label: "Knee raise, stick", target: 85, rest: 0, seated: false, side: "right", character: "stick" },
  { figure: "forward", label: "Stick figure", target: 150, rest: 4, seated: false, side: "right", character: "stick" },
];
const ALL_YAWS = [0, 35, 90];
const STAGES = [0, 0.5, 1];

function Cell({ row, yaw, stage, fromMoves }: { row: Row; yaw: number; stage: number; fromMoves: boolean }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const c = ref.current; const ctx = c?.getContext("2d"); if (!c || !ctx) return;
    ctx.fillStyle = "#141A2E"; ctx.fillRect(0, 0, c.width, c.height);
    drawExampleCard({ ctx, W: c.width, H: c.height, full: true, armDeg: row.rest + (row.target - row.rest) * stage, targetDeg: row.target,
      seated: row.seated, side: row.side, yawDeg: yaw, caption: "", title: "", rgb: { r: 96, g: 190, b: 250 }, movement: row.figure,
      character: row.character ?? "woman", fromMoves });
  }, [row, yaw, stage, fromMoves]);
  return <canvas ref={ref} width={150} height={165} style={{ display: "block", border: `2px solid ${fromMoves ? "#3DDC97" : "#56607A"}`, borderRadius: 4 }} />;
}

export default function FigureSheet() {
  // ?yaw=35 shows one angle (the sheet is too wide for all three).
  const q = typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("yaw") : null;
  const YAWS = q !== null ? [Number(q)] : ALL_YAWS;
  if (typeof window !== "undefined" && new URLSearchParams(window.location.search).get("gestures")) return <Gestures yaw={YAWS[0]} />;
  const moveQ = typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("move") : null;
  if (moveQ) return <MoveSheet name={moveQ} />;
  // ?only=bend shows one figure's rows.
  const only = typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("only") : null;
  return (
    <main data-testid="sheet" style={{ background: "#0f1420", color: "#fff", fontFamily: "sans-serif", padding: 12, width: "max-content" }}>
      <div style={{ fontSize: 14, marginBottom: 8 }}>Grey border: today&apos;s drawing. Green border: drawn from moves. Rest, half way, target; facing, three-quarter, side on.</div>
      {ROWS.filter((row) => !only || row.figure === only).map((row) => (
        <div key={row.label} style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 6 }}>
          <div style={{ width: 120, fontSize: 12 }}>{row.label}</div>
          {YAWS.map((yaw) => STAGES.map((stage) => (
            <div key={`${yaw}-${stage}`} style={{ display: "flex", gap: 2, marginRight: 6 }}>
              <Cell row={row} yaw={yaw} stage={stage} fromMoves={false} />
              <Cell row={row} yaw={yaw} stage={stage} fromMoves />
            </div>
          )))}
        </div>
      ))}
    </main>
  );
}
