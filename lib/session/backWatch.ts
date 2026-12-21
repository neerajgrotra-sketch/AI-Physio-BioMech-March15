// ============================================================
// lib/session/backWatch.ts — when "they have just come back" is worth a remark (v0.140.0, moved here in v0.141.0)
// ============================================================
// Run A-C6F01AAD: out of the picture 3.5 s, then "Welcome back! Lovely to see you again". Coming back is a moment for
// Leena only after a real absence (BACK_AFTER_MS) and once the set is under way (a rep counted); a step out and in
// again is nothing to remark on. The session (SessionRunner) and the whole-start replay (lib/testing/startReplay.ts)
// both use this. Pure.
// ============================================================

/** Away at least this long before "they have just come back" is a moment for Leena to remark on. */
export const BACK_AFTER_MS = 20000;

export class BackWatch {
  private present = true;
  private goneAt = 0;
  /** One frame: whether they are in view, and the reps counted. True on the frame they come back after a real absence. */
  update(now: number, present: boolean, reps: number): boolean {
    let back = false;
    if (!present && this.present) this.goneAt = now;
    if (present && !this.present && reps > 0 && now - this.goneAt >= BACK_AFTER_MS) back = true;
    this.present = present;
    return back;
  }
  reset() { this.present = true; this.goneAt = 0; }
}
