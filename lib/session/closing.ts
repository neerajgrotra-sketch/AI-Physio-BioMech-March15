// ============================================================
// lib/session/closing.ts — the session's last words (v0.165.1)
// ============================================================
// Run A-38ECBED2 (29 Dec), the owner: "at the end the side bends came back … It could not finish the exercises. It
// abruptly ended the session. It should say that she is still having difficulty so lets end the session now and physio
// will investigate what happened." The last exercise was skipped and the session closed at once: its apology was cut
// ("stage done") and the fixed close celebrates ("Brilliant work today") whatever happened. Now an exercise that
// couldn't be done is said plainly, with the physio following it up, and the close stays warm about the rest.
// Pure: no DOM.
// ============================================================

/** "A", "A and B", "A, B and C". */
export function listWords(names: readonly string[]): string {
  const n = [...new Set(names)];
  return n.length <= 1 ? n[0] ?? "" : `${n.slice(0, -1).join(", ")} and ${n[n.length - 1]}`;
}

/** The fixed closing words. `skipped`: exercises left undone (couldn't be seen or counted, even on the retry). */
export function closingLine(o: { first?: string | null; skipped?: readonly string[] }): string {
  const name = o.first ? `, ${o.first}` : "";
  const skipped = o.skipped ?? [];
  if (!skipped.length) return `And that's your whole session done${name}! Brilliant work today. Your physio will see how you got on.`;
  const what = listWords(skipped);
  return `I'm sorry${name}, I still couldn't get ${what} working properly for you today, so let's end the session here. ` +
    `It isn't anything you did wrong. I'll let your physio know, and they'll look into what happened. ` +
    `You did well with everything else today.`;
}
