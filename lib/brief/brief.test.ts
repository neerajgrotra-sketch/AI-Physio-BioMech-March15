import { describe, expect, it } from "vitest";
import { clean, compileBrief, exerciseFacts, knows, noteLine, sessionFacts, stretchFor, MAX_NOTE } from "@/lib/brief/brief";
import { SessionLedger } from "@/lib/coaching/sessionLedger";

const base = () => compileBrief({
  patientName: "Mary Smith",
  goals: "  Lift my granddaughter\n again ",
  objective: "Improve right shoulder flexion range.",
  context: null,
  minutes: 12.4,
  exercises: [
    { slug: "shoulder_flexion_right", name: "Right Arm Raise", clinicalObjective: "Restore flexion after rotator cuff repair", note: "Keep your elbow soft.", encourage: 140, target: 110, restAfterMs: 20000 },
    { slug: "knee_extension_right", name: "Right Leg Straighten", encourage: 5, target: 160 },
    { slug: "sit_to_stand", name: "Sit to Stand", encourage: 170, target: 160 },
  ],
});

describe("the Session Brief", () => {
  it("cleans what the physio typed: one line, trimmed, capped at a word", () => {
    const b = base();
    expect(b.patient).toEqual({ firstName: "Mary", goal: "Lift my granddaughter again", communication: {}, caregiver: false });
    expect(b.session.minutes).toBe(12);
    expect(clean("   ", 10)).toBeNull();
    expect(clean(42, 10)).toBeNull();
    const long = clean("word ".repeat(80), MAX_NOTE)!;
    expect(long.length).toBeLessThanOrEqual(MAX_NOTE + 1);
    expect(long.endsWith("…")).toBe(true);
  });

  it("the stretch: kept only above the target; knees from flexion; none for sit to stand", () => {
    const [arm, knee, sts] = base().exercises;
    expect(arm.stretch).toBe(140);
    expect(knee.stretch).toBe(175);
    expect(sts.stretch).toBeNull();
    expect(stretchFor("shoulder_flexion_right", 110, 110)).toBeNull();
    expect(stretchFor("shoulder_flexion_right", null, 110)).toBeNull();
  });

  it("the note is said as written, once, without doubled punctuation", () => {
    expect(noteLine("Keep your elbow soft.")).toBe("Your physio's note: Keep your elbow soft.");
    expect(noteLine("Go slowly")).toBe("Your physio's note: Go slowly.");
  });

  it("the AI's session record carries the goal, objective, why, note and stretch, never in degrees", () => {
    const b = base();
    const l = new SessionLedger();
    l.setBrief(b);
    l.startExercise({ index: 0, total: 3, name: "Right Arm Raise", slug: "shoulder_flexion_right", side: "right", target: 110, holdMs: 2000, repTarget: 6, at: 0, brief: b.exercises[0] });
    const s = l.summary(1000);
    expect(s).toMatch(/Lift my granddaughter again/);
    expect(s).toMatch(/Improve right shoulder flexion range/);
    expect(s).toMatch(/rotator cuff repair/);
    expect(s).toMatch(/Keep your elbow soft/);
    expect(s).toMatch(/Stretch target set by the physio: [a-z]/);
    expect(exerciseFacts(b.exercises[0]).join(" ")).not.toMatch(/\d+°/);
    // Nothing entered: nothing added.
    const empty = compileBrief({ exercises: [{ slug: "shoulder_flexion_right", name: "x" }] });
    expect(sessionFacts(empty)).toEqual([]);
    expect(exerciseFacts(empty.exercises[0])).toEqual([]);
  });

  it("What Leena knows: the plan in words, and the gaps with what they mean", () => {
    const k = knows(base(), { affectedSide: "right", seatedOrStanding: "seated only" });
    expect(k.lines[0]).toMatch(/greet Mary and remind them of their goal/);
    expect(k.lines[1]).toBe("3 exercises, about 12 minutes, seated only.");
    expect(k.lines.join(" ")).toMatch(/Right Arm Raise: encourages .* once the target is easy; says your note: "Keep your elbow soft."; then rests 20 s/);
    expect(k.gaps.map((g) => g.what)).toEqual(["No communication needs set"]);
    const bare = knows(compileBrief({ patientName: "Sam", exercises: [{ slug: "sit_to_stand", name: "Sit to Stand" }] }));
    expect(bare.gaps.map((g) => g.what)).toEqual(["No goal on the patient", "No affected side set", "No communication needs set", "No notes on the exercises"]);
  });
});

describe("the Brief, S2 (precautions, communication)", () => {
  it("caps the stretch at the ceiling and tells the AI never to go past it", async () => {
    const { compileBrief, exerciseFacts, sessionFacts, knows } = await import("./brief");
    const b = compileBrief({
      patientName: "Ann Lee", communication: { hearing: "hard_of_hearing" }, caregiver: true,
      exercises: [
        { slug: "shoulder_flexion_right", name: "Right Arm Raise", target: 100, encourage: 150, ceiling: 120, precautionNote: "post repair" },
        { slug: "shoulder_flexion_left", name: "Left Arm Raise", target: 118, encourage: 150, ceiling: 120 },
      ],
    });
    expect(b.exercises[0].stretch).toBe(120);
    expect(b.exercises[1].stretch).toBeNull(); // nothing left to stretch to
    const f = exerciseFacts(b.exercises[0]).join(" ");
    expect(f).toMatch(/PRECAUTION from the physio \(post repair\)/);
    expect(f).toMatch(/Never encourage them higher/);
    const s = sessionFacts(b).join(" ");
    expect(s).toMatch(/hard of hearing/);
    expect(s).toMatch(/caregiver/);
    const k = knows(b, { affectedSide: "right" });
    expect(k.lines.join(" ")).toMatch(/never coaches above 120°/);
    expect(k.gaps.map((g) => g.what)).not.toContain("No communication needs set");
  });
});

describe("the coaching spec in the Brief (v0.84.0, docs/COACH_PLAN.md C1)", () => {
  it("an approved spec goes to the AI with the exercise's facts", async () => {
    const { STARTER_SPECS } = await import("@/lib/coach/starterSpecs");
    const { forSlug } = await import("@/lib/coach/coachingSpec");
    const b = compileBrief({ exercises: [{ slug: "shoulder_flexion_right", name: "Right Arm Raise" }] });
    expect(exerciseFacts(b.exercises[0]).join(" ")).not.toMatch(/COACHING SPEC/);
    b.exercises[0].spec = forSlug(STARTER_SPECS.shoulder_flexion, "shoulder_flexion_right");
    const facts = exerciseFacts(b.exercises[0]).join("\n");
    expect(facts).toMatch(/COACHING SPEC/);
    expect(facts).toMatch(/Fault 1 \(most important\), Drifting out to the side/);
    expect(facts).not.toMatch(/Arms uneven/);
  });
});
