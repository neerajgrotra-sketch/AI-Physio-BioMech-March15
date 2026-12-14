// v0.104.2 (run A-84145236, the patient: "after calibration says welcome back… not sure why"): the exercise intro said
// "Welcome back!" twice, once written by the AI and once in today's plan's aim, after the greeting and the calibration.
// The session was already under way, so neither belongs there. Pure, tested in introText.test.ts.

const GREETING = /^\s*(?:(?:welcome back|welcome|hi there|hi|hello|hey|good (?:morning|afternoon|evening))(?:,?\s+[A-Z][\w'-]*)?\s*[!.,]+\s*)+/i;

/** The line without a greeting at its start ("Welcome back! Let's…" -> "Let's…"). Returns "" if nothing else is left. */
export function dropGreeting(text: string): string {
  const out = text.replace(GREETING, "").trim();
  return out ? out.charAt(0).toUpperCase() + out.slice(1) : "";
}

const norm = (t: string) => t.toLowerCase().replace(/[^a-z ]/g, "").replace(/\s+/g, " ").trim();

/** The intro as said: no greeting at its start, then what follows it (the physio's note, the aim or the watch line),
 *  each without a greeting and left out when the intro already says it. */
export function introLine(intro: string, ...extra: (string | null | undefined)[]): string {
  let text = dropGreeting(intro) || intro.trim();
  for (const e of extra) {
    const add = e ? dropGreeting(e) : "";
    if (!add) continue;
    if (norm(text).includes(norm(add))) continue;
    text = `${text} ${add}`;
  }
  return text;
}
