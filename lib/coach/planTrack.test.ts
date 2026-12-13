import { describe, it, expect } from "vitest";
import { PlanTracker, cleanTracks, FOLLOW_MS } from "@/lib/coach/planTrack";
import { cleanPlan } from "@/lib/coach/exercisePlan";
import { STARTER_SPECS } from "@/lib/coach/starterSpecs";
import { viewText } from "@/lib/brain/view";

const spec = STARTER_SPECS.shoulder_flexion;
const bentCue = spec.faults.find((f) => f.id === "bent_elbow")!.cues[0];
const plan = cleanPlan({ aim: "Keep that arm straight today", focus: [{ faultId: "bent_elbow", cue: "Keep your elbow long." }, { faultId: "out_to_side", cue: "Bring it in front of you." }],
  ease: ["demonstrate", "hold", "reps", "target"], success: "Straight-armed lifts.", why: "x" }, spec)!;

function tracker() {
  const t = new PlanTracker();
  t.start(0, "shoulder_flexion_right", "Right Arm Raise", plan, spec, 1000);
  return t;
}

describe("plan tracker (C3)", () => {
  it("counts a fault seen, cued with the plan's cue, then fixed on the next rep", () => {
    const t = tracker();
    t.rep({ ok: false, reason: "failed_straight_arm", at: 2000 });
    expect(t.current!.verdict).toBe("working");
    t.said("Keep your elbow long.", "coach", 2500);
    t.rep({ ok: true, reason: null, at: 5000 });
    const f = t.current!.focus[0];
    expect(f).toMatchObject({ seen: 1, cued: 1, planCue: 1, fixed: 1 });
    expect(t.current!.verdict).toBe("on_track");
    expect(t.current!.events.map((e) => e.kind)).toEqual(["start", "seen", "assess", "cue", "fixed", "assess"]);
  });

  it("takes a spec cue, and a correction right after a faulty rep, as cues", () => {
    const t = tracker();
    t.rep({ ok: false, reason: "failed_straight_arm", at: 2000 });
    t.said(`Lovely. ${bentCue}`, "ai", 9000);
    expect(t.current!.focus[0].cued).toBe(1);
    t.rep({ ok: false, reason: "failed_straight_arm", at: 10000 });
    t.said("Try straightening it more.", "correction", 10000 + FOLLOW_MS - 1);
    expect(t.current!.focus[0].cued).toBe(2);
    t.said("Nice.", "guide", 10500);
    expect(t.current!.focus[0].cued).toBe(2);
  });

  it("takes a correction said during the lift as the cue for the fault that attempt then shows (run A-25DE63B1)", () => {
    const t = tracker();
    t.rep({ ok: true, reason: null, at: 2000 });
    t.said("That's out to the side. Lower your arm, and lift it forward, in front of you.", "correction", 9000);
    expect(t.current!.focus[1].cued).toBe(0); // not tied yet: the attempt hasn't been judged
    t.rep({ ok: false, reason: "failed_form", at: 9500 });
    expect(t.current!.focus[1]).toMatchObject({ seen: 1, cued: 1 });
    expect(t.current!.events.some((e) => e.kind === "cue" && /a correction/.test(e.text))).toBe(true);
    t.rep({ ok: true, reason: null, at: 14000 });
    expect(t.current!.focus[1]).toMatchObject({ fixed: 1, tried: 1, fixed2: 1 });
    // A correction during a clean attempt ties to nothing.
    t.said("That's out to the side.", "correction", 15000);
    t.rep({ ok: true, reason: null, at: 16000 });
    expect(t.current!.focus[1].cued).toBe(1);
  });

  it("is off track when the first fault stays after two cues, or after three misses in a row", () => {
    const t = tracker();
    for (let i = 0; i < 3; i++) {
      t.rep({ ok: false, reason: "failed_straight_arm", at: 2000 + i * 3000 });
      t.said("Keep your elbow long.", "coach", 2100 + i * 3000);
    }
    expect(t.current!.verdict).toBe("off_track");
    expect(t.current!.why).toMatch(/still there after 2 cues|misses in a row/);
  });

  it("counts a cue as working when the fault is gone within two reps (the scoreboard, C5)", () => {
    const t = tracker();
    t.rep({ ok: false, reason: "failed_straight_arm", at: 2000 });
    t.said("Keep your elbow long.", "coach", 2100);
    t.rep({ ok: false, reason: "failed_straight_arm", at: 5000 });
    t.rep({ ok: true, reason: null, at: 8000 });
    expect(t.current!.focus[0]).toMatchObject({ tried: 1, fixed2: 1, fixed: 0 });
    t.said("Keep your elbow long.", "coach", 8100);
    t.rep({ ok: false, reason: "failed_straight_arm", at: 11000 });
    t.rep({ ok: false, reason: "failed_straight_arm", at: 14000 });
    t.rep({ ok: true, reason: null, at: 17000 });
    expect(t.current!.focus[0]).toMatchObject({ tried: 2, fixed2: 1 });
    t.said("Keep your elbow long.", "coach", 17100);
    t.finish(18000);
    expect(t.record()[0].focus[0].tried).toBe(2); // a cue with no rep after it isn't counted
  });

  it("notes eases against the plan's order", () => {
    const t = tracker();
    t.adapt({ type: "ease", holdS: 1 }, 3000);
    t.adapt({ type: "demonstrate_again" }, 4000);
    expect(t.current!.eases.map((e) => [e.step, e.asPlanned])).toEqual([["hold", false], ["demonstrate", true]]);
  });

  it("gives the brain the plan and how it is going, and keeps a record", () => {
    const t = tracker();
    t.rep({ ok: false, reason: "failed_form", at: 2000 });
    const lines = t.brainLines();
    expect(lines.join("\n")).toMatch(/Correct in the plan's order: 1. bent elbow/i);
    expect(lines.join("\n")).toMatch(/next step: show the movement again|next step/);
    const v = viewText({ moment: "after_miss", slug: "shoulder_flexion_right", record: "R", situations: [], next: null, profile: null,
      limits: { target: 100, start: 40, repTarget: 5, holdMs: 2000, counted: 0, tried: 1 }, guard: { eased: false, demos: 0 } as any, plan: lines });
    expect(v).toMatch(/TODAY'S PLAN AND HOW IT IS GOING/);
    t.finish(6000, "moved_on");
    t.rep({ ok: true, reason: null, at: 7000 });
    const rec = t.record();
    expect(rec).toHaveLength(1);
    expect(rec[0].reps).toBe(1);
    expect(rec[0].ended).toBe("moved_on");
    expect(cleanTracks(JSON.parse(JSON.stringify(rec)))).toEqual(rec);
    expect(cleanTracks("x")).toBeNull();
  });

  it("without a plan the tracker is silent", () => {
    const t = new PlanTracker();
    t.rep({ ok: false, reason: "failed_form", at: 1 });
    t.said("Keep your elbow long.", "coach", 2);
    expect(t.brainLines()).toEqual([]);
    expect(t.record()).toEqual([]);
  });
});
