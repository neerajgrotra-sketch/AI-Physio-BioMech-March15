import { describe, it, expect } from "vitest";
import { planSession, planItemFor, planLines, remapRests, type PlanItem } from "./sessionPlan";
import { buildPrescription } from "@/lib/sessions/buildSessionPrescription";
import { positionSetupFor } from "@/lib/positioning/positionCoach";

const SLUGS = [
  "shoulder_flexion_right", "shoulder_flexion_left", "shoulder_flexion_bilateral",
  "shoulder_abduction_right", "shoulder_abduction_left", "shoulder_abduction_bilateral",
  "standing_side_bend_left", "standing_side_bend_right",
  "sit_to_stand", "knee_extension_right", "knee_extension_left", "knee_extension_bilateral",
];
const item = (slug: string, camera: string | null = "front") => planItemFor(slug, slug, camera);
const names = (items: PlanItem[], order: number[]) => order.map((i) => items[i].slug);

// The owner's protocol (run A-E3B09505): arms out, arms forward, legs, sit to stand, side bends.
const OWNER = [
  "shoulder_abduction_left", "shoulder_abduction_right", "shoulder_abduction_bilateral",
  "shoulder_flexion_right", "shoulder_flexion_left", "shoulder_flexion_bilateral",
  "knee_extension_right", "knee_extension_left", "knee_extension_bilateral",
  "sit_to_stand", "standing_side_bend_left", "standing_side_bend_right",
].map((s) => item(s));

describe("planItemFor", () => {
  it("agrees with the positioning coach on view and side for every exercise and camera choice", () => {
    for (const slug of SLUGS) for (const camera of ["front", "side", "either", null]) {
      const p = buildPrescription(slug, slug, 3, 2000, {}, null, null, null, null, null, { cameraPosition: camera, patientPosition: "seated" });
      expect(p, slug).not.toBeNull();
      const s = positionSetupFor(p!);
      const it = planItemFor(slug, slug, camera);
      expect([slug, camera, it.view], `${slug} ${camera}`).toEqual([slug, camera, s.view]);
      if (s.view === "side") expect([slug, it.side]).toEqual([slug, s.side]);
    }
  });
});

describe("planSession", () => {
  it("groups the owner's protocol into facing the camera, then the right side, then the left side", () => {
    const plan = planSession(OWNER);
    expect(plan.stations.map((s) => s.id)).toEqual(["front", "side:right", "side:left"]);
    expect(plan.turns).toBe(2);
    expect(plan.reordered).toBe(true);
    expect(names(OWNER, plan.order)).toEqual([
      "shoulder_abduction_left", "shoulder_abduction_right", "shoulder_abduction_bilateral",
      "shoulder_flexion_right", "shoulder_flexion_left", "shoulder_flexion_bilateral",
      "standing_side_bend_left", "standing_side_bend_right",
      "knee_extension_right",
      // Both knees and sit to stand work with either side to the camera: they stay with the left knee, no turn.
      "knee_extension_left", "knee_extension_bilateral", "sit_to_stand",
    ]);
  });

  it("keeps the physio's order when asked, counting each change of position", () => {
    const plan = planSession(OWNER, { keepOrder: true });
    expect(plan.order).toEqual(OWNER.map((_, i) => i));
    expect(plan.reordered).toBe(false);
    expect(plan.stations.map((s) => s.id)).toEqual(["front", "side:right", "side:left", "front#2"]);
    expect(plan.turns).toBe(3);
  });

  it("a session already in one position stays as it is", () => {
    const items = ["shoulder_flexion_right", "shoulder_flexion_left", "shoulder_abduction_bilateral"].map((s) => item(s));
    const plan = planSession(items);
    expect(plan.order).toEqual([0, 1, 2]);
    expect(plan.turns).toBe(0);
    expect(planLines(plan, items)[0]).toBe("One position for the whole session.");
  });

  it("forward raises side on go with the side-on station of their side", () => {
    const items = [item("shoulder_flexion_right", null), item("shoulder_abduction_right"), item("knee_extension_right")];
    const plan = planSession(items);
    expect(plan.stations.map((s) => s.id)).toEqual(["side:right", "front"]);
    expect(names(items, plan.order)).toEqual(["shoulder_flexion_right", "knee_extension_right", "shoulder_abduction_right"]);
  });

  it("sit to stand alone is its own side-on station", () => {
    const plan = planSession([item("shoulder_abduction_left"), item("sit_to_stand")]);
    expect(plan.stations.map((s) => s.id)).toEqual(["front", "side"]);
  });

  it("can't stand: sit to stand is left out and side bends are done seated", () => {
    const plan = planSession(OWNER, { mobility: { standing: "cannot" } });
    expect(plan.order).not.toContain(9);
    expect(plan.stationOf[9]).toBeNull();
    expect(plan.conflicts.map((c) => c.slug)).toEqual(["sit_to_stand"]);
    expect(plan.notes.join(" ")).toContain("sitting tall");
    const lines = planLines(plan, OWNER).join("\n");
    expect(lines).toContain("left out");
  });

  it("the plan in words", () => {
    const lines = planLines(planSession(OWNER), OWNER);
    expect(lines[0]).toBe("3 positions, 2 changes of position.");
    expect(lines[1]).toMatch(/^1\. Facing the camera: shoulder_abduction_left/);
    expect(lines[2]).toBe("2. Side on, right side to the camera: knee_extension_right.");
    expect(lines.some((l) => l.startsWith("Grouped by position"))).toBe(true);
  });
});

describe("remapRests", () => {
  it("moves a rest with the exercise it follows, and drops one that would come last", () => {
    // Order: 0, 2, 1. A rest after 0 stays after position 0; a rest after 1 (now last) is dropped; after 2 -> 1.
    expect(remapRests([{ afterIndex: 0, restMs: 30000 }, { afterIndex: 1, restMs: 20000 }, { afterIndex: 2, restMs: 10000 }], [0, 2, 1]))
      .toEqual([{ afterIndex: 0, restMs: 30000 }, { afterIndex: 1, restMs: 10000 }]);
  });
  it("leaves out a rest after an exercise that was left out", () => {
    expect(remapRests([{ afterIndex: 1, restMs: 5000 }], [0, 2])).toEqual([]);
  });
});

describe("placement within a station", () => {
  it("arms out then arms forward keep one placement; a new station places again", async () => {
    const { planSetup, setupFamily } = await import("@/lib/positioning/positionCoach");
    const slugs = ["shoulder_abduction_left", "shoulder_flexion_right", "knee_extension_right"];
    const ps = slugs.map((s) => buildPrescription(s, s, 3, 2000, {}, null, null, null, null, null, { cameraPosition: "front", patientPosition: "seated" })!);
    const plan = planSession(ps.map((p) => { const s = positionSetupFor(p); return { slug: p.id, name: p.name, view: s.view, side: s.side }; }));
    ps.forEach((p, i) => { p.station = plan.stationOf[i] ?? undefined; });
    const fam = (i: number) => {
      const peers = ps.filter((q) => q.station === ps[i].station).map(positionSetupFor);
      return setupFamily({ ...planSetup(positionSetupFor(ps[i]), peers), station: ps[i].station });
    };
    expect(fam(0)).toBe(fam(1));
    expect(fam(2)).not.toBe(fam(1));
    // Room above for both arm movements is planned in the facing station; nothing about the legs or standing up.
    const room = planSetup(positionSetupFor(ps[0]), ps.slice(0, 2).map(positionSetupFor)).room;
    expect(room).toEqual(["arm_up_forward"]);
  });

  it("v0.55.1 (run A-80B599BE): within a station the view and side don't place again", async () => {
    const { planSetup, setupFamily } = await import("@/lib/positioning/positionCoach");
    const slugs = ["shoulder_abduction_left", "shoulder_flexion_right", "standing_side_bend_right", "knee_extension_left", "knee_extension_bilateral", "sit_to_stand"];
    const ps = slugs.map((s) => buildPrescription(s, s, 3, 2000, {}, null, null, null, null, null, { cameraPosition: "either", patientPosition: "seated" })!);
    const plan = planSession(ps.map((p) => { const s = positionSetupFor(p); return { slug: p.id, name: p.name, view: s.view, side: s.side }; }));
    ps.forEach((p, i) => { p.station = plan.stationOf[i] ?? undefined; });
    const fam = (i: number) => {
      const peers = ps.filter((q) => q.station === ps[i].station).map(positionSetupFor);
      return setupFamily({ ...planSetup(positionSetupFor(ps[i]), peers), station: ps[i].station });
    };
    // That run placed again for arms forward (view "either" after "front"), the side bends, both legs and sit to stand.
    expect(new Set([fam(0), fam(1), fam(2)]).size).toBe(1);
    expect(new Set([fam(3), fam(4), fam(5)]).size).toBe(1);
    expect(fam(3)).not.toBe(fam(0));
  });
});

describe("changing position (v0.55.0)", () => {
  it("says where to turn, once, when the station changes", async () => {
    const { changeLine, changesPosition, CHANGE_LINES } = await import("./sessionPlan");
    expect(changeLine("side:right")).toBe("That's everything in this position. For the next exercises, please turn so your right side faces the camera. I'll guide you.");
    expect(changeLine("front#2")).toMatch(/turn to face the camera/);
    expect(CHANGE_LINES).toHaveLength(4);
    expect(changesPosition("front", "front")).toBe(false);
    expect(changesPosition("front", "side:right")).toBe(true);
    expect(changesPosition("front", "front#2")).toBe(true);
    expect(changesPosition(undefined, "front")).toBe(false); // captures and older sessions have no stations
  });
});
