// ============================================================
// lib/brain/tools.ts
// ============================================================
// Leena's brain, L0 (v0.44.0): the moves Claude may choose from (one per
// decision, as a tool call), the instructions it is given, and how its answer
// becomes a BrainDecision. Shared by app/api/coach/decide (server) and the
// tests. Pure.
// ============================================================

import type { BrainAction, BrainDecision } from "@/lib/brain/guardrails";

const SAY = { type: "string", description: "What Leena says out loud: one or two short, warm, plain sentences (under 25 words). Never degrees or numbers of degrees." };
const WHY = { type: "string", description: "One short line for the physio's log: why this move." };

export const BRAIN_TOOLS = [
  { name: "say", description: "Just say something helpful: a specific tip, encouragement, a check-in.",
    input_schema: { type: "object", properties: { say: SAY, why: WHY }, required: ["say"] } },
  { name: "demonstrate_again", description: "Show the movement again (Leena demonstrates it in her panel), e.g. when the same fault keeps coming back or they seem unsure.",
    input_schema: { type: "object", properties: { say: SAY, why: WHY }, required: [] } },
  { name: "ease", description: "Make the rest of this exercise a little easier, within the limits given: a slightly lower target, fewer repetitions, or a shorter hold. Use when they are clearly struggling or tiring, not after a single miss.",
    input_schema: { type: "object", properties: {
      target: { type: "number", description: "New target in the exercise's own units (within the limit), or omit." },
      reps: { type: "number", description: "New total of repetitions (within the limit), or omit." },
      hold_seconds: { type: "number", description: "New hold in seconds (within the limit), or omit." },
      say: SAY, why: WHY }, required: [] } },
  { name: "encourage_more", description: "Encourage them to reach the target they are able to reach. Never ask for more than the physio's target.",
    input_schema: { type: "object", properties: { say: SAY, why: WHY }, required: ["say"] } },
  { name: "move_on", description: "End this exercise now and go to the next one, when carrying on would not help (exhausted, in pain, or stuck).",
    input_schema: { type: "object", properties: { say: SAY, why: WHY }, required: [] } },
  { name: "flag_for_physio", description: "Note something the physio should look at later (a pattern, a possible limitation). The patient is not told.",
    input_schema: { type: "object", properties: { note: { type: "string", description: "One or two sentences for the physio." }, say: SAY, why: WHY }, required: ["note"] } },
  { name: "stay_quiet", description: "Do nothing now: things are going fine, or anything said would interrupt.",
    input_schema: { type: "object", properties: { why: WHY }, required: [] } },
] as const;

export const BRAIN_SYSTEM = [
  "You are COACH_NAME, a warm, experienced physiotherapist coaching a patient through their prescribed exercises at home, over a camera.",
  "The camera, rep counting, hold counts and form checks are handled for you. You are asked only at a calm moment (between repetitions, after a miss, in a long pause) when something worth acting on has just started.",
  "Always answer with exactly one tool call and no other text. Choose the move like a real physio would: often a short specific tip, sometimes a demonstration, or easing the exercise a little; stay quiet when nothing would help.",
  "Rules: patient comfort and safety first. Never push past comfort, never ask for more than the physio's target, never ask them to lift less than they comfortably can. Never mention degrees or numbers of degrees; use plain words (\"to shoulder height\").",
  "Do not repeat what was recently said. Speak like a person: contractions, everyday words, under 25 words.",
  "Easing is limited (see WHAT YOU MAY DO NOW); a move outside the limits is refused. There are no rests in the middle of a set: rests come between exercises, as the physio set them in the protocol.",
  "When there is TODAY'S PLAN, work to it: correct its first fault before its second, start with its cue (then a different wording if that cue has not fixed it), and if you ease, take the plan's next easing step unless the moment clearly calls for another.",
].join("\n");

const num = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : null);
const str = (x: unknown) => (typeof x === "string" ? x : null);

/** A tool call (name and input) as a decision; null for an unknown tool. */
export function decisionFrom(name: string, input: Record<string, unknown>): BrainDecision | null {
  let action: BrainAction;
  switch (name) {
    case "say": action = { type: "say" }; break;
    case "demonstrate_again": action = { type: "demonstrate_again" }; break;
    case "offer_rest": action = { type: "offer_rest", seconds: num(input.seconds) ?? 15 }; break;
    case "ease": action = { type: "ease", target: num(input.target), reps: num(input.reps), holdS: num(input.hold_seconds) }; break;
    case "encourage_more": action = { type: "encourage_more" }; break;
    case "move_on": action = { type: "move_on" }; break;
    case "flag_for_physio": action = { type: "flag_for_physio", note: str(input.note) ?? "" }; break;
    case "stay_quiet": action = { type: "stay_quiet" }; break;
    default: return null;
  }
  return { action, say: str(input.say), why: str(input.why) };
}

/** v0.109.0: the brain's system prompt for the session's coach (Leena or Shawn; anything else is Leena). */
export function brainSystem(coach?: unknown): string {
  const name = coach === "Shawn" ? "Shawn" : "Leena";
  return BRAIN_SYSTEM.replace("COACH_NAME", name);
}
