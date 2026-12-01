// ============================================================
// lib/voice/lipSync.ts
// ============================================================
// Leena's mouth from the real sound (v0.29.0, the owner: "the mouth doesn't match the voice"). It used to move
// on a made-up rhythm whenever a line was in progress, even while its audio was still being fetched. Now:
//   - the natural voice: the audio's loudness, read from a Web Audio analyser as it plays (`rms`, `levelFromRms`);
//   - the browser voice: a short open-and-close on each word the browser reports (`wordPulse`);
//   - an envelope (`MouthEnvelope`) opens quickly and closes a little slower, like a real mouth.
// Pure. Tested by lipSync.test.ts; wired in lib/voice/voice.ts (`mouthLevel`).
// ============================================================

/** Loudness of one block of time-domain samples (bytes centred on 128), 0..1. */
export function rms(buf: ArrayLike<number>): number {
  if (!buf.length) return 0;
  let sum = 0;
  for (let i = 0; i < buf.length; i++) { const v = (buf[i] - 128) / 128; sum += v * v; }
  return Math.sqrt(sum / buf.length);
}

/** Speech loudness to how open the mouth is: shut below a whisper, wide open at full voice. */
export const QUIET_RMS = 0.015, LOUD_RMS = 0.14;
export function levelFromRms(r: number): number {
  return Math.max(0, Math.min(1, (r - QUIET_RMS) / (LOUD_RMS - QUIET_RMS)));
}

/** One word: opens fast, then closes over about the word's length (characters x ~55 ms at speaking pace). */
export function wordPulse(msSince: number, chars: number): number {
  const len = Math.max(140, Math.min(600, chars * 55));
  if (msSince < 0 || msSince > len) return 0;
  const rise = 50;
  return msSince < rise ? msSince / rise : 1 - (msSince - rise) / (len - rise) * 0.85;
}

/** Opens quickly (attack), closes a little slower (release); `update` each frame with the target and the time step. */
export class MouthEnvelope {
  level = 0;
  constructor(private attackMs = 35, private releaseMs = 85) {}
  update(target: number, dtMs: number): number {
    const tau = target > this.level ? this.attackMs : this.releaseMs;
    const k = 1 - Math.exp(-Math.max(0, dtMs) / tau);
    this.level += (target - this.level) * k;
    if (this.level < 0.01) this.level = 0;
    return this.level;
  }
}
