import { describe, expect, it } from "vitest";
import { QUESTIONS, answerWords, cleanQuestionnaire, feelingOf, questionnaireFacts } from "@/lib/session/questionnaire";
import { alertsOf, levelOf, type AlertInput } from "@/lib/review/alerts";
import { cleanSession } from "@/lib/session/resultsPayload";
import { buildHistory, historyFacts } from "@/lib/patient/history";

const base: AlertInput = { ended: "complete", exercisesDone: 3, exercisesTotal: 3, reps: 18, misses: 0, reach: 110, score: 100, feeling: null };
const q = (answers: Record<string, number>, skipped: string[] = []) => ({ v: 1, answers, skipped, at: "2026-12-13T10:00:00Z" });

describe("the after-session questions", () => {
  it("has between three and five questions, with at least one about the coach", () => {
    expect(QUESTIONS.length).toBeGreaterThanOrEqual(3);
    expect(QUESTIONS.length).toBeLessThanOrEqual(5);
    expect(QUESTIONS.some((x) => x.about === "coach")).toBe(true);
    expect(QUESTIONS.find((x) => x.id === "pain")!.choices.map((c) => c.value)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it("keeps only known questions and their own values", () => {
    const c = cleanQuestionnaire({ answers: { pain: 3, effort: 9, helpful: 5, other: 1 }, skipped: ["clear", "pain", "nope"], at: "2026-12-13T10:00:00Z" });
    expect(c).toEqual({ v: 1, answers: { pain: 3, helpful: 5 }, skipped: ["clear"], at: "2026-12-13T10:00:00.000Z" });
    expect(cleanQuestionnaire({ answers: {} })).toBeNull();
    expect(cleanQuestionnaire("x")).toBeNull();
  });

  it("says the answers in words for the physio", () => {
    expect(answerWords("pain", 0)).toBe("0/10 (no pain)");
    expect(answerWords("pain", 6)).toBe("6/10");
    expect(answerWords("pain_change", 1)).toBe("Worse");
    expect(answerWords("effort", 3)).toBe("About right");
    expect(answerWords("helpful", 4)).toBe("Very (4/5)");
    expect(answerWords("clear", undefined)).toBeNull();
  });

  it("keeps the old great / okay / hard answer filled", () => {
    expect(feelingOf({ effort: 3, pain: 0 })).toBe("great");
    expect(feelingOf({ effort: 5 })).toBe("hard");
    expect(feelingOf({ effort: 3, pain_change: 1 })).toBe("hard");
    expect(feelingOf({ effort: 3, pain: 6 })).toBe("hard");
    expect(feelingOf({ effort: 1 })).toBe("okay");
    expect(feelingOf({ helpful: 5 })).toBeNull();
  });

  it("flags pain: 7 or more for safety, 4-6 for attention, worse after for attention", () => {
    const severe = alertsOf({ ...base, questionnaire: q({ pain: 8, pain_change: 1 }) });
    expect(severe.find((a) => a.id === "pain")).toMatchObject({ level: "safety", label: "Pain 8/10" });
    expect(severe.find((a) => a.id === "pain")!.detail).toContain("worse than before");
    expect(severe.some((a) => a.id === "pain_worse")).toBe(false);
    expect(levelOf(severe)).toBe("safety");
    expect(alertsOf({ ...base, questionnaire: q({ pain: 4 }) }).find((a) => a.id === "pain")!.level).toBe("attention");
    expect(alertsOf({ ...base, questionnaire: q({ pain: 3 }) }).some((a) => a.id === "pain")).toBe(false);
    expect(alertsOf({ ...base, questionnaire: q({ pain: 2, pain_change: 1 }) }).find((a) => a.id === "pain_worse")!.level).toBe("attention");
  });

  it("flags a hard session and a poorly rated coach, and nothing for good answers", () => {
    const a = alertsOf({ ...base, feeling: "hard", questionnaire: q({ effort: 5, clear: 1, helpful: 4 }) });
    expect(a.find((x) => x.id === "hard")!.label).toBe("Too hard");
    expect(a.find((x) => x.id === "coach")).toMatchObject({ level: "attention", label: "Hard to follow Leena" });
    expect(alertsOf({ ...base, feeling: "great", questionnaire: q({ pain: 0, pain_change: -1, effort: 3, clear: 5, helpful: 5 }) })).toEqual([]);
    // Without the questions, the old answer still flags.
    expect(alertsOf({ ...base, feeling: "hard" }).some((x) => x.id === "hard")).toBe(true);
  });

  it("is saved with the results, cleaned", () => {
    const s = cleanSession({ started_at: "2026-12-13T09:00:00Z", completed_at: "2026-12-13T09:20:00Z", questionnaire: q({ pain: 2, bad: 3 }) });
    expect(s!.questionnaire).toEqual({ v: 1, answers: { pain: 2 }, skipped: [], at: "2026-12-13T10:00:00.000Z" });
  });

  it("tells the next greeting about pain and unclear instructions, gently", () => {
    expect(questionnaireFacts(cleanQuestionnaire(q({ pain: 1, clear: 5 })))).toEqual([]);
    const h = buildHistory([{ at: "2026-12-12T10:00:00Z", score: 90, exercises: [], questionnaire: q({ pain: 6, clear: 2 }) }], new Date("2026-12-13T10:00:00Z"));
    const facts = historyFacts(h).join(" ");
    expect(facts).toContain("pain during the exercises 6 out of 10");
    expect(facts).toContain("hard to follow");
  });
});
