// ============================================================
// lib/coach/celebrations.ts — which celebration sound plays when an exercise is finished (v0.164.0)
// ============================================================
// The owner (29 Dec): "the cheapest option, no special credits; a few different files so each exercise feels different
// in terms of achievements; we can add more files as we go". The files are in public/sounds/celebrate/, made for free by
// scripts/make-celebrations.mjs (synthesised: no AI, no recordings), each timed to Leena's cheer (cheerAt: four claps,
// then arms up at 1.5 s).
//
// To add a sound: put the file in public/sounds/celebrate/ (a .wav or .mp3, about 4 s, the claps at 0, 0.375, 0.75 and
// 1.125 s if it has any) and add a line below with the achievement it is for. Pure: no DOM.
// ============================================================

/** What the patient achieved, best first: the session's last exercise, a set with no misses, a finished set. */
export type Achievement = "final" | "perfect" | "set";

export type Celebration = { file: string; for: Achievement; label: string };

export const CELEBRATIONS: Celebration[] = [
  { file: "set-chimes.wav", for: "set", label: "Claps, then rising chimes" },
  { file: "set-marimba.wav", for: "set", label: "Claps, then a marimba run" },
  { file: "set-tada.wav", for: "set", label: "Claps, then a brass ta-da" },
  { file: "set-sparkle.wav", for: "set", label: "Claps, then applause and sparkles" },
  { file: "set-strum.wav", for: "set", label: "Claps, then a guitar strum" },
  { file: "perfect-fanfare.wav", for: "perfect", label: "Every rep counted: a fanfare and applause" },
  { file: "final-grand.wav", for: "final", label: "The last exercise: a drum roll, a big chord and a crowd" },
];

export const CELEBRATION_DIR = "/sounds/celebrate/";

/** The achievement for a finished set: the last exercise of the session first, then a set with no misses. */
export function achievementOf(o: { lastExercise: boolean; misses: number }): Achievement {
  return o.lastExercise ? "final" : o.misses === 0 ? "perfect" : "set";
}

/** The sound for an achievement: its own files in turn (`n`: celebrations so far this session), never the one just
 *  played when there is another; an achievement with no files of its own borrows the next one down. */
export function pickCelebration(a: Achievement, n: number, last: string | null, list: Celebration[] = CELEBRATIONS): Celebration | null {
  const order: Achievement[] = a === "final" ? ["final", "perfect", "set"] : a === "perfect" ? ["perfect", "set"] : ["set"];
  for (const k of order) {
    const own = list.filter((c) => c.for === k);
    if (!own.length) continue;
    const i = ((n % own.length) + own.length) % own.length;
    return own[i].file === last && own.length > 1 ? own[(i + 1) % own.length] : own[i];
  }
  return null;
}
