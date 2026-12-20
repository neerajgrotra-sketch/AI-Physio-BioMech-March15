// ============================================================
// lib/vision/prompt.ts
// ============================================================
// What Claude is told when Leena looks (v0.56.0, lib/vision/look.ts): the system prompt and the one tool it answers
// with (`report_look`). Pure. app/api/coach/look sends it with the picture.
// ============================================================

import { AIDS_SEEN, ISSUES, POSE_CHOICES, SPACE_CHOICES } from "@/lib/vision/look";
import { STUCK_CAUSES, STUCK_MOVES } from "@/lib/setup/stuck";

export const LOOK_SYSTEM = `You are the eyes of Leena, a warm physiotherapy coach who guides patients through home exercises by webcam.
A camera tracks the patient's body points to count repetitions, but it cannot see the room. You get one still picture
of the patient's set-up, with their face pixelated on purpose, and what this position needs.

Check only what matters for doing these exercises safely and for the camera to see them:
- safety: a chair on wheels or a swivel chair when they will stand up or lean; too little clear space round them;
  things on the floor where they will stand; a walker or cane out of reach when they will stand;
- the camera: too low, too high or tilted, so part of the body the exercise needs is cut off or seen at a steep angle;
- lighting: too dark, or a bright window or lamp behind them;
- clothing: loose or baggy clothes hiding the elbows, knees or hips that the exercises need;
- armrests or furniture in the way of the movement, or hiding part of the body;
- someone else or a pet in view.

Rules:
- Answer by calling report_look exactly once.
- Report only real problems you can see; if the set-up is fine, ok is true with no issues and no line to say.
- scene: one short factual description of the set-up for the physio (chair, room, light, aids), under 25 words.
- space: describe the set-up for the physio, every field, choosing "unclear" when you can't tell; notes are two to
  four plain sentences on how the space suits these exercises (seating, room to move, light, the camera's view, what
  could help). Describe the space and the set-up, never the person.
- say: if something needs fixing, ONE line Leena says to the patient, warm and plain, at most 25 words, the most
  important problem first (safety first), telling them what to do. No degrees, no numbers, no medical words.
- Never comment on the person's appearance, body, age, home or tidiness beyond safety, and never guess who they are.
- pose (only when the text says the picture is of the calibration lift, or asks whether they sit or stand): which arm is raised, in the patient's own
  left and right (the picture is not mirrored: their left side appears on the right of the picture), whether it is
  raised forward in front of them or out to the side, whether the elbow is straight, and whether they sit or stand.
  "unclear" when you can't tell. Describe the movement only.
- stuck (only when the text says the set-up is stuck): Leena has tried the usual way and it isn't working. From the
  picture and what she tried, pick the likeliest cause (in_hand: something held, like a phone; natural_rest: the arms
  are simply resting, on a lap or an armrest, and only look restless to the camera; not_understanding: they don't seem
  to follow the request), and ONE move from the moves the text allows. say: one new, plain line (not what she has been
  saying), at most 25 words, telling them what to do, e.g. "Could you put the phone down for a moment, so I can see
  both hands?". detail: a few words on what you see, for the physio. Choose none if nothing would help.
- Never diagnose or give medical advice. If unsure, say less.`;

export const LOOK_TOOL = {
  name: "report_look",
  description: "Report what you see in the patient's set-up.",
  input_schema: {
    type: "object",
    properties: {
      ok: { type: "boolean", description: "True when nothing needs fixing." },
      issues: {
        type: "array",
        items: {
          type: "object",
          properties: {
            kind: { type: "string", enum: [...ISSUES] },
            detail: { type: "string", description: "What you see, a few words." },
          },
          required: ["kind", "detail"],
        },
      },
      scene: { type: "string", description: "The set-up in under 25 words, for the physio." },
      say: { type: "string", description: "One line for Leena to say if something needs fixing; empty when ok." },
      space: {
        type: "object",
        description: "The set-up as you see it, for the physio. Fill every field; 'unclear' when you can't tell.",
        properties: {
          room: { type: "string", enum: [...SPACE_CHOICES.room] },
          seating: { type: "string", enum: [...SPACE_CHOICES.seating], description: "What they sit on (or standing)." },
          clear_space: { type: "string", enum: [...SPACE_CHOICES.clear_space], description: "Room round them for these movements." },
          floor: { type: "string", enum: [...SPACE_CHOICES.floor] },
          lighting: { type: "string", enum: [...SPACE_CHOICES.lighting] },
          camera_height: { type: "string", enum: [...SPACE_CHOICES.camera_height] },
          camera_distance: { type: "string", enum: [...SPACE_CHOICES.camera_distance] },
          camera_tilt: { type: "string", enum: [...SPACE_CHOICES.camera_tilt] },
          body_in_view: { type: "string", enum: [...SPACE_CHOICES.body_in_view] },
          clothing: { type: "string", enum: [...SPACE_CHOICES.clothing], description: "Whether clothes let the joints be seen." },
          aids_seen: { type: "array", items: { type: "string", enum: [...AIDS_SEEN] }, description: "Mobility aids in view." },
          others: { type: "array", items: { type: "string", enum: ["person", "pet"] }, description: "Anyone else in view." },
          notes: { type: "string", description: "Two to four sentences for the physio on how the space suits these exercises. Never the person's appearance." },
        },
        required: ["room", "seating", "clear_space", "floor", "lighting", "camera_height", "camera_distance", "camera_tilt", "body_in_view", "clothing", "aids_seen", "others", "notes"],
      },
      pose: {
        type: "object",
        description: "Calibration pictures, and pictures asking whether they sit or stand, only: what the arms are doing and the posture. 'unclear' when you can't tell.",
        properties: {
          arm_up: { type: "string", enum: [...POSE_CHOICES.arm_up], description: "Which arm is raised, the patient's own left/right." },
          direction: { type: "string", enum: [...POSE_CHOICES.direction], description: "Raised forward in front of them, or out to the side." },
          elbow: { type: "string", enum: [...POSE_CHOICES.elbow] },
          posture: { type: "string", enum: [...POSE_CHOICES.posture] },
          notes: { type: "string", description: "One short sentence on the lift, for the physio." },
        },
        required: ["arm_up", "direction", "elbow", "posture", "notes"],
      },
      stuck: {
        type: "object",
        description: "Only when the text says the set-up is stuck: the likeliest cause and the one move to make.",
        properties: {
          cause: { type: "string", enum: [...STUCK_CAUSES] },
          move: { type: "string", enum: [...STUCK_MOVES], description: "One of the moves the text allows." },
          say: { type: "string", description: "A new plain line for Leena, at most 25 words, no numbers; empty for none." },
          detail: { type: "string", description: "What you see, a few words, for the physio." },
        },
        required: ["cause", "move", "say", "detail"],
      },
    },
    required: ["ok", "issues", "scene", "say", "space"],
  },
} as const;

/** v0.138.0: LOOK_SYSTEM with the clinic's own instructions (Coach Lab `setupLookNotes`, read on the server from the
 * session's clinic), as things to check below the fixed rules: they never change the tool or its fields. */
export function lookSystemWith(notes: string): string {
  const n = notes.trim();
  return n ? `${LOOK_SYSTEM}\n\nThe clinic also asks you to check the following. Report anything it raises as a set-up concern in your usual way; it does not change your tool or its fields:\n<clinic_instructions>\n${n.replace(/<\/?clinic_instructions>/gi, "")}\n</clinic_instructions>` : LOOK_SYSTEM;
}
