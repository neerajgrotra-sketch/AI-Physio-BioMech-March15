// lib/voice/forSpeech.ts — the text sent to the speech service (pure; shared by the session's voice and the
// physio's session player, lib/replay, so a replayed line sounds as it did).

/** "reps" is read as "representatives" in a sentence. */
export function forSpeech(text: string): string {
  return text
    .replace(/\breps\b/gi, "repetitions")
    .replace(/\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+rep\b/gi, (_, n) => `${n} repetition`);
}

/**
 * v0.118.0 (run A-22AEC991, the fourth): the browser's own voice (Chrome) goes quiet on a line longer than about 15 s
 * and never says it ended: the 320-character greeting held the camera back for 57 s, until the director's watchdog.
 * The browser voice says a long line a sentence at a time, each chunk at most `max` characters (a sentence longer
 * than that is split at a comma or a space).
 */
export function speechChunks(text: string, max = 160): string[] {
  // A sentence ends at . ! ? followed by a space or the end: never at a decimal point ("2.5 metres", v0.140.0).
  const sentences = text.match(/(?:[^.!?]|[.!?](?=\S))+(?:[.!?]+["')\]]*|$)\s*/g)?.map((s) => s.trim()).filter(Boolean) ?? [];
  const out: string[] = [];
  const push = (s: string) => {
    let rest = s;
    while (rest.length > max) {
      const cut = Math.max(rest.lastIndexOf(", ", max), rest.lastIndexOf("; ", max));
      const at = cut > max / 3 ? cut + 1 : (rest.lastIndexOf(" ", max) > 0 ? rest.lastIndexOf(" ", max) : max);
      out.push(rest.slice(0, at).trim());
      rest = rest.slice(at).trim();
    }
    if (rest) out.push(rest);
  };
  let cur = "";
  for (const s of sentences) {
    if (cur && cur.length + 1 + s.length > max) { push(cur); cur = s; }
    else cur = cur ? `${cur} ${s}` : s;
  }
  if (cur) push(cur);
  return out.length ? out : [text];
}
