// ============================================================
// lib/coach/opening.ts
// ============================================================
// v0.128.0 (run A-E8A38423, the owner: "check the starting words for Leena: how she recognizes the sessions done, asking
// for pain etc. Sometimes it makes no sense how she starts"). The opening was "Good evening, Leena! It's Leena." (the
// patient shares her name), then the AI's greeting, given every fact at once (the last session felt hard, a streak, the
// exercises), said "I know yesterday felt tough, so we'll take it nice and easy today. You're on a brilliant run, and
// some arm lifts, side bends, leg straighten…", and the camera's lines after it (set-up, the look, the video, the stop
// signal, last time's set-up): over a minute before the camera came on. When asked to "check in" about pain it asked a
// question she can't hear the answer to.
//
// Now: ONE thing from the history (`openingPoint`, by what matters most: an extra round, pain, a hard session, a long gap,
// a streak, the first session), today's exercises in everyday words (`exerciseWords`), and the AI's words checked
// (`greetingOk`: no question, short, no names, no degrees, no list) else a fixed line (`fallbackGreeting`). The camera's
// lines are shorter (`cameraWords`). Pure: opening.test.ts.
// ============================================================

import type { PatientHistory } from "@/lib/patient/history";
import { PAIN_ATTENTION } from "@/lib/session/questionnaire";
import { TUNING, TUNING_DEFAULTS } from "@/lib/coach/tuning";

export type OpeningPoint =
  | { kind: "pain"; fact: string; line: string }
  | { kind: "worse"; fact: string; line: string }
  | { kind: "hard"; fact: string; line: string }
  | { kind: "gap"; fact: string; line: string }
  | { kind: "streak"; fact: string; line: string }
  | { kind: "today"; fact: string; line: string }
  | { kind: "first"; fact: string; line: string }
  | { kind: "back"; fact: string; line: string }
  | { kind: "repeat"; fact: string; line: string };

/** The one thing from earlier sessions worth saying, with a fixed line for it. */
export function openingPoint(h: PatientHistory | null, repeatRound: number | null = null): OpeningPoint {
  if (repeatRound && repeatRound >= 1)
    return { kind: "repeat", fact: "They already finished this session today and chose to do it again.",
      line: "Another round, brilliant! We'll keep it light, and stop whenever you've had enough." };
  if (!h || !h.sessions) return { kind: "first", fact: "This is their first session.", line: "It's lovely to meet you, and we'll go at your pace." };
  const q = h.lastQuestionnaire?.answers;
  if (q?.pain !== undefined && q.pain >= PAIN_ATTENTION)
    return { kind: "pain", fact: `Last time they rated their pain during the exercises ${q.pain} out of 10.`,
      line: "You told me last time the exercises were sore, so we'll go gently, and only as far as is comfortable." };
  if (q?.pain_change === 1)
    return { kind: "worse", fact: "Last time they said their pain was worse after the session.",
      line: "You said you were sorer after last time, so we'll take it gently today, and only as far as is comfortable." };
  if (h.lastFeedback === "hard")
    return { kind: "hard", fact: "They said the last session felt hard.", line: "Last time felt hard, so we'll take it nice and easy today." };
  if (h.daysSince !== null && h.daysSince > 7)
    return { kind: "gap", fact: `It has been ${h.daysSince} days since their last session.`, line: "It's good to have you back. We'll ease in gently." };
  if (h.streak >= 2)
    return { kind: "streak", fact: `They are on a ${h.streak}-day streak.`, line: `That's ${h.streak} days in a row, brilliant.` };
  if (h.daysSince === 0)
    return { kind: "today", fact: "They already did a session earlier today.", line: "Your second session today, well done." };
  return { kind: "back", fact: "They have done sessions before.", line: "Lovely to see you again." };
}

const FAMILIES: Array<[RegExp, string]> = [
  [/^shoulder_|_arm_|arm_raise/, "arm lifts"],
  [/side_bend/, "side bends"],
  [/^knee_|leg_straight/, "leg straightening"],
  [/sit_to_stand/, "standing up from the chair"],
  [/^hip_|march/, "leg lifts"],
  [/^elbow_|wrist_/, "arm bends"],
];

/** Today's exercises in everyday words, in the order they come, at most three kinds ("arm lifts, side bends and leg
 *  straightening"). */
export function exerciseWords(slugs: string[]): string {
  const kinds: string[] = [];
  for (const s of slugs) {
    const k = FAMILIES.find(([re]) => re.test(s))?.[1] ?? "a few other moves";
    if (!kinds.includes(k)) kinds.push(k);
  }
  const shown = kinds.slice(0, 3);
  if (kinds.length > 3) shown[2] = "a few other moves";
  return shown.length <= 1 ? (shown[0] ?? "a few gentle moves") : `${shown.slice(0, -1).join(", ")} and ${shown[shown.length - 1]}`;
}

export const GREETING_MAX_WORDS = TUNING_DEFAULTS.greetingMaxWords; // the default; live: TUNING.greetingMaxWords

/** Whether the AI's greeting can be said: no question (she can't hear the answer), short, no names (said already),
 *  no degrees, no list. */
export function greetingOk(text: string, names: string[]): boolean {
  const t = text.trim();
  if (!t || /\?/.test(t) || /°|degrees?\b/i.test(t) || /^\s*[-*•\d]/m.test(t)) return false;
  if (t.split(/\s+/).length > TUNING.greetingMaxWords) return false;
  if (/\b(good (morning|afternoon|evening)|hello|hi there)\b/i.test(t)) return false;
  for (const n of names) if (n && new RegExp(`\\b${n.replace(/[^\w]/g, "")}\\b`, "i").test(t)) return false;
  return true;
}

/** The fixed greeting: the point's line, and today's exercises. */
export function fallbackGreeting(point: OpeningPoint, slugs: string[]): string {
  return `${point.line} Today it's ${exerciseWords(slugs)}.`;
}

/** The AI's instructions for the greeting. */
export function greetingPrompt(o: { coach: string; opener: string; point: OpeningPoint; slugs: string[]; goal?: string | null }): { system: string; user: string } {
  return {
    system: `You are ${o.coach}, a warm physiotherapist talking to a patient by voice. You have just said: "${o.opener}" `
      + `Carry on in one or two short spoken sentences, ${Math.max(10, TUNING.greetingMaxWords - 5)} words at most in all: plain everyday words, contractions. `
      + "Mention only the one thing you are given about earlier sessions, and what they will do today in the words given. "
      + "Never ask a question: you cannot hear the answer. Do not say hello, the time of day, or anyone's name. "
      + "No lists, no numbers of degrees, no exercise names as written. Do not mention the camera or positioning.",
    user: `About earlier sessions: ${o.point.fact}\nToday they will do: ${exerciseWords(o.slugs)}.`
      + (o.goal ? `\nTheir own goal, from their physio: "${o.goal}" (link to it only if it fits in a few words).` : ""),
  };
}

/** The opener said at Begin. When the patient shares the coach's name, neither name is said twice in a row. */
export function openerWords(firstName: string, coach: string, hour: number, firstSession: boolean): string {
  const tod = hour < 12 ? "morning" : hour < 17 ? "afternoon" : "evening";
  const same = !!firstName && firstName.toLowerCase() === coach.toLowerCase();
  const hi = `Good ${tod}${firstName && !same ? `, ${firstName}` : ""}!`;
  if (same) return firstSession
    ? `${hi} I'm ${coach}, your coach. We share a name! Give me a moment to get your session ready.`
    : `${hi} It's me, your coach. Give me a moment to get your session ready.`;
  return firstSession
    ? `${hi} I'm ${coach}, your coach. Give me a moment to get your session ready.`
    : `${hi} It's ${coach}. Give me a moment to get your session ready.`;
}

/** What she says as the camera comes on: short, only what they need now. */
export function cameraWords(o: { full: boolean; setup?: string | null; hearing?: string | null; video?: boolean; stop?: string | null }): string {
  return [
    o.hearing ?? null,
    "Now I'll turn on your camera, so I can see you and guide you.",
    o.setup ?? null,
    o.full ? "Leave room for all of you, head to feet." : null,
    o.video ? "As you agreed, I'll record a video of your exercises for your physio." : null,
    o.stop ?? null,
  ].filter(Boolean).join(" ");
}
