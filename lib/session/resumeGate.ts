// v0.104.2 (run A-84145236, the patient: "as I am trying to reposition, the system accepted the reps while Leena is
// still trying to reposition me"): placed again at 193.6 s, the reps opened at once while "Your hands are going out of
// the top of the picture…" played on to 197.6 s, and rep 6 was counted. Now, placed again after a reposition, her
// placement lines stop, she says that it's fine to carry on, and the reps open once that line has been said.
// Pure, tested in resumeGate.test.ts.

export const RESUME_LINE = "That's better. Carry on when you're ready.";
export const RESUME_KEY = "resume";
/** Once said (or dropped), the reps open; at the latest after this. */
export const RESUME_MAX_MS = 8000;
/** The line may take a moment to reach the voice. */
const START_GRACE_MS = 400;

export type ResumeStep = { hold: boolean; say: boolean; opened?: "said" | "time" };

export class ResumeGate {
  private since: number | null = null;
  private last: string | null = null;

  /** `freeze` is the flow's reason the reps stand still (null when nothing holds them); `saying` whether the resume line
   *  is being said or waits to be. */
  update(now: number, freeze: string | null, running: boolean, saying: boolean): ResumeStep {
    const prev = this.last;
    this.last = freeze;
    if (!running || freeze !== null) { this.since = null; return { hold: false, say: false }; }
    if (prev === "reposition") { this.since = now; return { hold: true, say: true }; }
    if (this.since === null) return { hold: false, say: false };
    if (now - this.since >= RESUME_MAX_MS) { this.since = null; return { hold: false, say: false, opened: "time" }; }
    if (now - this.since >= START_GRACE_MS && !saying) { this.since = null; return { hold: false, say: false, opened: "said" }; }
    return { hold: true, say: false };
  }

  holding(): boolean { return this.since !== null; }
}
