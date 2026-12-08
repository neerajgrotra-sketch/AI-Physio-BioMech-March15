// lib/voice/forSpeech.ts — the text sent to the speech service (pure; shared by the session's voice and the
// physio's session player, lib/replay, so a replayed line sounds as it did).

/** "reps" is read as "representatives" in a sentence. */
export function forSpeech(text: string): string {
  return text
    .replace(/\breps\b/gi, "repetitions")
    .replace(/\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+rep\b/gi, (_, n) => `${n} repetition`);
}
