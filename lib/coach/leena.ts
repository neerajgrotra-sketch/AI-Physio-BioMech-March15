// ============================================================
// lib/coach/leena.ts
// ============================================================
// Leena, the coach (v0.27.0, the owner's request, named after their wife): the guide
// figure as a character who greets the patient, waves and talks. Pure timing rules
// for her animation and the caption under her; components/session/CoachAvatar.tsx
// draws her with drawExampleCard. Tested by leena.test.ts.
// ============================================================

export const COACH_NAME = "Leena";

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

/** The opener said the moment Begin is pressed: she introduces herself the first time, says her name after. */
export function openerFor(firstName: string, hour: number, firstSession: boolean): string {
  const tod = hour < 12 ? "morning" : hour < 17 ? "afternoon" : "evening";
  const hi = `Good ${tod}${firstName ? `, ${firstName}` : ""}!`;
  return firstSession
    ? `${hi} I'm ${COACH_NAME}, your coach. Give me a moment to get your session ready.`
    : `${hi} It's ${COACH_NAME}. Give me a moment to get your session ready.`;
}
