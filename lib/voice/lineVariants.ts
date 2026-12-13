// ============================================================
// lib/voice/lineVariants.ts
// ============================================================
// v0.42.4 (the owner: "can more variety be added?"; run A-867AE7F6 said "I can't see you yet. Step in front of the
// camera." eleven times word for word). Positioning lines repeat while a problem lasts, so each has other wordings:
// the first time a line is said it is said as written, then the director (director.ts `setVariety`) takes the next
// wording each time. All wordings are made ahead for the natural voice (`allVariantLines`). Pure.
// ============================================================

export const LINE_VARIANTS: Record<string, string[]> = {
  "Step into view of the camera.": [
    "I've lost you for a moment. Come back in front of the camera, please.",
    "Can you step back into the picture for me?",
  ],
  "I can't see you yet. Step in front of the camera.": [
    "I still can't see you. Come in front of the camera, please.",
    "Where did you go? Step in front of the camera, so I can see you.",
    "I'm looking for you. Just come in front of the camera.",
  ],
  "I can't see you yet. Come in front of the camera, so I can see you.": [
    "I still can't see you. Come in front of the camera, please.",
    "I'm looking for you. Just come in front of the camera.",
  ],
  "You're a little close to the camera. Please move back a bit, so I can see you properly.": [
    "You're quite close to the camera. Could you move back a little?",
    "Just a little further back, please. I need to see more of you.",
  ],
  "A little further back from the camera, please.": [
    "Could you move back a little more?",
    "A bit further back, please. Nearly there.",
  ],
  "Move further from the camera, so I can see your arms when you lift them.": [
    "Please move back a bit, so your arms fit in the picture when you lift them.",
    "A little further back, so I can see your hands when you raise them.",
  ],
  "Move further from the camera, so your arms fit when you lift them.": [
    "Please move back a bit, so your arms fit in the picture when you lift them.",
    "A little further back, so I can see your hands when you raise them.",
  ],
  "Move back a little, or tilt the camera down, so I can see your feet inside the outline.": [
    "I need to see your feet. Move back a little, or tilt the camera down.",
    "Your feet are just out of the picture. Step back a bit, or point the camera a little lower.",
  ],
  "Move back a little, or tilt the camera up.": [
    "Move back a bit, or point the camera a little higher.",
    "Could you step back, or tilt the camera up a little?",
  ],
  "Turn to face the screen.": [
    "Please turn so you're facing the screen.",
    "Face the screen for me, please.",
  ],
  "That's it. Hold still for a moment.": [
    "Lovely, that's the spot. Hold still for a moment.",
    "Perfect, stay just like that for a moment.",
  ],
  "Turn sideways, so your right side faces the screen.": [
    "Please turn so your right side is toward the screen.",
    "Turn sideways for me, right side to the screen.",
  ],
  "Turn sideways, so your left side faces the screen.": [
    "Please turn so your left side is toward the screen.",
    "Turn sideways for me, left side to the screen.",
  ],
};

/** Every wording, to make ahead for the natural voice. */
export const allVariantLines = (): string[] => [...new Set([...Object.keys(LINE_VARIANTS), ...Object.values(LINE_VARIANTS).flat()])];

/** Says a line as written the first time, then each other wording in turn. */
export class LineVariety {
  private said = new Map<string, number>();
  next(text: string): string {
    const alts = LINE_VARIANTS[text];
    if (!alts) return text;
    const n = this.said.get(text) ?? 0;
    this.said.set(text, n + 1);
    const all = [text, ...alts];
    return all[n % all.length];
  }
  reset() { this.said.clear(); }
}
