// docs/GRADED_REPS.md step 2: graded reps and the live target (lib/coaching/grade.ts), driven through the real rep
// machine, and checked over every saved recording.
import { describe, it, expect } from "vitest";
import { existsSync, readdirSync } from "node:fs";
import { GradeWatch, GRADE_DEFAULTS, makeGradeTune, gradeFromCoach, gradeApplies, type GradeEvent, type GradeTune } from "./grade";
import { StruggleWatch } from "./struggle";
import { createInitialRepState, updateRepState } from "@/lib/interpreter/repStateMachine";
import { makeForm, settingsOf } from "@/lib/interpreter/formSettings";
import { COACH_DEFAULTS } from "@/lib/coach/coachSettings";
import { loadRecording } from "@/lib/testing/loadRecording";
import { replayRecording } from "@/lib/testing/replay";
import type { ExercisePrescription } from "@/lib/types/exercise";

// An arm raise: rest 0 (hanging), start 38, goal 100, hold 2 s. The floor (60%) is 60°.
const rx = (grade: Partial<GradeTune> | null = {}, o: { reps?: number; hold?: number; struggle?: boolean } = {}) => ({
  id: "shoulder_flexion_right", side: "right", name: "Right Arm Raise",
  startThreshold: 38, targetThreshold: 100, finishThreshold: 33,
  repTarget: o.reps ?? 10, hold: { required: true, durationMs: o.hold ?? 2000 },
  target: { metric: "rightArmElevationDeg", tolerance: 3, targetValue: 100 },
  form: makeForm({ struggleOn: o.struggle ?? false, ...(grade ? { gradeOn: true, grade: { ...GRADE_DEFAULTS, ...grade } } : {}) }),
}) as unknown as ExercisePrescription;

/** One try: up to `peak` in 1 s, held `holdMs`, down in 1 s, a second at rest. */
const lift = (peak: number, holdMs = 2600): Array<[number, number]> => [[0, 15], [1000, peak], [1000 + holdMs, peak], [2000 + holdMs, 15], [3000 + holdMs, 15]];

/** Drives the rep machine, the struggle rule (when on) and the grade watch through tries, 30 frames a second. */
function run(p: ExercisePrescription, tries: Array<Array<[number, number]>>) {
  const w = new GradeWatch(p), sw = new StruggleWatch(p);
  let rep = createInitialRepState(), t0 = 0;
  const evs: Array<GradeEvent & { t: number }> = [];
  const targets: number[] = [];
  for (const path of tries) {
    targets.push(p.targetThreshold);
    for (let i = 0; i < path.length - 1; i++) {
      const [ta, va] = path[i], [tb, vb] = path[i + 1];
      for (let t = ta; t < tb; t += 33) {
        const v = va + (vb - va) * ((t - ta) / (tb - ta)), now = t0 + t;
        rep = updateRepState(rep, v, p, now, true, true, true, null);
        const g = w.update(rep, p, v, now);
        rep = g.rep;
        for (const e of g.events) evs.push({ ...e, t: now });
        sw.update(rep, p, v, now);
      }
    }
    t0 += path[path.length - 1][0] + 33;
  }
  const graded = evs.filter((e) => e.kind === "graded") as Array<Extract<GradeEvent, { kind: "graded" }> & { t: number }>;
  return { rep, evs, graded, grades: graded.map((g) => g.grade), targets, w };
}

describe("graded reps (v0.166.0)", () => {
  it("off: today's pass or fail, nothing changes", () => {
    const p = rx(null);
    const r = run(p, [lift(80), lift(80), lift(80)]);
    expect(r.evs).toEqual([]);
    expect(r.rep.repCount).toBe(0);
    expect(p.targetThreshold).toBe(100);
  });

  it("grades each try: full at the goal, partial above the floor (counted), not yet under it", () => {
    const p = rx({ dropAfter: 5 });
    const r = run(p, [lift(105), lift(80), lift(55)]);
    expect(r.grades).toEqual(["full", "partial", "not_yet"]);
    expect(r.graded[1]).toMatchObject({ converted: true, counted: true, pct: 80, near: true });
    expect(r.graded[2]).toMatchObject({ converted: false, counted: false });
    expect(r.rep.repCount).toBe(2);
  });

  it("partial reps not counting: graded, recorded, not counted", () => {
    const r = run(rx({ partialCounts: false, dropAfter: 5 }), [lift(80), lift(80)]);
    expect(r.grades).toEqual(["partial", "partial"]);
    expect(r.rep.repCount).toBe(0);
  });

  it("a hold let go: partial above the hold's floor, not yet under it", () => {
    const r = run(rx({ dropAfter: 5 }), [lift(105, 1300), lift(105, 400)]);
    expect(r.grades).toEqual(["partial", "not_yet"]);
    expect(r.graded[0].reason).toBe("failed_hold");
    expect(r.rep.repCount).toBe(1);
  });

  it("v0.167.1: a short try counts only if held near its own peak for the hold's floor (Test 001's flick)", () => {
    const flick: Array<[number, number]> = [[0, 15], [300, 85], [600, 15], [1600, 15]];
    const r = run(rx({ dropAfter: 5 }), [lift(80, 1500), lift(80, 600), flick]);
    expect(r.grades).toEqual(["partial", "not_yet", "not_yet"]);
    expect(r.graded.map((g) => g.reason)).toEqual(["failed_height", "failed_height", "failed_height"]);
    expect(r.graded[0].heldMs).toBeGreaterThanOrEqual(1200);
    expect(r.graded[1].heldMs).toBeLessThan(1200);
    expect(r.rep.repCount).toBe(1);
  });

  it("v0.167.1: a first rep far past the goal doesn't make later full reps look tired (Test 001's arm raise)", () => {
    const p = rx();
    const r = run(p, [lift(139), lift(85), lift(78), lift(104), lift(128), lift(100)]);
    expect(r.evs.some((e) => e.kind === "lower")).toBe(true);
    expect(r.evs.some((e) => e.kind === "raise" && e.what === "height")).toBe(true);
    expect(r.targets[r.targets.length - 1]).toBe(100);
  });

  it("the owner's example: short twice, the target drops to just under them; past it, it rises; never past the goal", () => {
    const p = rx();
    const r = run(p, [lift(80), lift(82), lift(81), lift(92), lift(93), lift(103)]);
    // Two short of 100: down to 80 - 3 = 77, applied once back at rest; the third try is judged against 77 and counts.
    expect(r.evs.find((e) => e.kind === "lower")).toMatchObject({ what: "height", from: 100, to: 77, floor: 60 });
    expect(r.targets.slice(0, 4)).toEqual([100, 100, 77, 77]);
    expect(r.grades.slice(0, 3)).toEqual(["partial", "partial", "partial"]);
    // Held 92, past 77 by more than 5% of the range: up to 92 - 3 = 89.
    expect(r.evs.find((e) => e.kind === "raise")).toMatchObject({ what: "height", from: 77, to: 89, why: "beat" });
    expect(r.targets[4]).toBe(89);
    // The goal again: full, and the target back at the goal, never above it.
    expect(r.grades[5]).toBe("full");
    expect(p.targetThreshold).toBe(100);
    expect(r.rep.repCount).toBe(6);
  });

  it("a rep is judged against the target it started with: a change waits until it is over", () => {
    const p = rx();
    const r = run(p, [lift(80), lift(80)]);
    const low = r.evs.find((e) => e.kind === "lower")!;
    const judged = r.graded[1];
    expect(low.t).toBe(judged.t);       // decided as the second try was judged…
    expect(judged.target).toBe(100);    // …which was judged against the old target
    expect(p.targetThreshold).toBe(77); // and applied once back at rest
  });

  it("never drops under the floor", () => {
    const p = rx();
    run(p, [lift(62), lift(61), lift(64), lift(63)]);
    expect(p.targetThreshold).toBe(60);
  });

  it("steady at a lowered target: steps up, but never above what they've held", () => {
    const p = rx({ raiseByPct: 25 });
    run(p, [lift(80), lift(80), lift(85), lift(85)]);
    // 77 after two short; held 85 twice (not 25% past): a step of 10% of the 23 left is 2.3, to 79.3 (under 85 - 3).
    expect(p.targetThreshold).toBe(79.3);
  });

  it("the hold drops after short holds and rises again when held", () => {
    const p = rx({ dropAfter: 2, raiseAfter: 2 });
    const r = run(p, [lift(105, 1300), lift(105, 1300), lift(105, 2600), lift(105, 2600)]);
    const low = r.evs.find((e) => e.kind === "lower" && e.what === "hold")!;
    expect(low).toMatchObject({ from: 2000, floor: 1200 });
    expect(r.evs.some((e) => e.kind === "raise" && e.what === "hold")).toBe(true);
    expect(r.rep.repCount).toBe(4);
  });

  it("not raised while the reps are shrinking (tiring)", () => {
    const p = rx({ raiseByPct: 5 });
    // Short twice (77), then 95, then a run of smaller ones past the target: no raise once they shrink.
    const r = run(p, [lift(80), lift(80), lift(97), lift(84), lift(84), lift(84)]);
    const raises = r.evs.filter((e) => e.kind === "raise");
    expect(raises.length).toBe(1);
  });

  it("says when a lift goes past a lowered target mid-rep", () => {
    const r = run(rx(), [lift(80), lift(80), lift(95)]);
    expect(r.evs.filter((e) => e.kind === "beyond")).toHaveLength(1);
  });

  it("the last rep counted as partial ends the exercise", () => {
    const r = run(rx({ dropAfter: 5 }, { reps: 2 }), [lift(80), lift(80), lift(80)]);
    expect(r.rep.repCount).toBe(2);
    expect(r.rep.phase).toBe("complete");
  });

  it("with the struggle rule on: a stall above the floor lowers the live target mid-lift (no limit of two)", () => {
    const p = rx({}, { struggle: true });
    const stall = (peak: number): Array<[number, number]> => [[0, 15], [1000, peak], [7000, peak], [8000, 15], [9000, 15]];
    const r = run(p, [stall(80), stall(80), stall(80)]);
    expect(r.rep.repCount).toBe(3);
  });

  it("settings: clamped, carried by the exercise and kept in recordings", () => {
    expect(makeGradeTune({ floorPct: 10, dropAfter: 9, partialCounts: false })).toMatchObject({ floorPct: 30, dropAfter: 5, partialCounts: false });
    const g = gradeFromCoach(COACH_DEFAULTS);
    expect(g).toEqual(GRADE_DEFAULTS);
    const form = makeForm({ gradeOn: true, grade: g });
    expect(settingsOf(form)).toMatchObject({ gradeOn: true, grade: GRADE_DEFAULTS });
    expect(settingsOf(makeForm({}))).not.toHaveProperty("gradeOn");
    expect(gradeApplies("knee_extension_left")).toBe(true);
    expect(gradeApplies("standing_side_bend_right")).toBe(true);    // v0.171.0
    expect(gradeApplies("shoulder_flexion_alternating")).toBe(true);
    expect(gradeApplies("sit_to_stand")).toBe(true);
  });
});

// Every saved recording (not committed; pulled with scripts/pull-recordings.mjs), as it ran and with grading on.
const dir = "lib/testing/recordings";
const recs = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".json.gz")) : [];
describe.skipIf(!recs.length)("graded reps over the saved recordings", () => {
  it("count at least as many reps overall, with partial reps counted and the live target moving both ways", () => {
    let off = 0, on = 0, partial = 0, lowered = 0, raised = 0, worse = 0;
    for (const f of recs) {
      const rec = loadRecording(`${dir}/${f}`);
      if (!gradeApplies(rec.slug)) continue;
      const a = replayRecording(rec);
      const b = replayRecording({ ...rec, settings: { ...rec.settings, gradeOn: true, grade: { ...GRADE_DEFAULTS } } } as typeof rec);
      const reps = (r: typeof a) => r.events.filter((e) => e.kind === "rep").length;
      off += reps(a); on += reps(b);
      if (reps(b) < reps(a)) worse += 1;
      const g = b.grades as GradeEvent[];
      partial += g.filter((e) => e.kind === "graded" && e.converted).length;
      lowered += g.filter((e) => e.kind === "lower").length;
      raised += g.filter((e) => e.kind === "raise").length;
    }
    console.log(`graded reps: ${off} -> ${on} reps, ${partial} partial counted, live target lowered ${lowered}, raised ${raised}, ${worse} recordings with fewer`);
    expect(on).toBeGreaterThan(off);
    expect(partial).toBeGreaterThan(0);
    expect(lowered).toBeGreaterThan(0);
    expect(raised).toBeGreaterThan(0);
    expect(worse).toBeLessThanOrEqual(2);
  }, 300000);
});

// v0.167.1, the owner's Test 001 (not committed): the arm resting bent on the lap (elbow about 70°, past the 40° start
// line) counted a curl at 18 s without moving; the patient's first real curl came at 76 s.
const test001 = `${dir}/A-7A5054F8-2-elbow_flexion_right.json.gz`;
describe.skipIf(!existsSync(test001))("Test 001's curl", () => {
  it("an arm resting bent on the lap, or flicked and dropped back, isn't a rep", () => {
    const rec = loadRecording(test001);
    const r = replayRecording(rec);
    const t0 = rec.frames[0][0];
    const reps = r.events.filter((e) => e.kind === "rep").map((e) => (e.t - t0) / 1000);
    expect(reps[0]).toBeGreaterThan(75);
    expect(reps.length).toBe(4);
  });
});

// v0.171.0: side bends, Sit to Stand and the alternating exercises are graded too, as their movement files say.
describe("graded reps on the exercises with their own flow (v0.171.0)", () => {
  // A one-side bend: 0 upright, start 5, goal 15 (the flow's target), hold 2 s. Floor 60%: 9.
  const bend = (slug = "standing_side_bend_left") => ({
    ...rx(), id: slug, side: "left", name: "Side Bend", startThreshold: 5, targetThreshold: 15, finishThreshold: 3,
    target: { metric: "sideBendLeftDeg", tolerance: 1, targetValue: 15 },
  }) as unknown as ExercisePrescription;
  const bendLift = (peak: number, holdMs = 2600): Array<[number, number]> => [[0, 1], [1000, peak], [1000 + holdMs, peak], [2000 + holdMs, 1], [3000 + holdMs, 1]];

  it("every exercise with a movement file is graded", () => {
    for (const s of ["standing_side_bend_left", "standing_side_bend_alternating", "sit_to_stand", "shoulder_flexion_alternating"]) expect(gradeApplies(s), s).toBe(true);
  });
  it("a side bend short of its target is graded and counted partial, but grading never moves the target (the flow does)", () => {
    const p = bend();
    const r = run(p, [bendLift(12), bendLift(12), bendLift(12)]);
    expect(r.grades).toEqual(["partial", "partial", "partial"]);
    expect(r.rep.repCount).toBe(3);
    expect(r.evs.filter((e) => e.kind === "lower" || e.kind === "raise")).toEqual([]);
    expect(p.targetThreshold).toBe(15);
  });
  it("Sit to Stand: graded from the seat (95), and a half stand is partial but never counted", async () => {
    const { flowOwnsTarget, partialMayCount, gradeZero } = await import("./grade");
    expect(partialMayCount("sit_to_stand")).toBe(false);
    expect(gradeZero("sit_to_stand", "kneeToHipExtensionScore")).toBe(95);
    expect(flowOwnsTarget("sit_to_stand")).toBe(false);
    expect(flowOwnsTarget("standing_side_bend_right")).toBe(true);
    expect(flowOwnsTarget("shoulder_flexion_alternating")).toBe(true);
    expect(flowOwnsTarget("shoulder_flexion_right")).toBe(false);
    expect(partialMayCount("standing_side_bend_left")).toBe(true);
  });
});
