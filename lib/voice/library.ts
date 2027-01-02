// ============================================================
// lib/voice/library.ts — the recorded voice's line library (v0.173.0)
// ============================================================
// The owner: "I don't want to add any credits, we will develop a low cost solution." Almost everything Leena says is
// our own fixed wording, so each line is recorded once, with a free open-source voice (Kokoro, Apache 2.0) made on our
// own machine (scripts/make-voice.py), and kept as a small audio file in public/voice/. The session plays the file:
// no cost per session, no wait, the same voice on every device.
//
//   - A line is found by its key (`lineKey`: lower case, one space, plain quotes) through a short hash (`keyHash`),
//     the file's name. public/voice/manifest.json lists the hashes recorded.
//   - `planLine`: the whole line when it was recorded (best: said in one breath); otherwise its pieces (sentences, and
//     the part before a colon: "Next, exercise 2 of 9:" "Right Arm Raise." ...), when every piece was recorded;
//     otherwise null, and the whole line goes to the other voice. A line is never half recorded, half robotic (the
//     owner, v0.108.3: "it flip-flopped between the two voices").
//   - A countdown ("Hold… 3… 2… 1.") is played as its beats, each word its own file, on its own second.
// scripts/voice-lines.ts writes the list of lines to record; scripts/voice-coverage.ts says how much of what was said
// in the saved logs the library covers. Pure; tested by library.test.ts.
// ============================================================

/** The key a line is recorded under. */
export function lineKey(text: string): string {
  return text.trim()
    .replace(/[\u2018\u2019\u02bc]/g, "'").replace(/[\u201c\u201d]/g, '"')
    .replace(/\.\.\./g, "…").replace(/[\u2013\u2014]/g, "—")
    .replace(/\s+/g, " ").toLowerCase();
}

/** A short, stable name for a key (cyrb53, in base 36): the audio file is public/voice/<hash>.mp3. */
export function keyHash(key: string): string {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < key.length; i++) {
    const c = key.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

export const hashOf = (text: string) => keyHash(lineKey(text));

/** A line's pieces: its sentences, and a sentence's lead-in before a colon ("Next, exercise 2 of 9:"). */
export function piecesOf(text: string): string[] {
  const t = text.trim().replace(/\s+/g, " ");
  if (!t) return [];
  const out: string[] = [];
  for (const s of t.split(/(?<=[.!?])\s+(?=\S)/)) {
    const m = s.match(/^([^:]{3,60}:)\s+(.+)$/);
    if (m) out.push(m[1], m[2]); else out.push(s);
  }
  return out;
}

/** The clips that say a line (their hashes, in order), or null when the library can't say all of it. */
export function planLine(text: string, has: (hash: string) => boolean): string[] | null {
  const whole = hashOf(text);
  if (has(whole)) return [whole];
  const parts = piecesOf(text);
  if (parts.length < 2) return null;
  const hashes = parts.map(hashOf);
  return hashes.every(has) ? hashes : null;
}

/** The beat words a countdown uses ("Hold", then the numbers): each is recorded on its own. */
export const BEAT_WORDS = ["Hold", "1", "2", "3", "4", "5"];

/** The manifest (public/voice/manifest.json): which voice, and the hashes recorded. */
export type Manifest = { voice: string; gender: "female" | "male"; files: string[] };
