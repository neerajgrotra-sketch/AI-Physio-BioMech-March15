// Seated exercises done standing (v0.53.2, run A-27B2B914): in Both Legs Straight the patient stood up, and a standing
// leg is a straight knee, so the rep counted. Side on, the knee angle can't tell a straightened seated leg from a
// standing one, but the thigh can: seated, it stays about level (the knees 0.4-0.45 torso lengths below the hips in that
// run, legs bent or straightened); standing, it hangs down (0.62-0.76). While the thigh hangs, a knee exercise's reps
// stand still (a rep under way is dropped, not failed), and Leena asks them to sit back down. Pure.

/** Knees this far below the hips (torso lengths) for `STAND_MS` = standing. */
export const STAND_DROP = 0.56;
/** Back under this for `SIT_MS` = seated again. */
export const SIT_DROP = 0.5;
export const STAND_MS = 500;
export const SIT_MS = 500;

/** The exercises that must be done seated (a standing leg would count). */
export const seatedOnly = (slug: string | null | undefined) => !!slug && slug.startsWith("knee_extension");

export class SeatedGuard {
  private standing = false;
  private since: number | null = null;

  constructor(private readonly active: boolean) {}

  /** The frame's thigh drop (null = knees not seen: no change). Returns whether the patient is standing now. */
  update(now: number, thighDrop: number | null): boolean {
    if (!this.active || thighDrop === null) { this.since = null; return this.active && this.standing; }
    const flip = this.standing ? thighDrop < SIT_DROP : thighDrop > STAND_DROP;
    if (!flip) { this.since = null; return this.standing; }
    this.since ??= now;
    if (now - this.since >= (this.standing ? SIT_MS : STAND_MS)) { this.standing = !this.standing; this.since = null; }
    return this.standing;
  }

  get now(): boolean { return this.active && this.standing; }
}
