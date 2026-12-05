import { describe, it, expect } from "vitest";
import type { ExerciseRecord, RepRecord } from "@/lib/coaching/sessionLedger";
import { situationsOf, newSituations, HESITATE_MS } from "./situations";
import { check, easeFloor, freshGuard, note, SPEAK_GAP_MS, type ExerciseLimits } from "./guardrails";
import { BrainGate, adaptationLine, REST_AFTER_REP_MS, ASK_GAP_MS } from "./gate";
import { decisionFrom, BRAIN_TOOLS } from "./tools";
import { viewText } from "./view";

const rep = (n: number, ok: boolean, peak: number | null, at: number, reason: string | null = null): RepRecord =>
  ({ n, ok, peak, at, reason: ok ? null : reason, heldMs: ok ? 2000 : null });

const ex = (reps: RepRecord[], over: Partial<ExerciseRecord> = {}): ExerciseRecord => ({
  index: 0, total: 3, name: "Right Arm Raise", slug: "shoulder_flexion_right", side: "right",
  target: 90, holdMs: 2000, repTarget: 8, startedAt: 0, range: null, reps, doneAt: null, ...over,
});

const kinds = (e: ExerciseRecord, now: number, extra = {}) => situationsOf(e, { now, ...extra }).map((s) => s.kind);

describe("situations", () => {
  it("reads tiring from three falling peaks", () => {
    expect(kinds(ex([rep(1, true, 110, 1000), rep(2, true, 100, 5000), rep(3, true, 94, 9000)]), 10000)).toContain("tiring");
    expect(kinds(ex([rep(1, true, 110, 1000), rep(2, true, 108, 5000), rep(3, true, 104, 9000)]), 10000)).not.toContain("tiring");
  });
  it("reads tiring from reps slowing down", () => {
    const r = [rep(1, true, 100, 0), rep(2, true, 100, 4000), rep(3, true, 100, 8000), rep(4, true, 100, 16000)];
    expect(kinds(ex(r), 17000)).toContain("tiring");
  });
  it("reads struggling and a recurring fault", () => {
    const two = [rep(1, true, 100, 0), rep(2, false, 70, 4000, "failed_height"), rep(3, false, 72, 8000, "failed_height")];
    expect(kinds(ex(two), 9000)).toContain("struggling");
    expect(kinds(ex([rep(1, false, 70, 0, "failed_form"), rep(2, false, 70, 4000, "failed_height")]), 5000)).not.toContain("struggling");
    const three = [rep(1, false, 95, 0, "failed_form"), rep(2, true, 100, 4000), rep(3, false, 95, 8000, "failed_form"), rep(4, true, 100, 12000), rep(5, false, 95, 16000, "failed_form")];
    expect(kinds(ex(three), 17000)).toContain("recurring_fault");
  });
  it("reads stopping short of the exercise's best", () => {
    expect(kinds(ex([rep(1, true, 120, 0), rep(2, true, 118, 4000), rep(3, false, 98, 8000, "failed_hold")]), 9000)).toContain("stopped_short");
  });
  it("reads hesitating after being asked, and from the last rep", () => {
    expect(kinds(ex([]), HESITATE_MS + 500, { askedAt: 0 })).toEqual(["hesitating"]);
    expect(kinds(ex([]), HESITATE_MS - 500, { askedAt: 0 })).toEqual([]);
    expect(kinds(ex([rep(1, true, 100, 1000)]), 1000 + HESITATE_MS + 1)).toContain("hesitating");
    expect(kinds(ex([rep(1, true, 100, 1000)]), 1000 + HESITATE_MS + 1, { activeAt: 5000 })).not.toContain("hesitating");
  });
  it("reads doing well only when every rep is well past the target", () => {
    expect(kinds(ex([rep(1, true, 105, 0), rep(2, true, 104, 4000), rep(3, true, 106, 8000)]), 9000)).toContain("doing_well");
    expect(kinds(ex([rep(1, true, 105, 0), rep(2, true, 95, 4000), rep(3, true, 106, 8000)]), 9000)).not.toContain("doing_well");
  });
  it("reads nothing mid-rep or once the exercise is done", () => {
    const e = ex([rep(1, false, 70, 0, "failed_height"), rep(2, false, 70, 4000, "failed_height")]);
    expect(situationsOf(e, { now: 5000, midRep: true })).toEqual([]);
    expect(situationsOf({ ...e, doneAt: 4500 }, { now: 5000 })).toEqual([]);
  });
  it("newSituations reports a situation once, until it ends", () => {
    const seen = new Set<string>();
    const s = [{ kind: "tiring" as const, detail: "a" }];
    expect(newSituations(s, seen)).toHaveLength(1);
    expect(newSituations(s, seen)).toHaveLength(0);
    expect(newSituations([], seen)).toHaveLength(0);
    expect(newSituations(s, seen)).toHaveLength(1);
  });
});

const L: ExerciseLimits = { target: 90, start: 40, repTarget: 8, holdMs: 2000, counted: 3, tried: 5 };

describe("guardrails", () => {
  it("never raises the target, and eases at most a fifth of the way back to the start", () => {
    expect(easeFloor(L)).toEqual({ target: 80, reps: 6, holdMs: 1000 });
    expect(check({ action: { type: "ease", target: 100 } }, L, freshGuard(), 0).decision).toBeNull();
    const clipped = check({ action: { type: "ease", target: 60 }, say: "Let's aim a little lower." }, L, freshGuard(), 0);
    expect(clipped.decision?.action).toEqual({ type: "ease", target: 80 });
    expect(clipped.refused[0]).toMatch(/floor/);
    expect(check({ action: { type: "ease", target: 85 } }, L, freshGuard(), 0).decision?.action).toEqual({ type: "ease", target: 85 });
  });
  it("keeps reps and the hold within their limits", () => {
    expect(check({ action: { type: "ease", reps: 3 } }, L, freshGuard(), 0).decision?.action).toEqual({ type: "ease", reps: 6 });
    expect(check({ action: { type: "ease", reps: 8 } }, L, freshGuard(), 0).decision).toBeNull();
    expect(check({ action: { type: "ease", holdS: 0.2 } }, L, freshGuard(), 0).decision?.action).toEqual({ type: "ease", holdS: 1 });
    expect(easeFloor({ ...L, counted: 7 }).reps).toBe(8);
    expect(check({ action: { type: "ease", reps: 6 } }, { ...L, counted: 7 }, freshGuard(), 0).decision).toBeNull();
  });
  it("eases once per exercise", () => {
    const d = { action: { type: "ease" as const, reps: 7 } };
    const g = note(freshGuard(), d, 0);
    expect(check(d, L, g, 0).decision).toBeNull();
  });
  it("v0.44.6: never rests mid-set, and doesn't say 'take a breather' either (the owner, run A-6F600ED1)", () => {
    const r = { action: { type: "offer_rest" as const, seconds: 15 }, say: "Take a little breather before the last one." };
    const c = check(r, L, freshGuard(), 0);
    expect(c.decision).toBeNull();
    expect(c.refused[0]).toMatch(/no rests mid-set/);
    expect(BRAIN_TOOLS.map((t) => t.name)).not.toContain("offer_rest");
  });
  it("moves on only once half the reps were tried", () => {
    expect(check({ action: { type: "move_on" } }, { ...L, tried: 3 }, freshGuard(), 0).decision).toBeNull();
    expect(check({ action: { type: "move_on" } }, L, freshGuard(), 0).decision?.action.type).toBe("move_on");
  });
  it("never says degrees, and speaks at most every 10 s", () => {
    expect(check({ action: { type: "say" }, say: "Lift to 90 degrees." }, L, freshGuard(), 0).decision).toBeNull();
    const g = { ...freshGuard(), lastSpokeAt: 0 };
    expect(check({ action: { type: "say" }, say: "Nice and steady." }, L, g, 5000).decision).toBeNull();
    expect(check({ action: { type: "say" }, say: "Nice and steady." }, L, g, SPEAK_GAP_MS).decision?.say).toBe("Nice and steady.");
  });
  it("stay quiet says nothing", () => {
    expect(check({ action: { type: "stay_quiet" }, say: "Hi" }, L, freshGuard(), 0).decision).toEqual({ say: null, action: { type: "stay_quiet" }, why: null });
  });
  it("sit to stand has no target to ease", () => {
    const s = { ...L, target: null, start: null };
    expect(check({ action: { type: "ease", target: 80 } }, s, freshGuard(), 0).decision).toBeNull();
  });
});

describe("the gate", () => {
  const struggling = ex([rep(1, true, 100, 0), rep(2, false, 70, 4000, "failed_height"), rep(3, false, 72, 8000, "failed_height")]);
  it("asks once a situation starts, at rest, with nothing said", () => {
    const g = new BrainGate();
    expect(g.look(struggling, { now: 8000 + REST_AFTER_REP_MS - 1, quiet: true })).toBeNull();
    expect(g.look(struggling, { now: 9500, quiet: false })).toBeNull();
    expect(g.look(struggling, { now: 9500, quiet: true })?.map((s) => s.kind)).toContain("struggling");
    expect(g.look(struggling, { now: 9600, quiet: true })).toBeNull(); // in flight
    g.decided(null, L, 9700);
    expect(g.look(struggling, { now: 9800 + ASK_GAP_MS, quiet: true, activeAt: 20000 })).toBeNull(); // still the same situation
  });
  it("starts fresh limits for each exercise and records adaptations", () => {
    const g = new BrainGate();
    g.look(struggling, { now: 9500, quiet: true });
    const { decision } = g.decided({ action: { type: "ease", target: 84 }, say: "Let's aim just a touch lower.", why: "two short reps" }, L, 9600);
    g.done(decision!, { at: "t", exercise: struggling.slug, index: 0, situations: ["struggling"] }, 9600);
    expect(g.guard.eased).toBe(true);
    expect(adaptationLine(g.adaptations[0])).toBe('eased it (target 84) — "Let\'s aim just a touch lower." (struggling)');
    g.look(ex([], { index: 1, slug: "shoulder_flexion_left", startedAt: 20000 }), { now: 21000, quiet: true });
    expect(g.guard.eased).toBe(false);
  });
  it("is silent once the set is done", () => {
    const done = ex([1, 2, 3].map((n) => rep(n, true, 70 + n, n * 4000)), { repTarget: 3 });
    expect(new BrainGate().look(done, { now: 30000, quiet: true })).toBeNull();
  });
});

describe("tools and the view", () => {
  it("turns each tool call into a decision", () => {
    for (const t of BRAIN_TOOLS) expect(decisionFrom(t.name, { say: "x", note: "n", seconds: 20 })).not.toBeNull();
    expect(decisionFrom("ease", { target: 80, hold_seconds: 1.5, say: "Easier now." })).toEqual({ action: { type: "ease", target: 80, reps: null, holdS: 1.5 }, say: "Easier now.", why: null });
    expect(decisionFrom("nope", {})).toBeNull();
  });
  it("tells the brain its limits", () => {
    const t = viewText({ moment: "after_miss", slug: "shoulder_flexion_right", record: "REC", situations: [{ kind: "struggling", detail: "x", reason: "failed_height" }], limits: L, guard: freshGuard(), next: "Left Arm Raise", profile: null });
    expect(t).toContain("target no lower than 80, reps no fewer than 6, hold no shorter than 1.0 s");
    expect(t).toContain("did not lift the arm as high as the target");
    expect(t).toContain("Next exercise: Left Arm Raise");
  });
});
