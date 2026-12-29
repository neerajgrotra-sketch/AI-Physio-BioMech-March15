// ============================================================
// lib/review/angleSet.ts
// ============================================================
// The angles shown to check the readings against an instrument (v0.74.0, the owner: "I want to be able to see these
// angles through the session so that we can validate the readings against the proper instruments"). Pure,
// angleSet.test.ts. The same list is drawn live on the session camera (Coach Lab "Show the measured angles",
// components/session/AngleOverlay.tsx) and in the session replay and the Library review (BodyView).
//   `angleRows(slug)`: what each exercise shows, both sides of its joint:
//     arm raises: both shoulders as the exercise measures them (forward: elevation; out to the side: abduction), and
//       the elbow of each arm the exercise uses (the straight-arm check);
//     knee extensions and sit to stand: both knees (the interior hip-knee-ankle angle);
//     side bends: the trunk's lean (left or right of upright).
//   `angleValues(slug, f, w3)`: each row's reading now, in the same order. A reading the camera can't make is null,
//   never 0. The elbow is BlazePose's 3D estimate where there is one (the form check uses it facing the camera),
//   else the 2D angle; `elbowSource` says which.
// The number the app counts with (the exercise's metric) is shown on its own as well: for both-arms and both-knees
// exercises it is the lower side, and facing the camera a forward raise's elevation comes from the elbow's drop.
// ============================================================

import { ruleFor, sideOf } from "@/lib/exercises/rulebook";

const armFeature = (slug: string) => { const a = ruleFor(slug)?.review.angles; return a?.kind === "arm" ? a.feature : "ShoulderAbductionDeg"; };

export type Side = "right" | "left";
export type AngleRow = {
  key: string;
  kind: "shoulder" | "elbow" | "knee" | "trunk" | "hip";
  side: Side | null;
  label: string;
  /** The panel's short form ("R shoulder fwd"), so it stays narrow beside the patient. */
  short: string;
  /** Where the arc is drawn: the joint, and the two arms ("down" / "up" = straight down / up from the joint). */
  at: string;
  from: string;
  to: string;
  /** This side is what the exercise counts (a one-arm exercise's arm, both for both-arms exercises). */
  counted: boolean;
};

const SIDE_WORD: Record<Side, string> = { right: "Right", left: "Left" };
const S1: Record<Side, string> = { right: "R", left: "L" };

/** The sides an exercise works ("both" for bilateral). */
export function workedSides(slug: string): Side[] {
  // Streamlining step 2a: the side from the movement registry (sit to stand works both legs).
  const side = sideOf(slug);
  if (side === "both" || side === "alternating") return ["right", "left"];
  if (side) return [side];
  if (/bilateral|both|alternating/.test(slug)) return ["right", "left"];
  return /_left/.test(slug) ? ["left"] : ["right"];
}

export function angleRows(slug: string): AngleRow[] {
  const worked = workedSides(slug);
  const both: Side[] = ["right", "left"];
  const angles = ruleFor(slug)?.review.angles;
  if (angles?.kind === "arm") {
    const how = angles.how;
    const shoulders: AngleRow[] = both.map((s) => ({
      key: `${s}_shoulder`, kind: "shoulder", side: s, label: `${SIDE_WORD[s]} shoulder (${how})`, short: `${S1[s]} shoulder ${how === "forward" ? "fwd" : "side"}`,
      at: `${s}_shoulder`, from: "down", to: `${s}_elbow`, counted: worked.includes(s),
    }));
    const elbows: AngleRow[] = worked.map((s) => ({
      key: `${s}_elbow`, kind: "elbow", side: s, label: `${SIDE_WORD[s]} elbow`, short: `${S1[s]} elbow`,
      at: `${s}_elbow`, from: `${s}_shoulder`, to: `${s}_wrist`, counted: false,
    }));
    return [...shoulders, ...elbows];
  }
  if (angles?.kind === "knee") {
    return both.map((s) => ({
      key: `${s}_knee`, kind: "knee", side: s, label: `${SIDE_WORD[s]} knee`, short: `${S1[s]} knee`,
      at: `${s}_knee`, from: `${s}_hip`, to: `${s}_ankle`, counted: worked.includes(s),
    }));
  }
  // v0.158.0: the bicep curl counts the elbow (its interior angle shown, 180 straight).
  if (angles?.kind === "elbow") {
    return both.map((s) => ({
      key: `${s}_elbow`, kind: "elbow", side: s, label: `${SIDE_WORD[s]} elbow`, short: `${S1[s]} elbow`,
      at: `${s}_elbow`, from: `${s}_shoulder`, to: `${s}_wrist`, counted: worked.includes(s),
    }));
  }
  // v0.162.0: the knee raise counts the hip (its interior angle shown, 180 standing straight).
  if (angles?.kind === "hip") {
    return both.map((s) => ({
      key: `${s}_hip`, kind: "hip", side: s, label: `${SIDE_WORD[s]} hip`, short: `${S1[s]} hip`,
      at: `${s}_hip`, from: `${s}_shoulder`, to: `${s}_knee`, counted: worked.includes(s),
    }));
  }
  if (angles?.kind === "trunk") {
    return [{ key: "trunk", kind: "trunk", side: null, label: "Trunk lean", short: "Trunk lean", at: "mid_hip", from: "up", to: "mid_shoulder", counted: true }];
  }
  return [];
}

type Features = Record<string, unknown>;
export type Arm3DLike = { elbowDeg: number | null } | null;

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

export function elbowSource(w3: { right: Arm3DLike; left: Arm3DLike } | null | undefined, side: Side): "3D" | "2D" {
  return num(w3?.[side]?.elbowDeg) !== null ? "3D" : "2D";
}

/** Each row's reading (degrees), in `angleRows(slug)`'s order. The trunk is signed: positive leans left. */
export function angleValues(slug: string, f: Features | null | undefined, w3?: { right: Arm3DLike; left: Arm3DLike } | null): Array<number | null> {
  return angleRows(slug).map((r) => {
    if (!f) return null;
    const S = r.side === "left" ? "left" : "right", Cap = r.side === "left" ? "Left" : "Right";
    switch (r.kind) {
      case "shoulder":
        return num(f[`${S}${armFeature(slug)}`]);
      case "elbow":
        return num(w3?.[S]?.elbowDeg) ?? num(f[`${S}ElbowAngleDeg`]);
      case "knee":
        return num(f[`kneeAngle${Cap}`]);
      case "hip":
        return num(f[`${S}HipAngleDeg`]);
      case "trunk":
        return num(f.sideBendLeftDeg);
    }
  });
}

/** The text for one reading: whole degrees; the trunk says which way. */
export function readout(r: AngleRow, v: number | null): string {
  if (v === null) return "—";
  if (r.kind === "trunk") {
    const a = Math.round(Math.abs(v));
    return a === 0 ? "0° upright" : `${a}° ${v > 0 ? "left" : "right"}`;
  }
  return `${Math.round(v)}°`;
}

/** Per row, the note after its number: an elbow says whether it is the 3D estimate or the flat 2D angle. */
export function rowNotes(rows: AngleRow[], has3d: { right: boolean; left: boolean } | null | undefined): Array<string | null> {
  return rows.map((r) => (r.kind === "elbow" && r.side ? (has3d?.[r.side] ? "3D" : "2D") : null));
}
