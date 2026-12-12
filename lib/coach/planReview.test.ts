import { describe, it, expect } from "vitest";
import { cleanReview, fallbackReview, readReview, reviewFacts, reviewRequestText } from "@/lib/coach/planReview";
import { cleanCycle, readCycle } from "@/lib/coach/planCycle";
import { PlanTracker } from "@/lib/coach/planTrack";
import { cleanPlan, type SavedPlan } from "@/lib/coach/exercisePlan";
import { STARTER_SPECS } from "@/lib/coach/starterSpecs";
import { cleanSession } from "@/lib/session/resultsPayload";

const spec = STARTER_SPECS.shoulder_flexion;
const plan = cleanPlan({ aim: "Keep that arm straight today", focus: [{ faultId: "bent_elbow", cue: "Keep your elbow long." }], ease: ["demonstrate"], success: "Five straight lifts.", why: "x" }, spec)!;
const plans: SavedPlan[] = [
  { ...plan, slug: "shoulder_flexion_right", name: "Right Arm Raise", specVersion: 2, index: 0 },
  { ...plan, slug: "shoulder_flexion_left", name: "Left Arm Raise", specVersion: 2, index: 1 },
];
function track() {
  const t = new PlanTracker();
  t.start(0, "shoulder_flexion_right", "Right Arm Raise", plan, spec, 0);
  t.rep({ ok: false, reason: "failed_straight_arm", at: 1000 });
  t.said("Keep your elbow long.", "coach", 1500);
  for (let i = 0; i < 5; i++) t.rep({ ok: true, reason: null, at: 3000 + i * 2000 });
  t.finish(15000, "done");
  return t.record();
}

describe("plan review (C4)", () => {
  it("the request has the plan, what happened live and how the session ended", () => {
    const text = reviewRequestText(plans, track(), [{ slug: "shoulder_flexion_right", counted: 5, prescribed: 5, attempted: 6 }], "stopped: the patient walked away");
    expect(text).toMatch(/walked away/);
    expect(text).toMatch(/5 counted of 5 prescribed/);
    expect(text).toMatch(/fixed after a cue 1/);
    expect(text).toMatch(/Left Arm Raise\n- Plan[\s\S]*Never started/);
  });

  it("keeps a good answer and refuses a bad one", () => {
    const r = cleanReview({ outcome: "partly", summary: "Right went well; left never started.", nextTime: "Start with the left.",
      exercises: [{ slug: "shoulder_flexion_right", outcome: "met", worked: "The cue fixed the elbow.", change: "Keep it.", nextFocus: "out to the side" },
        { slug: "nope", outcome: "met", worked: "", change: "", nextFocus: "" }] }, plans, "m", "t")!;
    expect(r.exercises).toHaveLength(1);
    expect(r.by).toBe("claude");
    expect(cleanReview({ outcome: "great", summary: "x", exercises: [] }, plans, null, "t")).toBeNull();
    expect(cleanReview({ outcome: "met", summary: "", exercises: [] }, plans, null, "t")).toBeNull();
  });

  it("judges from the numbers without the AI", () => {
    const r = fallbackReview(plans, track(), [{ slug: "shoulder_flexion_right", counted: 5, prescribed: 5, attempted: 6 }], "finished early", "t");
    expect(r.exercises.map((e) => e.outcome)).toEqual(["met", "not_reached"]);
    expect(r.outcome).toBe("partly");
    expect(r.exercises[0].worked).toMatch(/fixed bent elbow/i);
    expect(r.by).toBe("numbers");
  });

  it("goes into the next plan request, and reads back as stored", () => {
    const r = fallbackReview(plans, track(), [{ slug: "shoulder_flexion_right", counted: 5, prescribed: 5, attempted: 6 }], "completed", "t");
    const facts = reviewFacts(readReview(JSON.parse(JSON.stringify(r))));
    expect(facts[0]).toMatch(/Last session's plans/);
    expect(facts.some((f) => /Right Arm Raise: met/.test(f))).toBe(true);
    expect(reviewFacts(null)).toEqual([]);
  });

  it("the cycle is saved without a review from the browser", () => {
    const raw = { built: { at: "2026-12-12T10:00:00Z", model: "m", ms: 3000, basis: { session: ["Goal: shelf"], exercises: [{ index: 0, lines: ["Coaching spec v2"] }] } },
      track: track(), review: { outcome: "met", summary: "forged", exercises: [] } };
    const c = cleanCycle(raw)!;
    expect(c.review).toBeNull();
    expect(c.built?.basis?.exercises[0].lines).toEqual(["Coaching spec v2"]);
    expect(cleanCycle({})).toBeNull();
    expect(readCycle({ ...raw })!.review?.summary).toBe("forged");
    const s = cleanSession({ started_at: "2026-12-12T10:00:00Z", completed_at: "2026-12-12T10:20:00Z", plan_cycle: raw });
    expect(s?.plan_cycle?.track[0].counted).toBe(5);
    expect(s?.plan_cycle?.review).toBeNull();
  });
});
