// ============================================================
// lib/plan/sessionPlan.ts
// ============================================================
// The session plan (v0.54.0, the owner: "understand the entire protocol and the person's profile, and position them
// so the exercises can be done without much interruption, like a real physio"). Made once, before the session, from
// the protocol, the patient's profile and the physio's choice to keep their order.
//
// - Stations: the exercises grouped by where the patient must be for the camera. Facing the camera (arm raises,
//   side bends) is one station; side on with the right or the left side to the camera is another. An exercise that
//   works with either side to the camera (both knees, sit to stand) joins the side-on station nearest it in the
//   physio's order, so it costs no turn.
// - Order: by station, in the order the stations first come up, keeping the physio's order within each, unless the
//   physio asked to keep their order (`keepOrder`; the stations are then the runs of the physio's order).
// - Placement asks only for what the patient's current station needs (useFramingIntelligence `setPlan`, by
//   `ExercisePrescription.station`). It used to ask for the whole session's needs from the first exercise: the
//   standing, room above the arms and the feet for later knee exercises, while the patient did arm raises (run
//   A-E3B09505).
// - The profile: an exercise that must be done standing is left out when the patient can't stand (a conflict, shown
//   to the physio, who is stopped at assignment); side bends are done seated.
// Pure. Tested by sessionPlan.test.ts.
// ============================================================

import { canStand, STANDING_EXERCISES, type Mobility } from "@/lib/patient/mobility";
import { ruleFor } from "@/lib/exercises/rulebook";
import { REGISTRY } from "@/lib/exercises/movements";

export type PlanSide = "left" | "right" | "both" | "center";
export type PlanItem = { slug: string; name: string; view: "front" | "side" | "either"; side: PlanSide };
export type Station = {
  /** "front", "side:right", "side:left" or "side"; a station visited twice (keepOrder) gets "#2". */
  id: string;
  view: "front" | "side";
  side: "left" | "right" | null;
  /** Indexes into the items, in the order they are done. */
  items: number[];
};
export type PlanConflict = { index: number; slug: string; text: string };
export type SessionPlan = {
  /** Indexes into the items, in the order they are done (conflicts left out). */
  order: number[];
  stations: Station[];
  /** Each item's station id (null: left out). */
  stationOf: (string | null)[];
  /** The order differs from the physio's. */
  reordered: boolean;
  /** Times the patient changes position between exercises. */
  turns: number;
  conflicts: PlanConflict[];
  notes: string[];
};

const keyOf = (it: PlanItem): string | null =>
  it.view !== "side" ? "front" : it.side === "left" || it.side === "right" ? `side:${it.side}` : null;

/** The view and side an exercise needs from its slug and the template's camera position (positionSetupFor's rules,
 *  for the admin, which has templates, not prescriptions). */
export function planItemFor(slug: string, name: string, cameraPosition?: string | null): PlanItem {
  // Streamlining step 2f: from the movement's file (`camera`).
  const cam = ruleFor(slug)?.camera;
  const side: PlanSide = slug.endsWith("_right") ? "right" : slug.endsWith("_left") ? "left" : cam?.centered ? "center" : "both";
  if (cam?.physioPicksView) {
    const v = cameraPosition === "front" || cameraPosition === "either" ? cameraPosition : cam.view;
    return { slug, name, view: v, side };
  }
  return { slug, name, view: cam?.view ?? "front", side };
}

export function planSession(items: PlanItem[], opts: { keepOrder?: boolean; mobility?: Mobility | null } = {}): SessionPlan {
  const m = opts.mobility ?? {};
  const conflicts: PlanConflict[] = [];
  const notes: string[] = [];
  const out = new Set<number>();
  items.forEach((it, i) => {
    if (STANDING_EXERCISES.has(it.slug) && !canStand(m)) {
      out.add(i);
      conflicts.push({ index: i, slug: it.slug, text: `${it.name} is left out: the profile says the patient can't stand.` });
    }
  });
  if (!canStand(m)) {
    for (const d of REGISTRY) {
      if (d.camera.seatedNote && items.some((it, i) => !out.has(i) && ruleFor(it.slug) === d)) notes.push(d.camera.seatedNote);
    }
  }

  // Each item's station key; the flexible side-on ones join the nearest side-on station in the physio's order.
  const keys: (string | null)[] = items.map((it, i) => (out.has(i) ? null : keyOf(it)));
  const sideKeyNear = (i: number): string | null => {
    for (let d = 1; d < items.length; d++) {
      for (const j of [i - d, i + d]) {
        const k = j >= 0 && j < items.length && !out.has(j) ? keys[j] : null;
        if (k && k.startsWith("side:")) return k;
      }
    }
    return null;
  };
  const stationKey: (string | null)[] = items.map((it, i) => (out.has(i) ? null : keys[i] ?? sideKeyNear(i) ?? "side"));

  const kept = items.map((_, i) => i).filter((i) => !out.has(i));
  let order: number[];
  if (opts.keepOrder) order = kept;
  else {
    const firstSeen: string[] = [];
    for (const i of kept) if (!firstSeen.includes(stationKey[i]!)) firstSeen.push(stationKey[i]!);
    order = firstSeen.flatMap((k) => kept.filter((i) => stationKey[i] === k));
  }

  // Stations are the runs of one key in the order (each key once unless the physio's order is kept).
  const stations: Station[] = [];
  const visits: Record<string, number> = {};
  const stationOf: (string | null)[] = items.map(() => null);
  for (const i of order) {
    const k = stationKey[i]!;
    let s = stations[stations.length - 1];
    if (!s || s.id.split("#")[0] !== k) {
      visits[k] = (visits[k] ?? 0) + 1;
      const side = k === "side:right" ? "right" : k === "side:left" ? "left" : null;
      s = { id: visits[k] > 1 ? `${k}#${visits[k]}` : k, view: k === "front" ? "front" : "side", side, items: [] };
      stations.push(s);
    }
    s.items.push(i);
    stationOf[i] = s.id;
  }
  const reordered = order.some((v, j) => v !== kept[j]);
  return { order, stations, stationOf, reordered, turns: Math.max(0, stations.length - 1), conflicts, notes };
}

export function stationLabel(s: Pick<Station, "view" | "side">): string {
  if (s.view === "front") return "Facing the camera";
  return s.side ? `Side on, ${s.side} side to the camera` : "Side on to the camera";
}

/** What Leena will do, in the physio's words (Assign Protocol) and in the session log. */
export function planLines(plan: SessionPlan, items: PlanItem[]): string[] {
  const lines: string[] = [];
  const n = plan.stations.length;
  if (n === 0) return plan.conflicts.map((c) => c.text);
  lines.push(n === 1 ? "One position for the whole session." : `${n} positions, ${plan.turns} ${plan.turns === 1 ? "change" : "changes"} of position.`);
  plan.stations.forEach((s, k) => lines.push(`${k + 1}. ${stationLabel(s)}: ${s.items.map((i) => items[i].name).join(", ")}.`));
  if (plan.reordered) lines.push("Grouped by position to save moving the patient; your order is kept within each position.");
  return [...lines, ...plan.notes, ...plan.conflicts.map((c) => c.text)];
}

/** Rests between exercises, given after an exercise in the physio's order, moved with that exercise. A rest that
 *  would come after the last exercise is dropped. */
export function remapRests(rests: { afterIndex: number; restMs: number }[], order: number[]): { afterIndex: number; restMs: number }[] {
  const pos = new Map(order.map((orig, k) => [orig, k] as const));
  const outRests: { afterIndex: number; restMs: number }[] = [];
  for (const r of rests) {
    const k = pos.get(r.afterIndex);
    if (k === undefined || k >= order.length - 1) continue;
    const at = outRests.find((x) => x.afterIndex === k);
    if (at) at.restMs = Math.max(at.restMs, r.restMs); else outRests.push({ afterIndex: k, restMs: r.restMs });
  }
  return outRests.sort((a, b) => a.afterIndex - b.afterIndex);
}

/** v0.55.0 (station set-up): what Leena says when the next exercise is done in another position. Said once, as the
 *  exercise begins, before the placement coach's first instruction (`stationKey` without a second visit's "#2"). */
export function changeLine(next: string): string {
  const k = next.split("#")[0];
  const how = k === "front" ? "please turn to face the camera"
    : k === "side:right" ? "please turn so your right side faces the camera"
    : k === "side:left" ? "please turn so your left side faces the camera"
    : "please turn side on to the camera";
  return `That's everything in this position. For the next exercises, ${how}. I'll guide you.`;
}
export const CHANGE_LINES = ["front", "side:right", "side:left", "side"].map(changeLine);

/** The next exercise is done in another position than the last (a second visit to a position counts as another). */
export function changesPosition(prev: string | null | undefined, next: string | null | undefined): boolean {
  return !!prev && !!next && prev !== next;
}
