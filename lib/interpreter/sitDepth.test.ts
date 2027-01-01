// v0.168.0 (Test 004): Sit to Stand counts a rep only back on the chair, and a dip while standing is called out.
import { describe, expect, it } from "vitest";
import { existsSync } from "fs";
import { sitsDown, SIT_SHARE } from "./sitDepth";
import { RepCoach, SIT_DOWN_LINE } from "@/lib/coaching/repCoach";
import { loadRecording } from "@/lib/testing/loadRecording";
import { replayRecording } from "@/lib/testing/replay";

describe("sitsDown", () => {
  it("needs the tracker's seated flag and, once both heights are known, the hips most of the way to the seat", () => {
    const lv = { seatHipY: 0.72, standHipY: 0.58 };
    expect(sitsDown(true, 0.71, lv)).toBe(true);
    expect(sitsDown(true, 0.65, lv)).toBe(false);          // Test 004's dip at 30 s: half way
    expect(sitsDown(false, 0.72, lv)).toBe(false);
    expect(sitsDown(true, 0.6, {})).toBe(true);            // heights not yet seen: the flag alone
    expect(SIT_SHARE).toBe(0.75);
  });
});

describe("the sit-down call", () => {
  const input = (t: number, phase: string, metric: number) => ({ nowMs: t, phase, metric, target: 170, repCount: 1, repTarget: 4,
    elbowBent: null, wrongPlane: null, side: "both" as const, movement: "stand" as const });
  it("is said when the patient dips and stands again without sitting, not on the way down to sit", () => {
    const c = new RepCoach(); const said: string[] = [];
    for (const [t, m] of [[0, 170], [500, 150], [1000, 130], [1500, 150], [2000, 165]] as const) { const l = c.update(input(t, "lowering", m)); if (l) said.push(l); }
    expect(said).toContain(SIT_DOWN_LINE);
    const d = new RepCoach(); const heard: string[] = [];
    for (const [t, m] of [[0, 170], [500, 140], [1000, 110]] as const) { const l = d.update(input(t, "lowering", m)); if (l) heard.push(l); }
    const l = d.update(input(1500, "lifting", 100)); if (l) heard.push(l);
    expect(heard).not.toContain(SIT_DOWN_LINE);
  });
});

const REC = "lib/testing/recordings";
const RUNS: Array<[string, number]> = [
  ["A-EFF2B059-6-sit_to_stand.json.gz", 0],   // Test 004: stood once, then three dips; never sat back down
  ["A-38ECBED2-8-sit_to_stand.json.gz", 0],   // half sits: knees to 128-139 (seated read 99-109), hips half way
  ["A-80B599BE-11-sit_to_stand.json.gz", 6],  // six real sits
  ["A-AF4BADA2-12-sit_to_stand.json.gz", 5],  // five real sits after a first dip
];
describe("on the owner's runs", () => {
  for (const [f, reps] of RUNS) {
    it.skipIf(!existsSync(`${REC}/${f}`))(`${f}: ${reps} reps`, () => {
      expect(replayRecording(loadRecording(`${REC}/${f}`)).repCount).toBe(reps);
    }, 30000);
  }
});
