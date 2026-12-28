"use client";
import { useEffect, useRef } from "react";
import { drawExampleCard } from "@/lib/pose/exampleCard";
import type { Figure } from "@/lib/exercises/movements/guide";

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
  return (
    <main data-testid="sheet" style={{ background: "#0f1420", color: "#fff", fontFamily: "sans-serif", padding: 12, width: "max-content" }}>
      <div style={{ fontSize: 14, marginBottom: 8 }}>Grey border: today&apos;s drawing. Green border: drawn from moves. Rest, half way, target; facing, three-quarter, side on.</div>
      {ROWS.map((row) => (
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
