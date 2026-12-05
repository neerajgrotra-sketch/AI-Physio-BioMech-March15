// ============================================================
// lib/brief/watchFor.ts
// ============================================================
// The Session Brief, S2 (v0.48.0, docs/LEENA.md): what to watch for. A shared library of faults per movement; the
// physio picks a few per exercise on Assign Protocol (`session_block_exercises.watch_for`). Each choice:
//   - is said after the exercise's intro (`watchLine`: "I'll keep an eye on keeping your arm straight.");
//   - goes to the AI in every prompt (`watchFacts`: correct it first when you see it);
//   - is counted for the physio where the engine detects it (`detect`: the failure reasons that show it),
//     `watchTally` on the session record ("bent elbow: 2 of 6 repetitions"); the rest are watched by the AI only, in
//     words, and the physio is told so (`detected` false).
// Pure: watchFor.test.ts.
// ============================================================

export type WatchItem = {
  id: string;
  /** For the physio. */
  label: string;
  /** What Leena says she will watch ("keeping your arm straight"). */
  patient: string;
  /** For the AI: what the fault looks like and how to correct it. */
  ai: string;
  /** Which exercises it applies to (slug prefixes). */
  for: string[];
  /** The rep failure reasons that show it, when the engine detects it. */
  detect: string[];
};

export const WATCH: WatchItem[] = [
  { id: "bent_elbow", label: "Bent elbow", patient: "keeping your arm straight", ai: "the elbow bending (lifting the upper arm with the forearm hanging); cue: keep the arm straight, lift from the shoulder",
    for: ["shoulder_flexion", "shoulder_abduction"], detect: ["failed_straight_arm"] },
  { id: "out_to_side", label: "Drifting out to the side", patient: "keeping your arm in front of you", ai: "the arm drifting out to the side instead of forward; cue: bring the arm in front of you",
    for: ["shoulder_flexion"], detect: ["failed_form"] },
  { id: "in_front", label: "Lifting in front instead of out to the side", patient: "lifting your arm out to the side", ai: "the arm coming forward instead of out to the side; cue: lift out to the side, thumb up",
    for: ["shoulder_abduction"], detect: ["failed_form"] },
  { id: "other_arm", label: "The other arm joining in", patient: "keeping your other arm resting", ai: "the other arm lifting too; cue: rest the other arm",
    for: ["shoulder_flexion_right", "shoulder_flexion_left", "shoulder_abduction_right", "shoulder_abduction_left"], detect: ["failed_isolation"] },
  { id: "uneven_arms", label: "Arms uneven", patient: "lifting both arms together", ai: "one arm lagging behind the other; cue: lift both arms together",
    for: ["shoulder_flexion_bilateral", "shoulder_abduction_bilateral"], detect: ["failed_bilateral_participation"] },
  { id: "shoulder_hiking", label: "Shoulder hiking (shrugging)", patient: "keeping your shoulder down and relaxed", ai: "the shoulder shrugging up toward the ear as the arm lifts; cue: shoulder down and relaxed, long neck",
    for: ["shoulder_flexion", "shoulder_abduction"], detect: [] },
  { id: "trunk_lean", label: "Leaning the trunk", patient: "sitting tall without leaning", ai: "leaning the trunk back or to the side to get the arm or leg higher; cue: sit tall, keep the body still",
    for: ["shoulder_flexion", "shoulder_abduction", "knee_extension"], detect: ["failed_balance"] },
  { id: "rushing", label: "Rushing, dropping the arm or leg", patient: "lowering slowly, with control", ai: "dropping down quickly instead of lowering with control; cue: slowly down",
    for: ["shoulder_flexion", "shoulder_abduction", "knee_extension", "standing_side_bend", "sit_to_stand"], detect: [] },
  { id: "short_hold", label: "Not holding at the top", patient: "holding it at the top", ai: "coming down before the hold is done; cue: hold it there, count with me",
    for: ["shoulder_flexion", "shoulder_abduction", "knee_extension", "standing_side_bend", "sit_to_stand"], detect: ["failed_hold"] },
  { id: "knee_not_straight", label: "Knee not fully straight", patient: "straightening your knee all the way", ai: "the knee stopping short of straight; cue: straighten it all the way, tighten the thigh",
    for: ["knee_extension"], detect: ["failed_height"] },
  { id: "hands_push", label: "Pushing up with the hands", patient: "standing up without pushing on your hands, if it's safe", ai: "pushing on the thighs or chair to stand; cue, only if safe for them: arms crossed, lean forward, push through the legs",
    for: ["sit_to_stand"], detect: [] },
  { id: "twisting", label: "Twisting instead of bending sideways", patient: "bending straight to the side", ai: "the trunk twisting or bending forward instead of straight to the side; cue: slide the hand down the side of the leg",
    for: ["standing_side_bend"], detect: [] },
];

const BY_ID = new Map(WATCH.map((w) => [w.id, w]));
export const MAX_WATCH = 3;

/** The items that fit an exercise. */
export const watchFor = (slug: string) => WATCH.filter((w) => w.for.some((p) => slug.startsWith(p)));

/** Stored choices, checked against the exercise: known ids that fit it, at most MAX_WATCH, in library order. */
export function cleanWatch(raw: unknown, slug: string): string[] {
  if (!Array.isArray(raw)) return [];
  const ids = new Set(raw.filter((x): x is string => typeof x === "string"));
  return watchFor(slug).filter((w) => ids.has(w.id)).map((w) => w.id).slice(0, MAX_WATCH);
}

export const watchItems = (ids: string[]) => ids.map((id) => BY_ID.get(id)).filter((w): w is WatchItem => !!w);

/** Said after the exercise's intro. */
export function watchLine(ids: string[]): string | null {
  const items = watchItems(ids);
  if (!items.length) return null;
  const words = items.map((w) => w.patient);
  const list = words.length === 1 ? words[0] : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
  return `Your physio asked me to keep an eye on ${list}.`;
}

/** For the AI's session record. */
export function watchFacts(ids: string[]): string[] {
  const items = watchItems(ids);
  if (!items.length) return [];
  return [`The physio asked you to watch for: ${items.map((w) => w.ai).join("; ")}. When you see one of these, correct it before anything else, in a few words.`];
}

export type WatchCount = { id: string; label: string; detected: boolean; reps: number; of: number };

/** Per chosen item: how many repetitions showed it (from their failure reasons), where the engine detects it. */
export function watchTally(ids: string[], reps: { reason: string | null }[]): WatchCount[] {
  return watchItems(ids).map((w) => ({
    id: w.id, label: w.label, detected: w.detect.length > 0, of: reps.length,
    reps: w.detect.length ? reps.filter((r) => r.reason !== null && w.detect.includes(r.reason)).length : 0,
  }));
}

/** One line for the physio. */
export function tallyLine(c: WatchCount): string {
  return c.detected ? `${c.label}: ${c.reps} of ${c.of} repetition${c.of === 1 ? "" : "s"}` : `${c.label}: watched by Leena's AI (not measured)`;
}
