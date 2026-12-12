// ============================================================
// lib/coach/starterSpecs.ts
// ============================================================
// Starting drafts of coaching specs (docs/COACH_PLAN.md C1), written by Claude while building C1 from the clinical
// literature on active shoulder flexion in rehabilitation. A clinic starts from one as a DRAFT ("Start from Leena's
// draft" in the Library's Coaching tab); a physio edits and approves it before any session uses it. The other
// exercises get theirs from "Draft with Claude" (app/api/library/spec/draft) or later starters.
// ============================================================

import type { CoachingSpec } from "@/lib/coach/coachingSpec";

export const STARTER_SPECS: Record<string, CoachingSpec> = {
  shoulder_flexion: {
    format: 1,
    objectives: {
      clinical: "Restore active shoulder flexion range with good scapulohumeral rhythm, and build control through the whole range, without trunk or shoulder-girdle compensation.",
      patient: "Lift your arm higher and more easily, for reaching up to shelves, washing your hair and getting dressed.",
    },
    why: "Lifting your arm in front of you, smoothly and with control, is what lets you reach for things in everyday life.",
    phases: [
      { phase: "start", focus: "Sitting or standing tall, shoulders relaxed and level, arm resting by the side with the thumb pointing forward." },
      { phase: "lift", focus: "A slow, smooth lift straight in front, elbow straight, the shoulder blade moving with the arm but the shoulder not shrugging up." },
      { phase: "top", focus: "The arm in front, at the height the physio set, the body still and upright (no leaning back to get higher)." },
      { phase: "hold", focus: "Holding still at the top for the full count, breathing normally." },
      { phase: "lower", focus: "Lowering slowly with control, taking about as long as the lift; not letting the arm drop." },
    ],
    faults: [
      { id: "out_to_side", label: "Drifting out to the side",
        why: "A lift that swings out to the side turns it into a different movement and avoids the stiff range we want to work.",
        cues: ["Keep your arm in front of you, like reaching for a shelf.", "Bring your hand in line with your nose.", "Watch me: straight forward, then up."] },
      { id: "shoulder_hiking", label: "Shoulder hiking (shrugging)",
        why: "Shrugging lets the neck muscles do the work and is a common sign the shoulder is stiff or weak; it builds a habit that keeps the shoulder painful.",
        cues: ["Keep your shoulder down and relaxed.", "Long neck, shoulder away from your ear.", "Only go as high as you can without shrugging."] },
      { id: "bent_elbow", label: "Bent elbow",
        why: "Bending the elbow shortens the lever, so the shoulder does less work and the height looks better than it is.",
        cues: ["Keep your arm straight, and lift it from the shoulder.", "Long arm, reach your fingers forward.", "Straighten the elbow, even if you don't go as high."] },
      { id: "trunk_lean", label: "Leaning back",
        why: "Leaning back fakes height through the spine instead of the shoulder.",
        cues: ["Sit tall, keep your body still.", "Back against the chair, only the arm moves."] },
      { id: "rushing", label: "Dropping the arm",
        why: "The slow way down builds control and strength; dropping it wastes half the exercise and can jar the shoulder.",
        cues: ["And lower it slowly.", "Take as long coming down as going up."] },
      { id: "short_hold", label: "Not holding at the top",
        why: "The hold is where control at the end of the range is built.",
        cues: ["Hold it there, count with me.", "Stay up until I say down."] },
      { id: "other_arm", label: "The other arm joining in",
        why: "The other arm lifting or bracing takes the work off the arm being trained.",
        cues: ["Let your other arm rest.", "Only this arm moves."] },
      { id: "uneven_arms", label: "Arms uneven",
        why: "In a both-arms raise, one arm lagging shows the weaker side doing less; the stronger one hides it.",
        cues: ["Lift both arms together.", "Keep your hands level as you go up."] },
    ],
    easier: [
      "Do it seated with the back supported.",
      "Lift with the thumb pointing up and the palm facing in.",
      "A shorter hold, or fewer repetitions with a rest in between.",
      "Go only as high as is comfortable without shrugging.",
    ],
    harder: [
      "A longer, slower lowering, counting to four on the way down.",
      "Standing instead of seated, if the physio allows it.",
      "A longer hold at the top, up to the physio's stretch target.",
    ],
    stopIf: [
      "The patient says it hurts, or pain is clearly increasing with each repetition.",
      "The quality falls three repetitions in a row (lower, shrugging, leaning) despite cues.",
      "Dizziness, breathlessness or chest pain: stop and suggest calling someone they trust.",
      "Pins and needles or numbness down the arm.",
    ],
    notes: "Starter draft written by Claude. Check the cues against your own practice, especially for patients after surgery, where the physio's precautions and ceiling always come first.",
  },
};

export const starterFor = (key: string | null): CoachingSpec | null => (key && STARTER_SPECS[key]) || null;
