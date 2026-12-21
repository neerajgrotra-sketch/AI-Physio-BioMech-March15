import { describe, expect, it } from "vitest";
import {
  armMemory, bodyMatches, briefFromMemory, cleanMemory, fallbackRefs, fresh, knownScene, MemoryRecorder, memoryLines, rememberLine,
  roomFrom, stationKey, MEMORY_DAYS,
} from "./setupMemory";
import type { BodyReading } from "@/lib/session/setupWatch";

const AT = "2026-12-10T10:00:00.000Z";
const body = (p: Partial<BodyReading> = {}): BodyReading => ({ torso: 0.25, shoulderW: 0.18, facing: 0.72, posture: "seated", armShare: 0.55, ...p });

function memory() {
  const r = new MemoryRecorder();
  r.station("front", body(), AT);
  r.arm({ side: "right", kind: "forward", station: "front", outcome: "learned", range: 132, rest: 41, plane: 52, elbow: 160, at: AT });
  r.arm({ side: "left", kind: "forward", station: "front", outcome: "standard", range: null, rest: 44, plane: null, elbow: null, at: AT });
  r.look(roomFrom({ room: "living_room", seating: "chair_with_arms", clear_space: "enough", floor: "clear", lighting: "good",
    camera_height: "good", camera_distance: "good", camera_tilt: "level", body_in_view: "upper_body", clothing: "fitted",
    aids_seen: [], others: [], notes: "" }, ["armrests"], AT));
  return r.take(AT)!;
}

describe("the set-up memory (v0.102.0)", () => {
  it("is saved and read back the same, and cleans what it doesn't know", () => {
    const m = memory();
    expect(cleanMemory(JSON.parse(JSON.stringify(m)))).toEqual(m);
    expect(cleanMemory({ at: AT, arms: [{ side: "up", kind: "forward", outcome: "learned", at: AT }] })).toBeNull();
    expect(cleanMemory(null)).toBeNull();
    expect(new MemoryRecorder().take(AT)).toBeNull();
  });

  it("is used for 60 days", () => {
    const m = memory();
    expect(fresh(m, new Date("2026-12-20T00:00:00Z"))).toBe(m);
    expect(fresh(m, new Date(Date.parse(AT) + (MEMORY_DAYS + 1) * 86400000))).toBeNull();
  });

  it("keeps only the arms a check learned", () => {
    const m = memory();
    expect(armMemory(m, "right", "forward")?.range).toBe(132);
    expect(armMemory(m, "left", "forward")).toBeNull();
    expect(armMemory(m, "right", "side")).toBeNull();
  });

  it("a station's second visit shares its memory", () => {
    expect(stationKey("front#2")).toBe("front");
    expect(bodyMatches(memory(), "front#2", body()).ok).toBe(true);
  });

  it("a matching body gets the brief check; a changed one, or an arm not learned, doesn't", () => {
    const m = memory();
    expect(briefFromMemory(m, "right", "forward", "front", body()).ok).toBe(true);
    expect(briefFromMemory(m, "right", "forward", "front", body({ torso: 0.35, shoulderW: 0.25 })).why).toContain("closer");
    expect(briefFromMemory(m, "right", "forward", "front", body({ posture: "standing" })).ok).toBe(false);
    expect(briefFromMemory(m, "left", "forward", "front", body()).ok).toBe(false);
    expect(briefFromMemory(m, "both", "forward", "front", body()).ok).toBe(false);
    expect(briefFromMemory(m, "right", "forward", "side:right", body()).ok).toBe(false);
    expect(briefFromMemory(m, "right", "forward", "front", null).ok).toBe(false);
  });

  it("gives last session's references when today's check learned none, for a matching body only", () => {
    const m = memory();
    expect(fallbackRefs(m, "right", "forward", "front", body())).toMatchObject({ plane: 52, elbow: 160 });
    expect(fallbackRefs(m, "right", "forward", "front", body({ facing: 0.3 }))).toBeNull();
    expect(fallbackRefs(m, "left", "forward", "front", body())).toBeNull();
  });

  it("says how they were set up last time", () => {
    expect(rememberLine(memory())).toBe("Last time you sat in a chair with arms facing the camera. Setting up the same way will make it quicker.");
    const r = new MemoryRecorder();
    r.station("front", body({ posture: "standing" }), AT);
    expect(rememberLine(r.take(AT))).toContain("you stood");
    expect(rememberLine(null)).toBeNull();
    expect(memoryLines(memory()).length).toBeGreaterThan(3);
  });
});

import { SetupWatch } from "@/lib/session/setupWatch";
describe("SetupWatch.latest (v0.102.0)", () => {
  it("keeps the last steady body while placed and calm, before the comparison's rest readings start", () => {
    const w = new SetupWatch();
    for (let t = 0; t <= 1300; t += 100) w.update({ t, present: true, placed: true, atRest: false, calm: true, body: body() });
    expect(w.latest()?.shoulderW).toBeCloseTo(0.18);
    expect(w.remembered()).toBeNull();
    const v = new SetupWatch();
    for (let t = 0; t <= 1300; t += 100) v.update({ t, present: true, placed: true, atRest: false, calm: false, body: body() });
    expect(v.latest()).toBeNull();
  });
});

describe("the set-up check kept for next time (v0.143.0, docs/SESSION_SPEC.md R13)", () => {
  const at = "2026-12-20T10:00:00.000Z";
  it("a pass with nothing left: next time the check at that position is quiet, compared with this body", () => {
    const r = new MemoryRecorder();
    r.station("seated", body(), at);
    r.checked("seated", { passed: true, caveats: [], quiet: false });
    const mem = cleanMemory(JSON.parse(JSON.stringify(r.take(at))));
    expect(knownScene(mem, "seated#2")).toEqual({ body: body(), at });
  });
  it("a check that left something for the physio, or none at all: the full check", () => {
    const r = new MemoryRecorder();
    r.station("seated", body(), at);
    r.station("standing", body({ posture: "standing" }), at);
    r.checked("seated", { passed: false, caveats: ["dark"], quiet: false });
    const mem = r.take(at);
    expect(knownScene(mem, "seated")).toBeNull();
    expect(knownScene(mem, "standing")).toBeNull();
    expect(knownScene(null, "seated")).toBeNull();
  });
  it("older memories without a check still load", () => {
    expect(cleanMemory({ v: 1, at, arms: [], stations: [{ station: "seated", body: body(), at }], room: null })?.stations[0].check).toBeUndefined();
  });
});
