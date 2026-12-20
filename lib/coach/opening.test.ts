import { describe, expect, it } from "vitest";
import { openingPoint, exerciseWords, greetingOk, fallbackGreeting, greetingPrompt, openerWords, cameraWords, GREETING_MAX_WORDS } from "./opening";
import type { PatientHistory } from "@/lib/patient/history";

const h = (o: Partial<PatientHistory> = {}): PatientHistory =>
  ({ sessions: 4, lastAt: "2026-12-18T20:00:00Z", daysSince: 1, streak: 3, thisWeek: 4, lastFeedback: null, exercises: {}, ...o });
const TODAY = ["shoulder_abduction_left", "shoulder_flexion_right", "knee_extension_right", "sit_to_stand", "standing_side_bend_right"];

describe("v0.128.0 (run A-E8A38423, the owner: \"sometimes it makes no sense how she starts\"): the opening", () => {
  it("ONE thing from earlier sessions, what matters most first", () => {
    expect(openingPoint(null).kind).toBe("first");
    expect(openingPoint(h(), 1).kind).toBe("repeat");
    expect(openingPoint(h({ lastFeedback: "hard", lastQuestionnaire: { v: 1, answers: { pain: 6 }, skipped: [], at: null } as never })).kind).toBe("pain");
    expect(openingPoint(h({ lastFeedback: "hard" })).kind).toBe("hard");     // not "hard" AND "a brilliant run"
    expect(openingPoint(h({ daysSince: 12, streak: 0 })).kind).toBe("gap");
    expect(openingPoint(h()).line).toBe("That's 3 days in a row, brilliant.");
    expect(openingPoint(h({ streak: 0, daysSince: 0 })).kind).toBe("today");
    for (const p of [openingPoint(null), openingPoint(h({ lastFeedback: "hard" })), openingPoint(h(), 2)]) expect(p.line).not.toMatch(/\?/);
  });

  it("today's exercises in everyday words, never the list as written", () => {
    expect(exerciseWords(TODAY)).toBe("arm lifts, leg straightening and a few other moves");
    expect(exerciseWords(TODAY.slice(0, 3))).toBe("arm lifts and leg straightening");
    expect(exerciseWords(["standing_side_bend_left"])).toBe("side bends");
  });

  it("the AI's words are said only without a question, a name, degrees, a greeting or a list, and short", () => {
    const names = ["Leena", "Leena"];
    expect(greetingOk("Last time felt hard, so we'll take it easy today with some arm lifts and side bends.", names)).toBe(true);
    expect(greetingOk("How's the shoulder feeling today?", names)).toBe(false);
    expect(greetingOk("Great to see you again, Leena.", names)).toBe(false);
    expect(greetingOk("Good evening! Ready for arm lifts?", names)).toBe(false);
    expect(greetingOk("Last time you reached 132 degrees.", names)).toBe(false);
    expect(greetingOk(Array(GREETING_MAX_WORDS + 1).fill("word").join(" "), names)).toBe(false);
    expect(fallbackGreeting(openingPoint(h({ lastFeedback: "hard" })), TODAY.slice(0, 3)))
      .toBe("Last time felt hard, so we'll take it nice and easy today. Today it's arm lifts and leg straightening.");
    const pr = greetingPrompt({ coach: "Leena", opener: "Good evening!", point: openingPoint(h()), slugs: TODAY });
    expect(pr.system).toMatch(/Never ask a question/);
    expect(pr.user).toMatch(/3-day streak/);
    expect(pr.user).not.toMatch(/shoulder_|Arm Out/);
  });

  it("a patient who shares the coach's name doesn't hear \"Good evening, Leena! It's Leena.\"", () => {
    expect(openerWords("Leena", "Leena", 19, false)).toBe("Good evening! It's me, your coach. Give me a moment to get your session ready.");
    expect(openerWords("Neeraj", "Leena", 9, false)).toBe("Good morning, Neeraj! It's Leena. Give me a moment to get your session ready.");
  });

  it("the camera's words: short, only what they need now", () => {
    const w = cameraWords({ full: true, setup: "Face the screen, about two big steps back.", video: true, stop: "If you ever want to stop, cross your arms over your chest and hold them there." });
    expect(w).toBe("Now I'll turn on your camera, so I can see you and guide you. Face the screen, about two big steps back. Leave room for all of you, head to feet. As you agreed, I'll record a video of your exercises for your physio. If you ever want to stop, cross your arms over your chest and hold them there.");
    expect(cameraWords({ full: false })).toBe("Now I'll turn on your camera, so I can see you and guide you.");
  });
});
