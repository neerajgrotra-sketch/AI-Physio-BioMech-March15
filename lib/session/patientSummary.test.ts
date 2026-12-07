import { describe, expect, it } from "vitest";
import {
  encodePatientSummary, fallbackSummary, headline, parsePatientAi, patientPrompt, patientSummary, readPatientSummary, tipFor,
  type SummaryInput,
} from "@/lib/session/patientSummary";

const ex = (name: string, slug: string, successful: number, prescribed: number, fails: string[] = []) => ({ name, slug, successful, prescribed, fails });

describe("headline", () => {
  it("every exercise done", () => {
    expect(headline({ firstName: "Leena", exercises: [ex("Right Arm Raise", "shoulder_flexion_right", 6, 6)], notDone: [] }))
      .toBe("Well done, Leena: every exercise done, 6 reps counted.");
  });
  it("finished early", () => {
    expect(headline({ exercises: [ex("A", "a", 5, 6), ex("B", "b", 3, 6)], notDone: ["C", "D"] }))
      .toBe("Good work: 2 of 4 exercises, 8 reps counted.");
  });
  it("nothing counted", () => {
    expect(headline({ exercises: [], notDone: ["A"] })).toMatch(/^Thanks for getting set up/);
  });
});

describe("fallbackSummary", () => {
  it("names a full exercise and the commonest miss", () => {
    const s = fallbackSummary({
      exercises: [ex("Right Arm Raise", "shoulder_flexion_right", 6, 6), ex("Left Arm Raise", "shoulder_flexion_left", 3, 6, ["failed_hold", "failed_hold", "failed_height"])],
      notDone: [],
    });
    expect(s.well).toBe("You did every rep of Right Arm Raise.");
    expect(s.next).toBe("Hold each one for the full count before you lower.");
  });
  it("all done, nothing missed", () => {
    const s = fallbackSummary({ exercises: [ex("A", "a", 6, 6)], notDone: [] });
    expect(s.well).toMatch(/every rep of every exercise/);
    expect(s.next).toMatch(/Keep it up/);
  });
  it("exercises left", () => {
    expect(fallbackSummary({ exercises: [ex("A", "a", 6, 6)], notDone: ["B"] }).next).toMatch(/exercises that are left/);
  });
  it("felt hard", () => {
    expect(fallbackSummary({ exercises: [ex("A", "a", 6, 6)], notDone: [], feedback: "hard" }).next).toMatch(/gently/);
  });
});

describe("tipFor", () => {
  it("speaks the movement", () => {
    expect(tipFor("failed_form", "shoulder_abduction_left")).toMatch(/out to the side/);
    expect(tipFor("failed_form", "shoulder_flexion_right")).toMatch(/in front of you/);
    expect(tipFor("failed_height", "knee_extension_right")).toMatch(/straighten your leg/);
    expect(tipFor("nonsense", null)).toBeNull();
  });
});

describe("the AI's lines", () => {
  const input: SummaryInput = { firstName: "Leena", exercises: [ex("Left Arm Out", "shoulder_abduction_left", 4, 6, ["failed_form"])], notDone: ["Knee"] };
  it("the prompt has no degrees", () => {
    const p = patientPrompt(input);
    expect(p).toContain("Left Arm Out: 4 of 6 reps counted; missed reps were: form");
    expect(p).toContain("Knee: not done today");
  });
  it("good JSON is used", () => {
    const s = patientSummary(input, 'Sure: {"well": "Your left arm went out nice and wide.", "next": "Keep your arm out to the side as you lift."}');
    expect(s).toEqual({ v: 1, well: "Your left arm went out nice and wide.", next: "Keep your arm out to the side as you lift.", ai: true });
  });
  it("degrees, clinical words, too long or not JSON fall back", () => {
    expect(parsePatientAi('{"well": "You reached 95°.", "next": "Hold longer."}')).toBeNull();
    expect(parsePatientAi('{"well": "Great abduction today.", "next": "Hold longer."}')).toBeNull();
    expect(parsePatientAi(`{"well": "${"a".repeat(130)}", "next": "Hold longer."}`)).toBeNull();
    expect(parsePatientAi("Well done!")).toBeNull();
    expect(patientSummary(input, null).ai).toBe(false);
  });
  it("saved and read back", () => {
    const s = patientSummary(input, null);
    expect(readPatientSummary(encodePatientSummary(s))).toEqual({ well: s.well, next: s.next });
    expect(readPatientSummary("Some old text")).toBeNull();
    expect(readPatientSummary(null)).toBeNull();
  });
});
