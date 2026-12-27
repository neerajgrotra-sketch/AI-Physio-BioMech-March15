// ============================================================
// lib/coaching/demoNarrator.ts
// ============================================================
// The physio talking while they demonstrate (the owner's plan: the guide
// figure is the physio). Each line is tied to a moment of the figure's
// demonstration (lib/pose/ghostAnimator.ts demoCycle: rise 0-2 s, pause at
// the target 2-3.2 s, lower 3.2-5.2 s, pause), so "up to here" is said
// when the figure gets there. The first showing is narrated in full; a
// repeat after a long pause gets a shorter version. Pure: feed it the demo
// clock each frame, it returns at most one line, each once per showing.
// Tested by demoNarrator.test.ts.
// ============================================================

import type { Figure } from "@/lib/exercises/movements/guide";
import { REGISTRY } from "@/lib/exercises/movements";

type Line = { at: number; text: string };

export const FIRST_DEMO: Line[] = [
  { at: 0.1, text: "Watch me first." },
  { at: 0.9, text: "Arm straight, and lift it forward." },
  { at: 2.0, text: "Up to here. Hold." },
  { at: 3.3, text: "And slowly down." },
  { at: 5.3, text: "Your turn." },
];

export const REPEAT_DEMO: Line[] = [
  { at: 0.3, text: "Like this. Arm straight, forward and up." },
  { at: 3.3, text: "And down." },
  { at: 5.3, text: "Now you." },
];

// A line more than this late (the voice was busy) is skipped rather than
// said out of step with the figure.
export const MAX_LATE_S = 0.9;

// v0.18.0: the words follow the movement (abduction said "lift it forward").
const HOW: Record<string, { first: string; repeat: string; top?: string; down?: string }> = {
  "knee": { first: "Straighten your knee, slowly.", repeat: "Like this. Straighten the knee, slowly." },
  "knee-both": { first: "Straighten both knees, slowly.", repeat: "Like this. Both knees straight, slowly." },
  "stand": { first: "Lean forward, and stand up.", repeat: "Like this. Lean forward, and stand up.", top: "Stand tall. Hold.", down: "And sit down slowly." },
  "stand-both": { first: "Lean forward, and stand up.", repeat: "Like this. Lean forward, and stand up.", top: "Stand tall. Hold.", down: "And sit down slowly." },
  "forward": { first: "Arm straight, and lift it forward.", repeat: "Like this. Arm straight, forward and up." },
  "forward-both": { first: "Arms straight, and lift them forward.", repeat: "Like this. Arms straight, forward and up." },
  "side": { first: "Arm straight, and lift it out to the side.", repeat: "Like this. Arm straight, out to the side and up." },
  // v0.28.0: side bends, said for the side being bent toward.
  "bend-left": { first: "Reach your right arm up, and lean over to your left.", repeat: "Like this. Reach up, and lean to your left.", top: "Feel the stretch. Hold.", down: "And slowly back up." },
  "bend-right": { first: "Reach your left arm up, and lean over to your right.", repeat: "Like this. Reach up, and lean to your right.", top: "Feel the stretch. Hold.", down: "And slowly back up." },
  "side-both": { first: "Arms straight, and lift them out to the sides.", repeat: "Like this. Arms straight, out to the sides and up." },
};

export class DemoNarrator {
  private cycle = -1;
  private next = 0;
  private how = HOW.forward;

  /** Which movement the figure demonstrates (default: one arm forward). */
  setMovement(movement: Figure, both = false, side: "left" | "right" = "right"): void {
    // Step 5: a figure not listed here takes the demonstration words from the movement that draws it (`words.demo`).
    this.how = movement === "bend" ? HOW[`bend-${side}`] : HOW[`${movement}${both ? "-both" : ""}`]
      ?? REGISTRY.find((m) => m.guide.figure === movement && m.words)?.words?.demo ?? HOW.forward;
  }

  reset(): void {
    this.cycle = -1;
    this.next = 0;
  }

  /**
   * `clock`: the demo clock (null while the figure waits); `busy`: the voice
   * is speaking. Returns the line to say now, or null.
   */
  update(clock: { cycle: number; t: number } | null, busy: boolean): string | null {
    if (!clock) return null;
    if (clock.cycle !== this.cycle) {
      this.cycle = clock.cycle;
      this.next = 0;
    }
    const lines = clock.cycle === 0 ? FIRST_DEMO : REPEAT_DEMO;
    // Skip lines we're too late for.
    while (this.next < lines.length && clock.t - lines[this.next].at > MAX_LATE_S) this.next++;
    const line = lines[this.next];
    if (!line || clock.t < line.at || busy) return null;
    this.next++;
    if (line === FIRST_DEMO[1]) return this.how.first;
    if (line === REPEAT_DEMO[0]) return this.how.repeat;
    if (line === FIRST_DEMO[2] && this.how.top) return this.how.top;
    if ((line === FIRST_DEMO[3] || line === REPEAT_DEMO[1]) && this.how.down) return this.how.down;
    return line.text;
  }
}
