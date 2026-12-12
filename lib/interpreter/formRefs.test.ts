import { describe, expect, it } from "vitest";
import { planeLimitFor, abductionInFront } from "@/lib/interpreter/movementInterpreter";
import { bentBelow } from "@/lib/biomechanics/world3d";
import {
  BENT_FLOOR, DEFAULT_FORM, FORWARD_SHIFT_MAX, MAX_PLANE_DEG_FLEXION, STRAIGHT_ELBOW_DEG,
  cleanLines, formOf, linesWords, makeForm, repLines,
} from "@/lib/interpreter/formSettings";

const refs = (right: number | null, left: number | null) => ({ right, left });

describe("each arm's form references from the range check (v0.16.2)", () => {
  it("no range check: the plain limits", () => {
    expect(planeLimitFor("right")).toBe(MAX_PLANE_DEG_FLEXION);
    expect(bentBelow("left")).toBe(STRAIGHT_ELBOW_DEG);
  });
  it("forward reading high today: the sideways limit moves up, never by more than the cap", () => {
    expect(planeLimitFor("right", makeForm({ forwardRef: refs(61, null) }))).toBe(MAX_PLANE_DEG_FLEXION + 21);
    expect(planeLimitFor("right", makeForm({ forwardRef: refs(120, null) }))).toBe(MAX_PLANE_DEG_FLEXION + FORWARD_SHIFT_MAX);
    // reads more forward than usual: no tighter than the allowance
    expect(planeLimitFor("left", makeForm({ forwardRef: refs(null, 28) }))).toBe(MAX_PLANE_DEG_FLEXION);
  });
  it("straight arm reading low today: bent is judged under it, but a hanging forearm still fails", () => {
    expect(bentBelow("left", makeForm({ straightRef: refs(null, 143.6) }))).toBeCloseTo(118.6, 1);
    expect(bentBelow("left", makeForm({ straightRef: refs(null, 120) }))).toBe(BENT_FLOOR);
    expect(bentBelow("right", makeForm({ straightRef: refs(170, null) }))).toBe(STRAIGHT_ELBOW_DEG);
  });

  it("abduction (v0.17.0): drifting in front, judged against the arm's own sideways reading", () => {
    expect(abductionInFront("right", 30)).toBe(true);   // no range check: under 45
    expect(abductionInFront("right", 80)).toBe(false);
    const f = makeForm({ sideRef: refs(null, 70) });     // sideways reads 70 today
    expect(abductionInFront("left", 35, f)).toBe(false); // within 40 of it
    expect(abductionInFront("left", 25, f)).toBe(true);
    expect(abductionInFront("left", null, f)).toBe(null);
  });
});

describe("each exercise's own settings (v0.77.0)", () => {
  it("are kept apart: one exercise's references never reach another", () => {
    const a = { form: makeForm({ forwardRef: refs(61, null) }) };
    const b = { form: makeForm({}) };
    expect(planeLimitFor("right", formOf(a))).toBe(MAX_PLANE_DEG_FLEXION + 21);
    expect(planeLimitFor("right", formOf(b))).toBe(MAX_PLANE_DEG_FLEXION);
    expect(formOf(null)).toBe(DEFAULT_FORM);
  });
  it("are clamped and filled", () => {
    const f = makeForm({ maxPlaneDeg: 200, holdSlipMs: 5 });
    expect(f.maxPlaneDeg).toBe(90);
    expect(f.holdSlipMs).toBe(100);
    expect(f.forwardRef).toEqual(refs(null, null));
  });
});

describe("what a rep was judged against (v0.77.0)", () => {
  const rx = {
    side: "right", startThreshold: 38.04, targetThreshold: 90, finishThreshold: 33.3,
    hold: { required: true, durationMs: 2000 }, target: { metric: "rightArmElevationDeg" },
    form: makeForm({ maxPlaneDeg: 75, forwardRef: refs(55, null), straightRef: refs(150, null) }),
  };
  it("keeps the lines and the arm's form limits", () => {
    const l = repLines(rx);
    expect(l).toMatchObject({ start: 38, target: 90, finish: 33.3, holdMs: 2000, sideways: { right: 90 }, bent: { right: 125 }, slipMs: 1000 });
    expect(linesWords(l)).toBe("start 38° · target 90° · finish 33° · hold 2 s · sideways ≤ 90° · elbow bent < 125°");
  });
  it("knees: only the lines", () => {
    const l = repLines({ ...rx, side: "left", hold: { required: false, durationMs: 0 }, target: { metric: "leftKneeExtensionDeg" } });
    expect(l).toEqual({ start: 38, target: 90, finish: 33.3, holdMs: null });
  });
  it("both arms: each arm's limit", () => {
    const l = repLines({ ...rx, side: "both", target: { metric: "bilateralArmElevationDeg" } });
    expect(linesWords(l)).toContain("sideways R ≤ 90°, L ≤ 75°");
  });
  it("saved lines are checked", () => {
    expect(cleanLines({ start: "x", target: 1, finish: 1 })).toBeNull();
    expect(cleanLines({ start: 1, target: 2, finish: 3, holdMs: null, sideways: { right: 80, middle: 3 }, evil: "<script>" }))
      .toEqual({ start: 1, target: 2, finish: 3, holdMs: null, sideways: { right: 80 } });
  });
});

describe("how low Leena may take a target (v0.78.0)", () => {
  it("the side bends follow the clinic's floor; 100% never lowers", async () => {
    const { easedTarget } = await import("@/lib/exercises/sideBendFlow");
    expect(easedTarget(20, 20, 7, 14)).toBe(17);            // the default 75%: half way toward the peak
    expect(easedTarget(20, 20, 7, 14, 0.9)).toBe(18);       // held at 90% of the target
    expect(easedTarget(20, 20, 7, 14, 1)).toBeNull();       // the clinic doesn't allow lowering
  });
  it("the AI's ease is clipped at the floor, and refused at 100%", async () => {
    const { check, easeFloor, freshGuard } = await import("@/lib/brain/guardrails");
    const L = { target: 90, start: 40, repTarget: 8, holdMs: 2000, counted: 3, tried: 5 };
    expect(easeFloor({ ...L, floorPct: 75 }).target).toBe(80);   // a fifth of the way back is above 75%
    expect(easeFloor({ ...L, floorPct: 95 }).target).toBe(86);   // 95% of 90 (85.5) is the tighter limit
    const off = check({ action: { type: "ease", target: 85 } }, { ...L, floorPct: 100 }, freshGuard(), 0);
    expect(off.decision).toBeNull();
    expect(off.refused.join(" ")).toMatch(/doesn't let Leena lower/);
    // reps and the hold can still be eased with targets locked
    expect(check({ action: { type: "ease", reps: 6 } }, { ...L, floorPct: 100 }, freshGuard(), 0).decision?.action).toEqual({ type: "ease", reps: 6 });
  });
  it("makeForm keeps it between 50% and 100%", () => {
    expect(makeForm({ easeFloorPct: 120 }).easeFloorPct).toBe(100);
    expect(makeForm({}).easeFloorPct).toBe(75);
  });
});
