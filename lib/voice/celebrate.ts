// ============================================================
// lib/voice/celebrate.ts — plays a celebration sound (v0.164.0, lib/coach/celebrations.ts picks which)
// ============================================================
// A plain <audio> element (no Web Audio, so it plays wherever the voice does). Quieter while Leena is talking
// (`isAudible`), back up when she stops, so her praise is always heard over the claps.
// ============================================================

import { CELEBRATION_DIR, CELEBRATIONS } from "@/lib/coach/celebrations";
import { isAudible } from "@/lib/voice/voice";

/** The share of the volume kept while Leena talks. */
export const DUCK = 0.35;

let playing: HTMLAudioElement | null = null;
let timer: ReturnType<typeof setInterval> | null = null;

/** Fetch the files ahead, so the first celebration starts on the beat. */
export function preloadCelebrations(): void {
  if (typeof window === "undefined") return;
  for (const c of CELEBRATIONS) { const a = new Audio(CELEBRATION_DIR + c.file); a.preload = "auto"; }
}

export function stopCelebration(): void {
  if (timer) clearInterval(timer);
  timer = null;
  try { playing?.pause(); } catch { /* already gone */ }
  playing = null;
}

/** Play `file` at `volume` (0..1). Resolves false if the browser wouldn't play it (no sound is no harm). */
export async function playCelebration(file: string, volume: number): Promise<boolean> {
  if (typeof window === "undefined" || volume <= 0) return false;
  stopCelebration();
  const a = new Audio(CELEBRATION_DIR + file);
  const full = Math.max(0, Math.min(1, volume));
  a.volume = isAudible() ? full * DUCK : full;
  playing = a;
  timer = setInterval(() => {
    if (playing !== a) return;
    const want = isAudible() ? full * DUCK : full;
    a.volume = a.volume + (want - a.volume) * 0.35; // eased, not a jump
  }, 60);
  a.addEventListener("ended", () => { if (playing === a) stopCelebration(); }, { once: true });
  try { await a.play(); return true; } catch { if (playing === a) stopCelebration(); return false; }
}
