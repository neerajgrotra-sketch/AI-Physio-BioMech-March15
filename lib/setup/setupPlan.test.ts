import { describe, expect, it } from "vitest";
import { buildPrescription } from "@/lib/sessions/buildSessionPrescription";
import type { ExercisePrescription } from "@/lib/types/exercise";
import { distanceWords, makeSetupPlan, metresFor, seatFor, setupPlanLines, stationsOf } from "./setupPlan";
import { MemoryRecorder, roomFrom } from "./setupMemory";

const rx = (slug: string, name: string, station: string, setup: Record<string, unknown> = {}): ExercisePrescription => {
  const p = buildPrescription(slug, name, 6, 2000, {}, 50, 110, 110, null, null, setup)!;
  p.station = station;
  return p;
};
const AT = "2026-12-10T10:00:00.000Z";

describe("the set-up plan (v0.103.0, docs/LEENA.md M2)", () => {
  it("groups the session by position in the order it is done", () => {
    const st = stationsOf([
      rx("shoulder_flexion_right", "Right Arm Raise", "front", { cameraPosition: "front" }),
      rx("shoulder_abduction_right", "Right Arm Out", "front"),
      rx("knee_extension_right", "Right Leg Straighten", "side:right"),
    ]);
    expect(st.map((s) => s.id)).toEqual(["front", "side:right"]);
    expect(st[0].exercises).toEqual(["Right Arm Raise", "Right Arm Out"]);
    expect(st[1].setup.view).toBe("side");
  });

  it("says where to sit, which way to face and how far back", () => {
    const p = makeSetupPlan({
      stations: stationsOf([rx("shoulder_flexion_right", "Right Arm Raise", "front", { cameraPosition: "front", patientPosition: "seated" })]),
      mobility: { aids: ["chair_arms"] }, memory: null, standOffer: null,
    });
    expect(p.seat).toBe("in a steady chair with arms");
    expect(p.stations[0].line).toMatch(/^Sit in a steady chair with arms facing the screen, about [\d.]+ metres? \(about \d+ feet\) back, so I can see/);
    expect(p.card.steps[0]).toBe(p.stations[0].line);
    expect(p.say).not.toContain("so I can see");
    expect(p.remembered).toBe(false);
  });

  it("a patient who can't stand is always seated; a wheelchair is named", () => {
    const p = makeSetupPlan({
      stations: stationsOf([rx("shoulder_flexion_right", "Right Arm Raise", "front", { cameraPosition: "front", patientPosition: "standing" })]),
      mobility: { sitting: "wheelchair", standing: "cannot" }, memory: null, standOffer: null,
    });
    expect(p.stations[0].posture).toBe("seated");
    expect(p.stations[0].line).toContain("in your wheelchair");
  });

  it("side on names the side, and a second position is announced", () => {
    const p = makeSetupPlan({
      stations: stationsOf([
        rx("knee_extension_left", "Left Leg Straighten", "side:left"),
        rx("shoulder_abduction_left", "Left Arm Out", "front"),
      ]),
      mobility: {}, memory: null, standOffer: null,
    });
    expect(p.stations[0].line).toContain("with your left side toward the screen");
    expect(p.card.steps.some((s) => s.includes("change position once"))).toBe(true);
  });

  it("uses the memory: the room's fixes, last time's posture, and says it is remembered", () => {
    const r = new MemoryRecorder();
    r.station("front", { torso: 0.25, shoulderW: 0.18, facing: 0.7, posture: "seated", armShare: 0.5 }, AT);
    r.look(roomFrom({ room: "office", seating: "office_chair_wheels", clear_space: "enough", floor: "clear", lighting: "backlit",
      camera_height: "good", camera_distance: "good", camera_tilt: "level", body_in_view: "upper_body", clothing: "fitted",
      aids_seen: [], others: [], notes: "" }, [], AT));
    const mem = r.take(AT)!;
    const p = makeSetupPlan({
      stations: stationsOf([rx("shoulder_abduction_right", "Right Arm Out", "front")]),
      mobility: {}, memory: mem, standOffer: null,
    });
    expect(p.remembered).toBe(true);
    expect(p.stations[0].lastPosture).toBe("seated");
    expect(p.room.length).toBe(2);
    expect(p.room[0]).toContain("roll or swivel");
    expect(p.say).toContain("Last time, your chair could roll");
    expect(setupPlanLines(p).join("\n")).toContain("last time seated");
  });

  it("offers standing in words only, and names aids", () => {
    const p = makeSetupPlan({
      stations: stationsOf([rx("shoulder_flexion_right", "Right Arm Raise", "front", { cameraPosition: "front" })]),
      mobility: { aids: ["walker", "caregiver"], standing: "with_support" }, memory: null, standOffer: "soft",
    });
    expect(p.support.join(" ")).toContain("walker");
    expect(p.support.join(" ")).toContain("someone is helping you");
    expect(p.support.join(" ")).toContain("Either is fine");
  });

  it("distances stay in a sensible range, further for the whole body", () => {
    expect(metresFor("upper_body", "seated", false)).toBeGreaterThanOrEqual(1);
    expect(metresFor("full_body", "standing", false)).toBeGreaterThan(metresFor("torso_and_hips", "seated", false));
    expect(metresFor("full_body", "standing", true)).toBeLessThanOrEqual(3.5);
  });

  it("the seat comes from the profile, then the last look", () => {
    expect(seatFor({}, null)).toBe("on a steady chair without wheels");
    const r = new MemoryRecorder();
    r.look(roomFrom({ room: "living_room", seating: "sofa", clear_space: "enough", floor: "clear", lighting: "good",
      camera_height: "good", camera_distance: "good", camera_tilt: "level", body_in_view: "upper_body", clothing: "fitted",
      aids_seen: [], others: [], notes: "" }, [], AT));
    expect(seatFor({}, r.take(AT))).toContain("firm chair");
  });
});

describe("v0.104.1 (run A-22AEC991)", () => {
  it("the spoken set-up already offers sitting or standing: the opening doesn't offer it again", () => {
    const st = stationsOf([rx("shoulder_flexion_left", "Left Arm Raise", "front", { cameraPosition: "front" })]);
    const offer = makeSetupPlan({ stations: st, mobility: {}, memory: null, standOffer: "soft" });
    expect(offer.say).toMatch(/or stand/);
    // v0.104.3 (run A-84145236): explained as a choice, with why, not "Sit … or stand …" as an order.
    expect(offer.say).toMatch(/^The exercise you're about to do can be done sitting or standing, and your profile says either is fine for you/);
    expect(offer.say).toContain("If you sit, use a steady chair without wheels.");
    expect(offer.say).toMatch(/Face the screen, about [\d.]+ metres? \(about \d+ feet\) back\./);
    expect(offer.offersStanding).toBe(true);
    expect(makeSetupPlan({ stations: st, mobility: {}, memory: null, standOffer: null }).offersStanding).toBe(false);
    expect(makeSetupPlan({ stations: st, mobility: { standing: "cannot" }, memory: null, standOffer: "soft" }).offersStanding).toBe(false);
  });
});

describe("v0.140.0: distances the browser voice says in one go (run A-C6F01AAD)", () => {
  it("halves in words, no decimal point", () => {
    expect(distanceWords(2.5)).toBe("2 and a half metres (about 8 feet)");
    expect(distanceWords(1.5)).toBe("1 and a half metres (about 5 feet)");
    expect(distanceWords(2)).toBe("2 metres (about 7 feet)");
    expect(distanceWords(1)).toBe("1 metre (about 3 feet)");
  });
});
