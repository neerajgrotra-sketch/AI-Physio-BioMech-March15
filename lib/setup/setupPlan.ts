// ============================================================
// lib/setup/setupPlan.ts
// ============================================================
// v0.103.0 (docs/LEENA.md Part 8 M2, the owner: "I need all the pieces to be tied together … whenever the session
// starts, we have all the necessary information for the calibration to happen and user positioning to happen").
//
// One set-up plan, made before Begin from what Leena already knows: each station's merged set-up (the session plan's
// station, the exercises' positioning specs, `planSetup`), the patient's mobility profile (sitting, standing, aids),
// the set-up memory from earlier sessions (lib/setup/setupMemory.ts: how they sat or stood, the room her last look
// saw). It gives:
//   - each station in the patient's words: where to face, sitting or standing, how far back, what must be in view;
//   - the seat to use, and the room fixes her last look found (a chair on wheels, backlight, a tilted camera);
//   - a card for the welcome screen and one short line said as the camera turns on;
//   - the lines for the log.
// Advice only (docs/LEENA.md Part 7): nothing here holds the start; placement still decides from the camera.
// Pure. Tested by setupPlan.test.ts.
// ============================================================

import { planSetup, positionSetupFor, type PositionSetup } from "@/lib/positioning/positionCoach";
import type { ExercisePrescription } from "@/lib/types/exercise";
import { canStand, type Mobility } from "@/lib/patient/mobility";
import { stationKey, type SetupMemory } from "@/lib/setup/setupMemory";
import type { PointGroup } from "@/lib/positioning/positioningSpec";

export type PlanPosture = "seated" | "standing" | "either";

export type StationSetup = {
  /** The station's id ("front", "side:right", "front#2"…) and its key without a second visit's "#2". */
  id: string;
  key: string;
  view: "front" | "side";
  side: "left" | "right" | null;
  posture: PlanPosture;
  coverage: PositionSetup["coverage"];
  /** Points the positioning spec asks to see beyond the measurement's floor. */
  mustSee: PointGroup[];
  /** Rough distance from the camera for a laptop or tablet camera, metres. */
  metres: number;
  exercises: string[];
  /** Set up here last session, and how (null: no memory of this station). */
  lastPosture: "seated" | "standing" | null;
  /** The patient's words for this station: "Sit facing the screen, about 2 metres back. Keep your head and hips in the picture." */
  line: string;
};

export type SetupPlan = {
  stations: StationSetup[];
  /** The seat, in the patient's words ("a steady chair with arms"), or null when every station is standing. */
  seat: string | null;
  /** Fixes from Leena's last look at the room, in the patient's words. */
  room: string[];
  /** Aids and helpers, in the patient's words. */
  support: string[];
  /** Set up from an earlier session's memory. */
  remembered: boolean;
  /** The welcome screen's card: a title and short steps, in order. */
  card: { title: string; steps: string[] };
  /** Said once as the camera turns on (one or two short sentences). */
  say: string;
  /** v0.104.1: `say` already tells them they may sit or stand (the first position is either, and standing is offered),
   *  so the set-up goal doesn't offer it again once they are placed. */
  offersStanding: boolean;
};

// A laptop camera sees about 40° top to bottom: the height to fit, with a margin, over 2 tan 20°.
const SPAN_FOR: Record<string, number> = { full_standing: 2.3, full_seated: 1.8, torso_and_hips: 1.5, upper_body: 1.2 };
const TAN20 = Math.tan((20 * Math.PI) / 180);

/** v0.108.3 (the owner: "when Leena says 2 meters back can she also say feet?"): metres and feet, in words. */
export function distanceWords(m: number): string {
  const feet = Math.round(m * 3.28084);
  // v0.140.0 (run A-C6F01AAD, the owner: "still says 2, then 5 feet separately"): "2.5" was split at its point by the
  // browser voice's sentence chunks ("about 2." then "5 metres…"). Halves in words.
  const whole = Math.floor(m), half = m - whole >= 0.25;
  const n = half ? (whole === 0 ? "half a" : `${whole} and a half`) : String(whole || m);
  return `${n} ${m === 1 ? "metre" : "metres"} (about ${feet} feet)`;
}

/** About how far back to be, rounded to half a metre (between 1 and 3.5). */
export function metresFor(coverage: PositionSetup["coverage"], posture: PlanPosture, reachUp: boolean): number {
  const key = coverage === "full_body" ? (posture === "seated" ? "full_seated" : "full_standing") : coverage;
  const span = (SPAN_FOR[key] ?? 1.5) + (reachUp && coverage !== "full_body" ? 0.4 : 0);
  return Math.min(3.5, Math.max(1, Math.round((span / (2 * TAN20)) * 2) / 2));
}

const POINT_WORDS: Record<PointGroup, string> = {
  head: "your head", hips: "your hips", knees: "your knees", ankles: "your feet", other_arm: "both arms",
};
const COVER_WORDS: Record<PositionSetup["coverage"], string> = {
  upper_body: "your head, shoulders and arms", torso_and_hips: "your head down to your hips", full_body: "all of you, head to feet",
};

/** The points each coverage already names in its words. */
const COVERED: Record<PositionSetup["coverage"], PointGroup[]> = {
  upper_body: ["head", "other_arm"], torso_and_hips: ["head", "hips"], full_body: ["head", "hips", "knees", "ankles"],
};

const join = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

function stationLine(s: Omit<StationSetup, "line">, seatWords: string | null): string {
  const how = s.posture === "seated" ? `Sit${seatWords ? ` ${seatWords}` : ""}` : s.posture === "standing" ? "Stand" : `Sit${seatWords ? ` ${seatWords}` : ""} or stand`;
  const face = s.view === "front" ? "facing the screen"
    : `side on, with your ${s.side ?? "right"} side toward the screen`;
  const extra = s.mustSee.filter((p) => !COVERED[s.coverage].includes(p)).map((p) => POINT_WORDS[p]);
  return `${how} ${face}, about ${distanceWords(s.metres)} back, so I can see ${join([COVER_WORDS[s.coverage], ...extra])}.`;
}

const ROOM_FIX: Array<[(r: NonNullable<SetupMemory["room"]>) => boolean, string]> = [
  [(r) => r.seating === "office_chair_wheels" || r.seating === "swivel_chair", "Last time your chair could roll or swivel. A steady chair without wheels is safer."],
  [(r) => r.lighting === "backlit", "Last time there was bright light behind you. Close the blind, or turn so the window is beside you."],
  [(r) => r.lighting === "dim", "Last time it was a little dark. Turn on a light in front of you if you can."],
  [(r) => r.clear_space === "tight" || r.clear_space === "very_tight", "Last time the space was tight. Clear a little room around you, so your arms can move freely."],
  [(r) => r.camera_tilt === "tilted" || r.camera_height === "too_low" || r.camera_height === "too_high", "Last time the camera was at an angle. Set the screen about level with your chest, facing you straight on."],
];

/** The seat in the patient's words, from the profile first, then what her look saw last time. */
export function seatFor(m: Mobility, memory: SetupMemory | null): string | null {
  if (m.sitting === "wheelchair") return "in your wheelchair";
  if (m.aids?.includes("chair_arms") || memory?.room?.seating === "chair_with_arms") return "in a steady chair with arms";
  if (memory?.room?.seating === "armchair" || memory?.room?.seating === "sofa") return "on a firm chair (a sofa or armchair is too low and soft)";
  return "on a steady chair without wheels";
}

/** The plan. `stations` come from the session plan in the order they are done, each with its merged set-up. */
export function makeSetupPlan(o: {
  stations: Array<{ id: string; setup: PositionSetup; exercises: string[] }>;
  mobility: Mobility;
  memory: SetupMemory | null;
  /** The profile's stand invitation (mobility.standAsk): standing is offered, never required. */
  standOffer: "firm" | "soft" | null;
}): SetupPlan {
  const able = canStand(o.mobility);
  const seatRaw = seatFor(o.mobility, o.memory);
  const stations: StationSetup[] = [];
  for (const st of o.stations) {
    const s = st.setup;
    const key = stationKey(st.id) ?? st.id;
    const mem = o.memory?.stations.find((x) => x.station === key) ?? null;
    // Posture: the set-up's, with "either" read as the profile and memory say (a patient who can't stand sits).
    let posture: PlanPosture = s.posture;
    if (!able) posture = "seated";
    else if (posture === "either" && !o.standOffer) posture = mem?.body.posture ?? "either";
    const reachUp = s.reach === "arm_up_forward" || s.reach === "arm_up_side" || !!s.room?.some((r) => r === "arm_up_forward" || r === "arm_up_side");
    const base: Omit<StationSetup, "line"> = {
      id: st.id, key, view: s.view === "side" ? "side" : "front",
      side: s.side === "left" || s.side === "right" ? s.side : null,
      posture, coverage: s.coverage, mustSee: s.spec?.mustSee ?? [],
      metres: metresFor(s.coverage, posture === "either" ? "standing" : posture, reachUp),
      exercises: st.exercises, lastPosture: mem?.body.posture ?? null,
    };
    stations.push({ ...base, line: stationLine(base, posture === "standing" ? null : seatRaw) });
  }
  const anySeat = stations.some((s) => s.posture !== "standing");
  const seat = anySeat ? seatRaw : null;
  const room = o.memory?.room ? ROOM_FIX.filter(([when]) => when(o.memory!.room!)).map(([, words]) => words) : [];
  const support: string[] = [];
  const aids = o.mobility.aids ?? [];
  if (aids.includes("walker")) support.push("Keep your walker within reach.");
  if (aids.includes("cane")) support.push("Keep your cane within reach.");
  if (aids.includes("caregiver")) support.push("If someone is helping you, they can stay close by, just out of the picture.");
  if (o.standOffer && able) support.push("You can do the arm exercises standing if you feel steady, or stay seated. Either is fine.");
  const remembered = !!o.memory && stations.some((s) => s.lastPosture);

  const first = stations[0];
  const steps: string[] = [];
  if (first) steps.push(first.line);
  if (stations.length > 1) steps.push(`Later you'll ${stations.length === 2 ? "change position once" : `change position ${stations.length - 1} times`}. I'll tell you when and how.`);
  steps.push("Put the screen about level with your chest, with nothing bright behind you.");
  steps.push(...room, ...support);
  if (remembered) steps.push("Setting up the way you did last time will make it quicker.");

  // v0.104.3 (run A-84145236, the owner: "makes no sense: will you sit or stand? What kind of question is that? She
  // should say the exercise can be done sitting or standing, and your profile shows you can do them either way"): with
  // either posture offered, she explains the choice and why, then where to be; never "Sit … or stand …" as an order.
  const offered = !!first && !!o.standOffer && able && first.posture === "either";
  const where = first
    ? `Face the screen${first.view === "side" ? ` side on, with your ${first.side ?? "right"} side toward it` : ""}, about ${distanceWords(first.metres)} back.`
    : "";
  const choice = offered
    ? `${first!.exercises.length > 1 ? "The exercises you're about to do" : "The exercise you're about to do"} can be done sitting or standing, and your profile says either is fine for you, so choose whichever feels steadier today.${seatRaw ? ` If you sit, ${seatRaw.replace(/^(on|in) /, "use ")}.` : ""} ${where}`
    : "";
  const say = first
    ? `${offered ? choice : first.line.replace(/, so I can see [^.]*\./, ".")}${room.length ? " " + room[0].replace(/^Last time /, "Last time, ") : ""}`
    : "";
  return {
    stations, seat, room, support, remembered,
    card: { title: "Before you start: set up", steps },
    say,
    offersStanding: !!say && offered,
  };
}

/** The session's stations in the order they are done, each with its merged set-up (the strictest of its exercises'
 *  specs, the room every movement there needs: what placement uses, positionCoach.ts planSetup). */
export function stationsOf(ps: ExercisePrescription[]): Array<{ id: string; setup: PositionSetup; exercises: string[] }> {
  const order: string[] = [];
  const by = new Map<string, ExercisePrescription[]>();
  for (const p of ps) {
    const id = p.station ?? "all";
    if (!by.has(id)) { by.set(id, []); order.push(id); }
    by.get(id)!.push(p);
  }
  return order.map((id) => {
    const list = by.get(id)!;
    const setups = list.map(positionSetupFor);
    return { id, setup: planSetup(setups[0], setups, id), exercises: list.map((p) => p.name ?? p.id ?? "") };
  });
}

/** The plan in lines, for the log ("SETUP …"). */
export function setupPlanLines(p: SetupPlan): string[] {
  const out = [`Set-up plan: ${p.stations.length} position${p.stations.length === 1 ? "" : "s"}${p.seat ? `, ${p.seat}` : ""}${p.remembered ? ", from last session's memory" : ""}`];
  for (const s of p.stations) {
    out.push(`  ${s.id}: ${s.posture}, ${s.coverage}${s.mustSee.length ? ` + ${s.mustSee.join("/")}` : ""}, ~${s.metres} m${s.lastPosture ? `, last time ${s.lastPosture}` : ""} (${s.exercises.join(", ")})`);
  }
  for (const r of p.room) out.push(`  room: ${r}`);
  return out;
}
