// ============================================================
// lib/setup/setupMemory.ts
// ============================================================
// v0.102.0 (docs/LEENA.md Part 8 M1, the owner: "I need all the pieces to be tied together … whenever the session
// starts, we have all the necessary information for the calibration to happen and user positioning to happen"):
// what a session learned about setting this patient up, kept for the next one.
//
// Saved with each run (`session_results.setup_memory`): per station (the position, lib/plan/sessionPlan.ts) the body
// at rest once calibrated (setupWatch.ts BodyReading: size, facing, posture, arm proportions); per arm and movement the
// quick check's outcome, range, where the arm rested and its form references (3D plane and elbow); and the room as
// Leena's last look saw it (chair, light, camera).
//
// Used by the next session (the newest memory under `MEMORY_DAYS`):
//   - the camera line says how they were set up last time (`rememberLine`), so they can sit the same way;
//   - an arm the memory knows, in a body that matches it (`differences` finds nothing), gets the brief check (no
//     explanation or demonstration) even when it is the first (`briefFromMemory`);
//   - a check that ends without references (no lift, the time limit, refused, stuck) keeps last session's for that arm
//     when the body matches (`fallbackRefs`), instead of none.
// It never skips a check, changes a target or what counts: it only shortens the start and keeps a fallback better than
// "the usual settings". The references swing with how a patient sits (v0.16.2: 61° one day, 83° another), which is why
// they are only reused for a body that matches.
// ============================================================

import { differences, type BodyReading } from "@/lib/session/setupWatch";
import type { Space } from "@/lib/vision/look";

/** A memory older than this is not used (the set-up has likely changed). */
export const MEMORY_DAYS = 60;
/** Quick-check outcomes that learned something worth keeping (calibrationRecord.ts CheckOutcome). */
export const KEPT_OUTCOMES = ["learned", "small"] as const;

export type Arm = "right" | "left";
export type ArmMemory = {
  side: Arm;
  kind: "forward" | "side";
  station: string | null;
  outcome: string;
  /** The comfortable range (the measured scale), null when not reached. */
  range: number | null;
  /** Where the arm rested before the lift (measured). */
  rest: number | null;
  /** 3D plane and elbow readings near the top (the form references). */
  plane: number | null;
  elbow: number | null;
  at: string;
};
/** v0.143.0 (docs/SESSION_SPEC.md R13): the set-up check at this station: passed with nothing left for the physio. */
export type StationCheck = { passed: boolean; caveats: string[]; quiet: boolean };
export type StationMemory = { station: string; body: BodyReading; at: string; check?: StationCheck };
export type RoomMemory = Pick<Space, "room" | "seating" | "clear_space" | "lighting" | "camera_height" | "camera_distance" | "camera_tilt" | "body_in_view"> & {
  issues: string[];
  at: string;
};
export type SetupMemory = {
  v: 1;
  at: string;
  arms: ArmMemory[];
  stations: StationMemory[];
  room: RoomMemory | null;
};

// ── Building and cleaning ───────────────────────────────────

const num = (v: unknown, lo: number, hi: number): number | null =>
  typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi ? Math.round(v * 1000) / 1000 : null;
const str = (v: unknown, max = 60): string | null => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
const iso = (v: unknown): string | null => (typeof v === "string" && !Number.isNaN(Date.parse(v)) ? v : null);

/** Only one entry per arm and movement (the last), and per station (the last). */
export function cleanMemory(v: unknown): SetupMemory | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const at = iso(o.at);
  if (!at) return null;
  const arms = new Map<string, ArmMemory>();
  for (const a of Array.isArray(o.arms) ? o.arms : []) {
    const x = (a ?? {}) as Record<string, unknown>;
    const side = x.side === "right" || x.side === "left" ? x.side : null;
    const kind = x.kind === "forward" || x.kind === "side" ? x.kind : null;
    const outcome = str(x.outcome, 20);
    const when = iso(x.at);
    if (!side || !kind || !outcome || !when) continue;
    arms.set(`${side}:${kind}`, {
      side, kind, station: str(x.station), outcome, range: num(x.range, 0, 200), rest: num(x.rest, -90, 200),
      plane: num(x.plane, 0, 180), elbow: num(x.elbow, 0, 180), at: when,
    });
  }
  const stations = new Map<string, StationMemory>();
  for (const s of Array.isArray(o.stations) ? o.stations : []) {
    const x = (s ?? {}) as Record<string, unknown>;
    const station = str(x.station), when = iso(x.at);
    const b = (x.body ?? {}) as Record<string, unknown>;
    const shoulderW = num(b.shoulderW, 0.01, 2);
    if (!station || !when || shoulderW === null) continue;
    const c = (x.check ?? null) as Record<string, unknown> | null;
    const check: StationCheck | undefined = c && typeof c.passed === "boolean" ? {
      passed: c.passed, quiet: c.quiet === true,
      caveats: (Array.isArray(c.caveats) ? c.caveats : []).map((k) => str(k, 30)).filter((k): k is string => !!k).slice(0, 12),
    } : undefined;
    stations.set(station, {
      station, at: when, ...(check ? { check } : {}),
      body: {
        torso: num(b.torso, 0.01, 2), shoulderW, facing: num(b.facing, 0, 5),
        posture: b.posture === "seated" || b.posture === "standing" ? b.posture : null, armShare: num(b.armShare, 0, 5),
      },
    });
  }
  let room: RoomMemory | null = null;
  if (o.room && typeof o.room === "object") {
    const r = o.room as Record<string, unknown>;
    const when = iso(r.at);
    if (when) room = {
      room: (str(r.room) ?? "unclear") as RoomMemory["room"], seating: (str(r.seating) ?? "unclear") as RoomMemory["seating"],
      clear_space: (str(r.clear_space) ?? "unclear") as RoomMemory["clear_space"], lighting: (str(r.lighting) ?? "unclear") as RoomMemory["lighting"],
      camera_height: (str(r.camera_height) ?? "unclear") as RoomMemory["camera_height"],
      camera_distance: (str(r.camera_distance) ?? "unclear") as RoomMemory["camera_distance"],
      camera_tilt: (str(r.camera_tilt) ?? "unclear") as RoomMemory["camera_tilt"],
      body_in_view: (str(r.body_in_view) ?? "unclear") as RoomMemory["body_in_view"],
      issues: (Array.isArray(r.issues) ? r.issues : []).map((i) => str(i, 40)).filter((i): i is string => !!i).slice(0, 12),
      at: when,
    };
  }
  if (!arms.size && !stations.size && !room) return null;
  return { v: 1, at, arms: [...arms.values()], stations: [...stations.values()], room };
}

/** The room from a look's space (the last look with one). */
export function roomFrom(space: Space | null | undefined, issues: string[], at: string): RoomMemory | null {
  if (!space) return null;
  return {
    room: space.room, seating: space.seating, clear_space: space.clear_space, lighting: space.lighting,
    camera_height: space.camera_height, camera_distance: space.camera_distance, camera_tilt: space.camera_tilt,
    body_in_view: space.body_in_view, issues, at,
  };
}

/** This session's memory, built up as it runs (one recorder per session). */
export class MemoryRecorder {
  private arms = new Map<string, ArmMemory>();
  private stations = new Map<string, StationMemory>();
  private room: RoomMemory | null = null;
  private checks = new Map<string, StationCheck>();

  arm(m: ArmMemory) { this.arms.set(`${m.side}:${m.kind}`, m); }
  station(station: string | null, body: BodyReading | null, at: string) {
    if (!station || !body) return;
    this.stations.set(station, { station, body, at });
  }
  look(room: RoomMemory | null) { if (room) this.room = room; }
  /** v0.143.0: the set-up check's result at a station (kept with the station's body; the last one counts). */
  checked(station: string | null, check: StationCheck) { if (station) this.checks.set(station, check); }
  /** null when nothing was learned (a run that never got placed). */
  take(at: string): SetupMemory | null {
    const stations = [...this.stations.values()].map((s) => (this.checks.has(s.station) ? { ...s, check: this.checks.get(s.station) } : s));
    return cleanMemory({ v: 1, at, arms: [...this.arms.values()], stations, room: this.room });
  }
}

// ── Using it ────────────────────────────────────────────────

export function fresh(mem: SetupMemory | null | undefined, now: Date): SetupMemory | null {
  if (!mem) return null;
  return now.getTime() - Date.parse(mem.at) <= MEMORY_DAYS * 86400000 ? mem : null;
}

/** The station key memory is kept under (the plan's station without a second visit's "#2"). */
export function stationKey(station: string | null | undefined): string | null {
  return station ? station.replace(/#\d+$/, "") : null;
}

export function armMemory(mem: SetupMemory | null, side: Arm, kind: "forward" | "side"): ArmMemory | null {
  const a = mem?.arms.find((x) => x.side === side && x.kind === kind) ?? null;
  return a && (KEPT_OUTCOMES as readonly string[]).includes(a.outcome) ? a : null;
}

export type Match = { ok: boolean; why: string };

/** Does the body now match the one remembered at this station? (No body yet, or none remembered: no.) */
export function bodyMatches(mem: SetupMemory | null, station: string | null | undefined, body: BodyReading | null): Match {
  const key = stationKey(station);
  const s = key ? mem?.stations.find((x) => x.station === key) : null;
  if (!s) return { ok: false, why: "no body remembered for this position" };
  if (!body) return { ok: false, why: "no steady reading of the body yet" };
  const d = differences(s.body, body, true);
  return d.length ? { ok: false, why: `changed since last time: ${d.join(", ")}` } : { ok: true, why: "the same as last time" };
}

/** v0.143.0 (docs/SESSION_SPEC.md R13, "a returning patient in the same scene is checked silently"): the body to
 *  compare with at this station, when last session's set-up check passed there with nothing left for the physio.
 *  The check then runs quietly (lib/conductor/goals/setupCheck.ts `known`); a different scene gets the full check. */
export function knownScene(mem: SetupMemory | null, station: string | null | undefined): { body: BodyReading; at: string } | null {
  const key = stationKey(station);
  const s = key ? mem?.stations.find((x) => x.station === key) : null;
  return s?.check?.passed && !s.check.caveats.length ? { body: s.body, at: s.at } : null;
}

/** The first check can be the brief one: the arm was learned last time and the body matches. */
export function briefFromMemory(mem: SetupMemory | null, side: Arm | "both", kind: "forward" | "side", station: string | null | undefined,
  body: BodyReading | null): Match {
  const sides: Arm[] = side === "both" ? ["right", "left"] : [side];
  const missing = sides.filter((s) => !armMemory(mem, s, kind));
  if (missing.length) return { ok: false, why: `${missing.join(" and ")} arm not learned last time` };
  return bodyMatches(mem, station, body);
}

/** Last session's references for an arm today's check learned none for (the body must match). */
export function fallbackRefs(mem: SetupMemory | null, side: Arm, kind: "forward" | "side", station: string | null | undefined,
  body: BodyReading | null): { plane: number | null; elbow: number | null; why: string } | null {
  const a = armMemory(mem, side, kind);
  if (!a || (a.plane === null && a.elbow === null)) return null;
  const m = bodyMatches(mem, station, body);
  if (!m.ok) return null;
  return { plane: a.plane, elbow: a.elbow, why: `last session's (${a.at.slice(0, 10)}), ${m.why}` };
}

const SEATING: Record<string, string> = {
  fixed_chair: "on a chair", chair_with_arms: "in a chair with arms", armchair: "in an armchair", sofa: "on the sofa",
  stool: "on a stool", wheelchair: "in your wheelchair", office_chair_wheels: "on a chair", swivel_chair: "on a chair",
};

/** Said with the camera line: how they were set up last time, so they can do the same (null: nothing to say). */
export function rememberLine(mem: SetupMemory | null): string | null {
  if (!mem) return null;
  const postures = mem.stations.map((s) => s.body.posture).filter((p) => p);
  const standing = postures.length > 0 && postures.every((p) => p === "standing");
  const seat = mem.room ? SEATING[mem.room.seating] : undefined;
  const faced = mem.stations.some((s) => s.station === "front");
  if (standing) return `Last time you stood${faced ? " facing the camera" : ""}. Setting up the same way will make it quicker.`;
  if (!seat && !postures.length) return null;
  return `Last time you sat ${seat ?? "on a chair"}${faced ? " facing the camera" : ""}. Setting up the same way will make it quicker.`;
}

/** The memory in lines, for the log ("MEMORY …"). */
export function memoryLines(mem: SetupMemory | null): string[] {
  if (!mem) return ["No set-up remembered from an earlier session"];
  const out = [`Set-up remembered from ${mem.at.slice(0, 10)}`];
  for (const s of mem.stations) out.push(`  ${s.station}: ${s.body.posture ?? "posture unknown"}, torso ${s.body.torso?.toFixed(2) ?? "?"}, shoulders ${s.body.shoulderW.toFixed(2)}, facing ${s.body.facing?.toFixed(2) ?? "?"}`);
  for (const a of mem.arms) out.push(`  ${a.side} arm ${a.kind}: ${a.outcome}, range ${a.range ?? "?"}°, rest ${a.rest ?? "?"}°, plane ${a.plane ?? "?"}, elbow ${a.elbow ?? "?"}`);
  if (mem.room) out.push(`  room: ${mem.room.seating}, light ${mem.room.lighting}, camera ${mem.room.camera_height}/${mem.room.camera_distance}/${mem.room.camera_tilt}`);
  return out;
}
