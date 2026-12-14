// ============================================================
// lib/voice/setChannel.ts
// ============================================================
// How a part asks to speak during a set (lib/conductor/setVoice.ts). With the conductor's set voice bound
// (SessionRunner, Coach Lab `setVoiceOwner`), the line is proposed and the conductor picks; unbound (the switch off,
// the local demo) the part's own request goes straight to the voice, as before v0.108.0.
// ============================================================

import { voice } from "./voice";
import type { SayRequest } from "./director";
import type { SetLine } from "@/lib/conductor/setVoice";

let bound: ((line: SetLine) => void) | null = null;

/** SessionRunner binds the conductor's set voice (null unbinds). */
export function bindSetVoice(h: ((line: SetLine) => void) | null): void { bound = h; }
export function setVoiceBound(): boolean { return bound !== null; }

/**
 * Say a set line: proposed to the conductor when bound, else `legacy` (the request the part made before v0.108.0) is
 * said as it was. Returns true when the line was proposed or accepted by the voice.
 */
export function sayInSet(line: SetLine, legacy: SayRequest): boolean {
  if (bound) { bound(line); return true; }
  return voice.say(legacy);
}
