// ============================================================
// lib/coach/leena.ts
// ============================================================
// Leena, the coach (v0.27.0, the owner's request, named after their wife): the guide
// figure as a character who greets the patient, waves and talks. Pure timing rules
// for her animation and the caption under her; components/session/CoachAvatar.tsx
// draws her with drawExampleCard. Tested by leena.test.ts.
// ============================================================

/**
 * v0.109.0 (the owner: "Leena is a girl and we are using a man's voice … we need to activate the man coach. His name is
 * Shawn"): the clinic chooses the coach in the Coach Lab (`coach`). Leena is the woman, Shawn the man: the name she or
 * he gives, the figure on every panel and the gender of the voice. `COACH_NAME` is a live binding: `setCoach` changes
 * it for every module that imported it.
 */
export type CoachId = "leena" | "shawn";
export type CoachPerson = { id: CoachId; name: string; character: "woman" | "man"; gender: "female" | "male" };
import { openerWords } from "@/lib/coach/opening";

export const COACHES: Record<CoachId, CoachPerson> = {
  leena: { id: "leena", name: "Leena", character: "woman", gender: "female" },
  shawn: { id: "shawn", name: "Shawn", character: "man", gender: "male" },
};
export let COACH: CoachPerson = COACHES.leena;
export let COACH_NAME = COACH.name;
/** v0.162.0: Leena drawn from moves (Coach Lab "Draw the guide from moves"), set with the coach for her avatar. */
export let GUIDE_FROM_MOVES = true;
export function setGuideFromMoves(on: boolean): void { GUIDE_FROM_MOVES = on; }
/** Sets the session's coach (unknown ids are Leena). */
export function setCoach(id: string | null | undefined): CoachPerson {
  COACH = COACHES[id as CoachId] ?? COACHES.leena;
  COACH_NAME = COACH.name;
  return COACH;
}

/** How long one wave lasts (ms): the hand comes up, waves three times and goes down. */
export const WAVE_MS = 3000;
const UP_MS = 450, DOWN_MS = 500, SWINGS = 3;

/** The wave at `ms` after it started: how far the hand is up (0..1) and the forearm's rock (-1..1). */
export function waveAt(ms: number): { lift: number; swing: number } {
  if (ms < 0 || ms >= WAVE_MS) return { lift: 0, swing: 0 };
  const ease = (x: number) => 0.5 - 0.5 * Math.cos(Math.PI * Math.max(0, Math.min(1, x)));
  const lift = ms < UP_MS ? ease(ms / UP_MS) : ms > WAVE_MS - DOWN_MS ? ease((WAVE_MS - ms) / DOWN_MS) : 1;
  const mid = WAVE_MS - UP_MS - DOWN_MS;
  const swing = ms < UP_MS || ms > WAVE_MS - DOWN_MS ? 0 : Math.sin(((ms - UP_MS) / mid) * SWINGS * 2 * Math.PI);
  return { lift, swing };
}

/** v0.28.6: a point toward the camera picture, `POINT_MS` long: the arm out (0..1), held, then down. */
export const POINT_MS = 2600;
export function pointAt(ms: number): number {
  if (ms < 0 || ms >= POINT_MS) return 0;
  const ease = (x: number) => 0.5 - 0.5 * Math.cos(Math.PI * Math.max(0, Math.min(1, x)));
  return ms < 350 ? ease(ms / 350) : ms > POINT_MS - 450 ? ease((POINT_MS - ms) / 450) : 1;
}

/** How open her mouth is while she speaks: a lively, irregular open and close (0 when silent). */
export function mouthAt(ms: number, speaking: boolean): number {
  if (!speaking) return 0;
  const a = Math.abs(Math.sin(ms / 85)), b = Math.abs(Math.sin(ms / 143 + 1.3));
  return 0.2 + 0.8 * a * (0.5 + 0.5 * b);
}

/** Blinks: one short blink about every 3.7 s. */
export function blinkAt(ms: number): boolean {
  return ms % 3700 < 130;
}

/** The text split into sentences (keeps the end mark). */
export function sentences(text: string): string[] {
  return (text.replace(/\s+/g, " ").trim().match(/[^.!?]+[.!?]+["']?|[^.!?]+$/g) ?? []).map((x) => x.trim()).filter(Boolean);
}

/** Speaking pace for the caption, characters a second (the natural voice at its own speed). */
export const CAPTION_CPS = 15;

/** Which sentence to show after `spokenMs` of speaking: one at a time, roughly with the voice. */
export function captionAt(text: string, spokenMs: number, cps = CAPTION_CPS): string {
  const list = sentences(text);
  if (!list.length) return "";
  let chars = (spokenMs / 1000) * cps;
  for (const s of list) {
    if (chars < s.length) return s;
    chars -= s.length + 1;
  }
  return list[list.length - 1];
}

/** v0.108.2 (the owner: "the text … is not in sync with the speech"): the sentence of `text` being said at
 *  character `pos`, read from the audio's real progress (voice.ts `sayingNow`), not from a guessed pace. */
export function sentenceAt(text: string, pos: number): string {
  const list = sentences(text);
  if (!list.length) return "";
  let chars = Math.max(0, pos);
  for (const s of list) {
    if (chars < s.length + 1) return s;
    chars -= s.length + 1;
  }
  return list[list.length - 1];
}

/** The opener said the moment Begin is pressed: she introduces herself the first time, says her name after. */
export function openerFor(firstName: string, hour: number, firstSession: boolean): string {
  // v0.128.0: a patient who shares her name doesn't hear "Good evening, Leena! It's Leena." (lib/coach/opening.ts).
  return openerWords(firstName, COACH_NAME, hour, firstSession);
}

// ── v0.30.0 (the owner: "show her hand and say no no", "clap or yay and jump with arms up") ─────────────────────

/** "No, no": her head shakes and a raised hand wags, `NO_MS` long. */
export const NO_MS = 1800;
export function noAt(ms: number): { lift: number; swing: number; shake: number } {
  if (ms < 0 || ms >= NO_MS) return { lift: 0, swing: 0, shake: 0 };
  const ease = (x: number) => 0.5 - 0.5 * Math.cos(Math.PI * Math.max(0, Math.min(1, x)));
  const lift = ms < 300 ? ease(ms / 300) : ms > NO_MS - 350 ? ease((NO_MS - ms) / 350) : 1;
  const wag = Math.sin((ms / 1000) * 2 * Math.PI * 3.2);           // a quick wag, about three a second
  const fade = ms > NO_MS - 350 ? (NO_MS - ms) / 350 : 1;
  return { lift, swing: wag * lift, shake: Math.sin((ms / 1000) * 2 * Math.PI * 2.6) * fade };
}

/** The celebration at the end of a set, `CHEER_MS` long: claps first, then two jumps with her arms up. */
export const CHEER_MS = 3400;
export type Cheer = { arms: "clap" | "up"; clap: number; up: number; hop: number; t: number };
export function cheerAt(ms: number): Cheer | null {
  if (ms < 0 || ms >= CHEER_MS) return null;
  const ease = (x: number) => 0.5 - 0.5 * Math.cos(Math.PI * Math.max(0, Math.min(1, x)));
  if (ms < 1500) {
    // Four claps: the hands meet in front of the chest (clap 1) and part (0).
    const c = 0.5 + 0.5 * Math.cos((ms / 1500) * 4 * 2 * Math.PI);
    return { arms: "clap", clap: c, up: 0, hop: 0, t: ms / CHEER_MS };
  }
  const t = ms - 1500, span = CHEER_MS - 1500;
  const up = t < 250 ? ease(t / 250) : t > span - 400 ? ease((span - t) / 400) : 1;
  // Two hops, each a smooth arc.
  const hopT = (t % 800) / 800;
  const hop = t < 1600 ? Math.sin(Math.PI * hopT) : 0;
  return { arms: "up", clap: 0, up, hop, t: ms / CHEER_MS };
}

/** Lines that rotate so Leena doesn't say the same words each time (each list's first is the old line). */
export const VARIANTS: Record<string, string[]> = {
  higher: ["A little higher.", "Just a touch higher.", "Reach a little higher for me.", "Nearly there, a bit higher."],
  again: ["And again.", "Let's go again.", "And the next one.", "Ready? And again."],
  straight: ["Keep your arm straight.", "Nice and straight, please.", "Straighten that elbow for me."],
  down: ["And down, slowly.", "Now slowly down.", "Gently back down."],
  both: ["Lift both arms together.", "Both arms, together.", "Bring the other arm up too."],
};
/** The n-th wording of a line, round and round. */
export function variant(key: keyof typeof VARIANTS, n: number): string {
  const list = VARIANTS[key];
  return list[((n % list.length) + list.length) % list.length];
}

/**
 * v0.32.0 (the owner: "she is standing too stiff while she talks"): her hands while she speaks. `env` (0..1) is how
 * much she is talking (talkEnvelope); each forearm rises and falls on its own slow rhythm, the right more than the left,
 * so it never looks mechanical. For drawExampleCard `gesture`.
 */
export function gestureAt(tMs: number, env: number): { r: number; l: number; t: number } {
  const c = (x: number) => Math.max(0, Math.min(1, x));
  const e = c(env);
  return { r: e * c(0.55 + 0.5 * Math.sin(tMs / 1700 + 0.4)), l: e * c(0.3 + 0.6 * Math.sin(tMs / 2300 + 2.1)), t: tMs };
}

/** Eases the talking amount in (about 0.4 s) while sound plays and out (about 0.8 s) when it stops. */
export function talkEnvelope(prev: number, audible: boolean, dtMs: number): number {
  const step = Math.max(0, dtMs) / (audible ? 400 : 800);
  return audible ? Math.min(1, prev + step) : Math.max(0, prev - step);
}
