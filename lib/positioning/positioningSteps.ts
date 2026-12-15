// ============================================================
// lib/positioning/positioningSteps.ts
// ============================================================
// The positioning checklist the coach panel shows (SessionRunner, left
// panel, while the patient is being placed): which steps are done, which
// one is being worked on now, and which are still to come. The position
// coach (positionCoach.ts) reports only the FIRST thing to fix, in a fixed
// order, so everything before it is already right.
// Pure. Tested by positioningSteps.test.ts.
// ============================================================

export type StepStatus = "done" | "now" | "todo";
export type PositioningStep = { key: string; label: string; short: string; status: StepStatus };

// The coach's checks, in the order it makes them, and the issue ids of each.
// v0.36.0 (the owner: "your whole body fits" was ticked with only the head and shoulders in view, for a seated arm
// exercise that needs only the upper body): "you fit in the picture"; and a short label for the compact row.
const STEPS: Array<{ key: string; label: string; short: string; ids: string[] }> = [
  { key: "view", label: "I can see you", short: "I see you", ids: ["no_person", "looking", "look_close"] },
  { key: "facing", label: "Facing the right way", short: "Facing", ids: ["face_front", "turn_side", "wrong_side", "turned_away"] },
  { key: "fit", label: "You fit in the picture, with room to move", short: "In the picture", ids: ["too_close", "tilt_up", "tilt_down", "too_far", "too_close_wide", "setup_close"] },
  { key: "posture", label: "Sitting or standing, as the exercise needs", short: "Sit or stand", ids: ["sit_down", "stand_up", "posture_unseen", "stand_choice", "stand_wait", "setup_offer", "setup_sit", "setup_stand"] },
  { key: "still", label: "Hold still for a moment", short: "Hold still", ids: ["hold_still"] },
];

/**
 * The checklist for the current issue. `locked` = placed: every step done.
 * An unknown issue id marks the first step as the one being worked on.
 */
export function positioningSteps(issueId: string | null, locked: boolean): PositioningStep[] {
  let nowAt = locked ? STEPS.length : STEPS.findIndex((s) => issueId !== null && s.ids.includes(issueId));
  if (nowAt < 0) nowAt = issueId === null ? STEPS.length - 1 : 0;
  return STEPS.map((s, i) => ({
    key: s.key,
    label: s.label,
    short: s.short,
    status: i < nowAt ? "done" : i === nowAt ? "now" : "todo",
  }));
}
