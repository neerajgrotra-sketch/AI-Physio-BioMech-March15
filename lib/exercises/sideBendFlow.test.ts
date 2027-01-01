import { describe, expect, it } from "vitest";
import { buildPrescription } from "@/lib/sessions/buildSessionPrescription";
import { frameFromPixels, sideBendFront } from "@/lib/testing/poses";
import { hold, ramp, replay, timeline } from "@/lib/testing/replay";
import { MISSES_TO_SWITCH, moveOnLine, easedTarget, easeLine, isAlternating, isSideBend, switchLine, FLOOR, MAX_EASES } from "@/lib/exercises/sideBendFlow";

// As the templates: rom_norm 25, rom_acceptable_min 15 (start 6.75), hold 5 s.
const sb = (slug: string, reps = 4) => {
  const p = buildPrescription(slug, slug, reps, 5000, {}, 0, 25, 15, null, null);
  if (!p) throw new Error(slug);
  return p;
};
const frames = (segs: Array<[number, (u: number) => number]>) =>
  timeline(segs).map(({ t, v }) => frameFromPixels(sideBendFront(v), 1280, 720, { timestamp: t }));
// One lean (positive = to the left, negative = to the right) held `ms`, then back to the middle.
const lean = (deg: number, ms = 5600): Array<[number, (u: number) => number]> => [
  [1000, ramp(0, deg)], [ms, hold(deg)], [1000, ramp(deg, 0)], [1200, hold(0)],
];
const still: Array<[number, (u: number) => number]> = [[1500, hold(0)]];

describe("side bend helpers", () => {
  it("knows the side bends", () => {
    expect(isSideBend("standing_side_bend_left")).toBe(true);
    expect(isSideBend("standing_side_bend_alternating")).toBe(true);
    expect(isSideBend("shoulder_flexion_right")).toBe(false);
    expect(isAlternating("standing_side_bend_alternating")).toBe(true);
  });

  it("eases half way toward a near miss, never below 75% of the physio's target", () => {
    expect(easedTarget(15, 15, 6.75, 12)).toBe(13.5);
    expect(easedTarget(13.5, 15, 6.75, 8)).toBeNull();      // under half way: encourage, don't ease
    expect(easedTarget(12, 15, 6.75, 11)).toBe(11.5);
    expect(easedTarget(11.5, 15, 6.75, 11)).toBeNull();     // at the floor (11.25) the step is too small
    expect(easedTarget(15, 15, 6.75, 10.9)).toBe(13);
    expect(easedTarget(15, 15, 6.75, 16)).toBeNull();       // reached it: nothing to ease
  });

  it("words: encouraging, no degrees", () => {
    expect(easeLine("left", 1)).toMatch(/a little bit more to your left/);
    expect(easeLine("right", 2)).toMatch(/bend a little bit more to your right/);
    expect(switchLine("right")).toBe("Now lean to your right.");
    for (const l of [easeLine("left", 1), easeLine("left", 2)]) expect(l).not.toMatch(/\d|degree/);
  });
});

describe("alternating side bend", () => {
  it("builds as a side bend starting on the left", () => {
    const p = sb("standing_side_bend_alternating", 6);
    expect(p.id).toBe("standing_side_bend_alternating");
    expect(p.side).toBe("left");
    expect(p.target.metric).toBe("sideBendLeftDeg");
    expect(p.repTarget).toBe(6);
  });

  it("left, then right, then left: each counts, and it switches once back in the middle", () => {
    const r = replay(sb("standing_side_bend_alternating", 3), frames([...still, ...lean(22), ...lean(-22), ...lean(22)]));
    expect(r.events.filter((e) => e.kind === "fail")).toEqual([]);
    expect(r.repCount).toBe(3);
    expect(r.bends.filter((b) => b.kind === "switch").map((b) => (b as { to: string }).to)).toEqual(["right", "left"]);
  });

  it("leaning to the same side twice doesn't count the second time (that's the wrong way now)", () => {
    const r = replay(sb("standing_side_bend_alternating", 3), frames([...still, ...lean(22), ...lean(22)]));
    expect(r.repCount).toBe(1);
    expect(r.prescription.side).toBe("right");
    expect(r.events.filter((e) => e.kind === "fail")).toEqual([]); // leaning the wrong way is never a counted attempt
  });

  // v0.162.1 (run A-38ECBED2): a miss is tried again on the same side, as Leena's correction asks.
  it("a miss is tried again on the same side; the side switches after the counted rep", () => {
    const r = replay(sb("standing_side_bend_alternating", 3), frames([...still, ...lean(22, 1500), ...lean(22), ...lean(-22)]));
    expect(r.events.map((e) => e.kind === "fail" ? e.reason : e.kind).filter((k) => k !== "hold")).toEqual(["failed_hold", "rep", "rep"]);
    expect(r.repCount).toBe(2);
    expect(r.bends.filter((b) => b.kind === "retry" || b.kind === "switch").map((b) => b.kind === "retry" ? `retry ${b.side}` : `switch ${(b as { to: string }).to}`))
      .toEqual(["retry left", "switch right", "switch left"]);
  });

  it(`after ${MISSES_TO_SWITCH} misses in a row on one side it moves on to the other, and says so`, () => {
    const r = replay(sb("standing_side_bend_alternating", 3), frames([...still, ...lean(22, 1500), ...lean(22, 1500), ...lean(-22)]));
    expect(r.events.map((e) => e.kind === "fail" ? e.reason : e.kind).filter((k) => k !== "hold")).toEqual(["failed_hold", "failed_hold", "rep"]);
    expect(r.repCount).toBe(1);
    expect(r.bends.find((b) => b.kind === "switch")).toMatchObject({ to: "right", afterMisses: 2 });
    expect(moveOnLine("right")).toBe("Let's leave that side for now. Now lean to your right.");
  });

  it("each side keeps its own eased target", () => {
    // Left falls short (12 of 15, up 2 s and down: too quick for the live ease): left eases to 13.5 and is tried again,
    // 14 counts. Right reaches 22: right stays at 15.
    const r = replay(sb("standing_side_bend_alternating", 4), frames([...still, ...lean(12, 2000), ...lean(14), ...lean(-22)]));
    const eases = r.bends.filter((b) => b.kind === "ease");
    expect(eases).toHaveLength(1);
    expect(eases[0]).toMatchObject({ side: "left", from: 15, to: 13.5 });
    expect(r.repCount).toBe(2); // the left at 14 against its eased 13.5, then the right at its own 15
  });
});

describe("forgiving target on one-side bends", () => {
  it("two near misses ease the target, then a lean a little short of the physio's target counts", () => {
    const r = replay(sb("standing_side_bend_left"), frames([...still, ...lean(12, 2000), ...lean(12, 2000), ...lean(13)]));
    const eases = r.bends.filter((b) => b.kind === "ease");
    expect(eases.map((e) => (e as { to: number }).to)).toEqual([13.5, 12.8]);
    expect(r.repCount).toBe(1);
  });

  // v0.169.0 (Test 005: held 13-14.4 of 15 for 20 s, then missed): a lean held short is eased while it is held.
  it("a lean held steady short of the target eases to just under it there and then, and counts", () => {
    const r = replay(sb("standing_side_bend_left"), frames([...still, ...lean(13, 9000)]));
    const eases = r.bends.filter((b) => b.kind === "ease");
    expect(eases).toHaveLength(1);
    expect(eases[0]).toMatchObject({ side: "left", from: 15, to: 12.5, live: true });
    expect(r.events.filter((e) => e.kind === "fail")).toEqual([]);
    expect(r.repCount).toBe(1);
  });
  it("never eases live below the floor: a lean held at 10 of 15 isn't counted", () => {
    const r = replay(sb("standing_side_bend_left"), frames([...still, ...lean(10, 9000)]));
    expect(r.repCount).toBe(0);
  });

  it("at most two eases per side, and never below 75%", () => {
    const r = replay(sb("standing_side_bend_left"), frames([...still, ...lean(11.4), ...lean(11.4), ...lean(11.4), ...lean(11.4)]));
    const eases = r.bends.filter((b) => b.kind === "ease");
    expect(eases.length).toBeLessThanOrEqual(MAX_EASES);
    for (const e of eases) expect((e as { to: number }).to).toBeGreaterThanOrEqual(FLOOR * 15);
  });

  it("a half-hearted lean doesn't ease anything", () => {
    const r = replay(sb("standing_side_bend_left"), frames([...still, ...lean(10.5)]));
    expect(r.events.find((e) => e.kind === "fail")?.reason).toBe("failed_height");
    expect(r.bends).toEqual([]);
  });

  it("the other way never counts and never eases", () => {
    const r = replay(sb("standing_side_bend_right"), frames([...still, ...lean(22), ...lean(22)]));
    expect(r.repCount).toBe(0);
    expect(r.bends).toEqual([]);
  });
});
