import { describe, it, expect } from "vitest";
import { cleanPlan, cleanSavedPlans, planItems, planLine, planRequestText, plansFrom, aimLine, planFacts } from "@/lib/coach/exercisePlan";
import { STARTER_SPECS } from "@/lib/coach/starterSpecs";
import { exerciseFacts, type BriefExercise } from "@/lib/brief/brief";
import { cleanSession } from "@/lib/session/resultsPayload";

const spec = STARTER_SPECS.shoulder_flexion;
const brief = (over: Partial<BriefExercise> = {}): BriefExercise => ({
  slug: "shoulder_flexion_right", name: "Right Arm Raise", why: "Shoulder mobility", note: "Go gently today",
  stretch: 120, target: 100, restAfterMs: null, watch: ["out_to_side"], spec, specVersion: 2, ...over,
});
const good = {
  index: 0, aim: "Let's keep that arm nice and straight today, like last time",
  focus: [{ faultId: "bent_elbow", cue: "Keep your elbow long." }, { faultId: "out_to_side", cue: "Bring it in front of you." }],
  ease: ["demonstrate", "hold", "nonsense"], success: "Five straight-armed lifts to shoulder height.", why: "Elbow bent last session.",
};

describe("exercise plan (C2)", () => {
  it("keeps a good plan, tidies the aim and drops unknown ease steps", () => {
    const p = cleanPlan(good, spec)!;
    expect(p.aim).toBe("Let's keep that arm nice and straight today, like last time.");
    expect(p.focus.map((f) => f.faultId)).toEqual(["bent_elbow", "out_to_side"]);
    expect(p.focus[0].label).toBe(spec.faults.find((f) => f.id === "bent_elbow")!.label);
    expect(p.ease).toEqual(["demonstrate", "hold"]);
    expect(aimLine(p)).toBe(p.aim);
    expect(planLine("Right Arm Raise", p)).toMatch(/first .*then/);
  });

  it("refuses an aim with degrees or too many words", () => {
    expect(cleanPlan({ ...good, aim: "Lift to 90° today" }, spec)).toBeNull();
    expect(cleanPlan({ ...good, aim: "one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen" }, spec)).toBeNull();
    expect(cleanPlan({ ...good, aim: "" }, spec)).toBeNull();
  });

  it("leaves out faults not in the spec and falls back to the spec's cue", () => {
    const p = cleanPlan({ ...good, focus: [{ faultId: "made_up", cue: "x" }, { faultId: "out_to_side", cue: "Lift to 100 degrees." }] }, spec)!;
    expect(p.focus).toHaveLength(1);
    expect(p.focus[0].cue).toBe(spec.faults.find((f) => f.id === "out_to_side")!.cues[0]);
    const none = cleanPlan({ ...good, focus: [] }, spec)!;
    expect(none.focus[0].faultId).toBe(spec.faults[0].id);
  });

  it("asks only for exercises with a spec, and puts the physio's settings and the spec in the request", () => {
    const items = planItems([brief(), brief({ spec: null, slug: "knee_extension_right", name: "Right Leg" })], ["Right Arm Raise", "Right Leg"]);
    expect(items.map((i) => i.index)).toEqual([0]);
    const text = planRequestText(items, { history: ["3 earlier sessions"], goal: "Reach the top shelf", profile: null });
    expect(text).toMatch(/Reach the top shelf/);
    expect(text).toMatch(/3 earlier sessions/);
    expect(text).toMatch(/EXERCISE 0: Right Arm Raise/);
    expect(text).toMatch(/Go gently today/);
    expect(text).toMatch(/Fault ids in this spec: out_to_side/);
  });

  it("matches answers to the exercises by index, once each", () => {
    const items = planItems([brief(), null, brief()], ["A", "B", "C"]);
    const plans = plansFrom({ plans: [good, { ...good, index: 1 }, { ...good, index: 2, aim: "Up to 90 degrees" }, { ...good, aim: "Again" }] }, items);
    expect(Array.from(plans.keys())).toEqual([0]);
    expect(plansFrom(null, items).size).toBe(0);
  });

  it("goes into the AI's facts for the exercise", () => {
    const p = cleanPlan(good, spec)!;
    expect(planFacts(null)).toEqual([]);
    expect(exerciseFacts(brief({ plan: p })).join(" ")).toMatch(/TODAY'S PLAN/);
    expect(exerciseFacts(brief({ plan: null })).join(" ")).not.toMatch(/TODAY'S PLAN/);
  });

  it("is saved with the run, cleaned", () => {
    const p = cleanPlan(good, spec)!;
    const saved = [{ ...p, slug: "shoulder_flexion_right", name: "Right Arm Raise", specVersion: 2 }, { slug: "x" }];
    expect(cleanSavedPlans(saved)).toHaveLength(1);
    expect(cleanSavedPlans([])).toBeNull();
    expect(cleanSavedPlans("nope")).toBeNull();
    const s = cleanSession({ started_at: "2026-12-12T10:00:00Z", completed_at: "2026-12-12T10:20:00Z", coach_plans: saved });
    expect(s?.coach_plans?.[0].aim).toBe(p.aim);
  });
});
