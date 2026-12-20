import { describe, it, expect } from "vitest";
import { StruggleWatch, tuneOf, STALL_MS, BREATHER_MS, MAX_EASES, FEWER_AFTER, MAX_FEWER, MOVE_ON_AFTER, type StruggleEvent } from "./struggle";
import { createInitialRepState, updateRepState } from "@/lib/interpreter/repStateMachine";
import { makeForm, settingsOf, type FormSettings } from "@/lib/interpreter/formSettings";
import { COACH_DEFAULTS, resolveCoachSettings } from "@/lib/coach/coachSettings";
import { FORM_KEYS, VOICE_ONLY } from "@/lib/testing/previewKeys";
import type { ExercisePrescription } from "@/lib/types/exercise";

// v0.133.0: the struggle numbers are Coach Lab settings, carried in each exercise's form settings.
const rx = (form: Partial<FormSettings>, reps = 6) => ({
  id: "shoulder_flexion_right", side: "right", name: "Right Arm Raise",
  startThreshold: 38, targetThreshold: 90, finishThreshold: 33, repTarget: reps, hold: { required: true, durationMs: 2000 },
  target: { metric: "rightArmElevationDeg", tolerance: 3, targetValue: 90 },
  form: makeForm({ struggleOn: true, easeFloorPct: 75, ...form }),
}) as unknown as ExercisePrescription;

function run(p: ExercisePrescription, path: Array<[number, number]>, w = new StruggleWatch(p), rep = createInitialRepState(), t0 = 0) {
  const evs: StruggleEvent[] = [];
  for (let i = 0; i < path.length - 1; i++) {
    const [ta, va] = path[i], [tb, vb] = path[i + 1];
    for (let t = ta; t < tb; t += 33) {
      const v = va + (vb - va) * ((t - ta) / (tb - ta));
      rep = updateRepState(rep, v, p, t0 + t, true, true, true, null);
      evs.push(...w.update(rep, p, v, t0 + t));
    }
  }
  return { evs, rep, w };
}
const stall = (peak: number, stuckMs: number): Array<[number, number]> => [[0, 20], [1000, peak], [1000 + stuckMs, peak], [1000 + stuckMs + 1500, 20], [1000 + stuckMs + 3000, 20]];

describe("struggle settings (v0.133.0)", () => {
  it("the Coach Lab defaults are today's numbers, and unset form settings fall back to them", () => {
    expect(COACH_DEFAULTS).toMatchObject({ struggleStallSeconds: STALL_MS / 1000, struggleMaxEases: MAX_EASES, struggleBreatherSeconds: BREATHER_MS / 1000,
      struggleFewerAfter: FEWER_AFTER, struggleMaxFewer: MAX_FEWER, struggleMoveOnAfter: MOVE_ON_AFTER });
    expect(tuneOf(rx({}))).toEqual({ stallMs: STALL_MS, maxEases: MAX_EASES, breatherMs: BREATHER_MS, fewerAfter: FEWER_AFTER, maxFewer: MAX_FEWER, moveOnAfter: MOVE_ON_AFTER });
  });

  it("a longer stall time waits longer before it is a struggle", () => {
    expect(run(rx({}), stall(80, 3000)).evs[0]?.kind).toBe("ease");
    expect(run(rx({ struggleStallMs: 6000 }), stall(80, 3000)).evs).toEqual([]);
  });

  it("no counting at their limit: a breather instead", () => {
    const { evs, rep } = run(rx({ struggleMaxEases: 0 }), stall(80, 5000));
    expect(evs[0]).toMatchObject({ kind: "breather", why: "eased_enough" });
    expect(rep.repCount).toBe(0);
  });

  it("fewer reps sooner and by more, as set", () => {
    const p = rx({ struggleMaxEases: 0, struggleFewerAfter: 1, struggleMaxFewer: 3, struggleMoveOnAfter: 8 });
    const { evs } = run(p, stall(80, 5000));
    expect(evs.map((e) => e.kind)).toEqual(["breather", "fewer"]);
    expect(evs[1]).toMatchObject({ from: 6, to: 3 });
    expect(p.repTarget).toBe(3);
  });

  it("no fewer reps when set to 0", () => {
    const p = rx({ struggleMaxEases: 0, struggleFewerAfter: 1, struggleMaxFewer: 0 });
    expect(run(p, stall(80, 5000)).evs.map((e) => e.kind)).toEqual(["breather"]);
    expect(p.repTarget).toBe(6);
  });

  it("form settings clamp and travel with recordings", () => {
    const f = makeForm({ struggleStallMs: 500, struggleMaxEases: 9.4, breatherMs: 12000 });
    expect(f).toMatchObject({ struggleStallMs: 2000, struggleMaxEases: 5, breatherMs: 12000 });
    expect(settingsOf(f)).toMatchObject({ struggleStallMs: 2000, struggleMaxEases: 5, breatherMs: 12000 });
    expect("struggleFewerAfter" in settingsOf(makeForm({}))).toBe(false);
  });

  it("the Coach Lab keeps move-on no sooner than fewer reps, and the preview can replay every one", () => {
    expect(resolveCoachSettings({ struggleFewerAfter: 5, struggleMoveOnAfter: 3 }).struggleMoveOnAfter).toBe(5);
    for (const k of ["struggleStallSeconds", "struggleMaxEases", "struggleFewerAfter", "struggleMaxFewer", "struggleMoveOnAfter"] as const)
      expect(FORM_KEYS[k]).toBeTypeOf("function");
    expect(FORM_KEYS.struggleStallSeconds!(4)).toEqual({ struggleStallMs: 4000 });
    expect(VOICE_ONLY).toContain("struggleBreatherSeconds"); // the replay doesn't pause for a breather
  });
});
