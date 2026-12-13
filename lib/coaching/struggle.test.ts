import { describe, it, expect } from "vitest";
import { StruggleWatch, struggleFloor, STALL_MS, BREATHER_MS, STRUGGLE_LINES, type StruggleEvent } from "./struggle";
import { createInitialRepState, updateRepState, dropRepInProgress } from "@/lib/interpreter/repStateMachine";
import { makeForm } from "@/lib/interpreter/formSettings";
import type { ExercisePrescription } from "@/lib/types/exercise";

const rx = (over: Partial<{ struggleOn: boolean; easeFloorPct: number; slug: string; metric: string; start: number; target: number; finish: number; reps: number }> = {}) => ({
  id: over.slug ?? "shoulder_flexion_right", side: "right", name: "Right Arm Raise",
  startThreshold: over.start ?? 38, targetThreshold: over.target ?? 90, finishThreshold: over.finish ?? 33,
  repTarget: over.reps ?? 6, hold: { required: true, durationMs: 2000 },
  target: { metric: over.metric ?? "rightArmElevationDeg", tolerance: 3, targetValue: over.target ?? 90 },
  form: makeForm({ struggleOn: over.struggleOn ?? true, easeFloorPct: over.easeFloorPct ?? 75 }),
}) as unknown as ExercisePrescription;

/** Drive the real rep machine and the watch through (ms, metric) points, 30 frames a second; frozen ms drop the rep. */
function run(p: ExercisePrescription, path: Array<[number, number]>, opts: { frozen?: (t: number) => boolean; t0?: number; rep?: ReturnType<typeof createInitialRepState>; w?: StruggleWatch } = {}) {
  const w = opts.w ?? new StruggleWatch(p);
  let rep = opts.rep ?? createInitialRepState();
  const evs: Array<StruggleEvent & { t: number }> = [];
  const t0 = opts.t0 ?? 0;
  for (let i = 0; i < path.length - 1; i++) {
    const [ta, va] = path[i], [tb, vb] = path[i + 1];
    for (let t = ta; t < tb; t += 33) {
      const v = va + (vb - va) * ((t - ta) / (tb - ta));
      const now = t0 + t;
      rep = updateRepState(rep, v, p, now, true, true, true, null);
      if (opts.frozen?.(now) && rep.phase !== "complete") rep = dropRepInProgress(rep);
      for (const e of w.update(rep, p, v, now)) evs.push({ ...e, t: now });
    }
  }
  return { rep, evs, w };
}

// up to `peak` in 1 s, stuck there `stuckMs`, then down
const stall = (peak: number, stuckMs: number): Array<[number, number]> => [[0, 20], [1000, peak], [1000 + stuckMs, peak], [1000 + stuckMs + 1500, 20], [1000 + stuckMs + 3000, 20]];

describe("StruggleWatch (v0.88.0)", () => {
  it("counts a stalled rep at the patient's limit, above the floor", () => {
    const p = rx();
    const { rep, evs } = run(p, stall(80, STALL_MS + 3000));
    expect(evs[0]).toMatchObject({ kind: "ease", from: 90, to: 77, base: 90, floor: 67.5, n: 1 });
    expect(rep.repCount).toBe(1);
    expect(p.targetThreshold).toBe(77); // kept for the rest of the exercise
  });

  it("a short pause on the way up is not a struggle", () => {
    const p = rx();
    const { rep, evs } = run(p, [[0, 20], [800, 70], [1800, 70], [2600, 100], [5200, 100], [6500, 20], [8000, 20]]);
    expect(evs).toEqual([]);
    expect(rep.repCount).toBe(1);
  });

  it("below the floor: a breather, not a miss", () => {
    const p = rx();
    const { rep, evs } = run(p, stall(66, STALL_MS + 500));
    expect(evs[0]).toMatchObject({ kind: "breather", why: "below_floor" });
    expect(rep.repCount).toBe(0);
    expect(p.targetThreshold).toBe(90);
  });

  it("a half-hearted lift is left to the usual encouragement", () => {
    const p = rx();
    const { evs } = run(p, stall(55, STALL_MS + 500)); // under half way from 38 to 90
    expect(evs).toEqual([]);
  });

  it("does nothing when off (older recordings) or for sit to stand", () => {
    expect(run(rx({ struggleOn: false }), stall(80, STALL_MS + 3000)).evs).toEqual([]);
    expect(run(rx({ slug: "sit_to_stand" }), stall(80, STALL_MS + 3000)).evs).toEqual([]);
    expect(run(rx({ slug: "standing_side_bend_left" }), stall(80, STALL_MS + 3000)).evs).toEqual([]);
  });

  it("at 100% (the clinic never lowers targets) it is always a breather", () => {
    const p = rx({ easeFloorPct: 100 });
    const { evs, rep } = run(p, stall(85, STALL_MS + 3000));
    expect(evs[0]).toMatchObject({ kind: "breather", why: "no_lowering" });
    expect(rep.repCount).toBe(0);
  });

  it("knees measure the floor from a knee bent at 90", () => {
    expect(struggleFloor(170, 110, "rightKneeExtensionDeg", 75)).toBe(150);
    expect(struggleFloor(90, 38, "rightArmElevationDeg", 75)).toBe(67.5);
  });

  it("eases at most twice, then fewer reps, then moves on", () => {
    const p = rx({ reps: 6 });
    let rep = createInitialRepState();
    const w = new StruggleWatch(p);
    const all: StruggleEvent[] = [];
    // each stall is followed by a breather's freeze (as the screen does)
    let t0 = 0;
    for (const peak of [80, 74, 70, 69]) { // each a little lower: tiring
      let breatherFrom: number | null = null;
      const r = run(p, stall(peak, STALL_MS + 3000), {
        t0, rep, w,
        frozen: (t) => breatherFrom !== null && t - breatherFrom < BREATHER_MS,
      });
      for (const e of r.evs) { all.push(e); if (e.kind === "breather") breatherFrom = e.t; }
      rep = r.rep;
      t0 += 20000;
    }
    const kinds = all.map((e) => e.kind);
    expect(kinds.slice(0, 2)).toEqual(["ease", "ease"]);
    expect(kinds).toContain("fewer");
    expect(kinds[kinds.length - 1]).toBe("move_on");
    const fewer = all.find((e) => e.kind === "fewer") as Extract<StruggleEvent, { kind: "fewer" }>;
    expect(fewer).toMatchObject({ from: 6, to: 4 });
  });

  it("every line is free of degrees", () => {
    for (const l of STRUGGLE_LINES) expect(l).not.toMatch(/\d+\s*(°|degree)/);
    expect(new Set(STRUGGLE_LINES).size).toBe(STRUGGLE_LINES.length);
  });
});
