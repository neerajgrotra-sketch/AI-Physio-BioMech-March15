import { describe, it, expect } from "vitest";
import { existsSync } from "node:fs";
import { StallWatch, STALL_MS, stallLine, type HoldReason } from "./stallWatch";
import { loadRecording } from "@/lib/testing/loadRecording";
import { decodeFrames } from "@/lib/testing/recording";
import { replay } from "@/lib/testing/replay";
import { makeForm } from "@/lib/interpreter/formSettings";

/** Frames every 33 ms for `ms`, with these holds, trying or not. */
function run(w: StallWatch, t0: number, ms: number, holds: HoldReason[], trying: boolean, others = 0) {
  const ev = [];
  let t = t0;
  for (; t < t0 + ms; t += 33) ev.push(...w.update(t, holds, trying, others));
  return { t, ev };
}

describe("v0.125.0 the stall watchdog", () => {
  it("run A-C6F01AAD: the person check holding a lone patient who keeps trying is let go after STALL_MS", () => {
    const w = new StallWatch();
    const a = run(w, 0, STALL_MS - 1000, ["people"], true);
    expect(a.ev).toEqual([]);
    expect(w.released("people")).toBe(false);
    const b = run(w, a.t, 2000, ["people"], true);
    expect(b.ev.map((e) => [e.reason, e.action])).toEqual([["people", "released"]]);
    expect(w.released("people")).toBe(true);
    expect(stallLine(b.ev[0])).toMatch(/not sure who the patient is: let go/);
  });

  it("time not trying (resting, listening) never counts", () => {
    const w = new StallWatch();
    expect(run(w, 0, 60000, ["people", "restFirst"], false).ev).toEqual([]);
  });

  it("with someone else in view the person check is never let go, and comes back when someone appears", () => {
    const w = new StallWatch();
    const a = run(w, 0, 30000, ["people"], true, 1);
    expect(w.released("people")).toBe(false);
    expect(a.ev).toEqual([]);
    const w2 = new StallWatch();
    const b = run(w2, 0, 20000, ["people"], true);
    expect(w2.released("people")).toBe(true);
    w2.update(b.t, ["people"], true, 1);
    expect(w2.released("people")).toBe(false);
  });

  it("needed holds are never let go, and while one is on nothing is judged (a standing knee reads straight)", () => {
    const w = new StallWatch();
    expect(run(w, 0, 60000, ["safety", "placement", "standing", "calibration"], true).ev).toEqual([]);
    expect(run(w, 60000, 60000, ["placement", "people", "restFirst"], true).ev).toEqual([]);
    for (const r of ["safety", "placement", "standing", "people", "restFirst"] as HoldReason[]) expect(w.released(r)).toBe(false);
    expect(w.totals().placement).toBeGreaterThan(119000);
  });

  it("starting from rest and the set-up check are let go; trying spread out over more than the window doesn't add up", () => {
    const w = new StallWatch();
    run(w, 0, STALL_MS + 1000, ["restFirst", "setup"], true);
    expect(w.released("restFirst")).toBe(true);
    expect(w.released("setup")).toBe(true);
    const w2 = new StallWatch();
    let t = 0;
    for (let k = 0; k < 6; k++) { t = run(w2, t, 4000, ["restFirst"], true).t; t = run(w2, t, 30000, ["restFirst"], false).t; }
    expect(w2.released("restFirst")).toBe(false);
  });

  it("totals per hold, cleared for the next exercise", () => {
    const w = new StallWatch();
    run(w, 0, 3000, ["calibration"], false);
    expect(w.totals().calibration).toBeGreaterThan(2800);
    w.reset();
    expect(w.totals()).toEqual({});
  });
});

describe("v0.125.0 the stall watchdog over run A-C6F01AAD's knee", () => {
  const file = "lib/testing/recordings/A-C6F01AAD-8-knee_extension_right.json.gz";
  it.runIf(existsSync(file))("the freeze, read as the person check (as the log says it was), is let go and the knee is judged again", () => {
    const rec = loadRecording(file);
    const d = decodeFrames(rec);
    const p = { ...rec.prescription, form: makeForm(rec.settings) };
    const opts = { positioned: (i: number) => d[i].positioned, repHold: (i: number) => d[i].repHold, world3d: (i: number) => d[i].world3d };
    const before = replay(p, d.map((x) => x.frame), { ...opts, frozen: (i) => d[i].frozen });
    expect(before.events).toEqual([]);
    const after = replay(p, d.map((x) => x.frame), { ...opts, frozen: () => false, people: (i) => d[i].frozen });
    expect(after.stalls.some((s) => s.reason === "people" && s.action === "released")).toBe(true);
    expect(after.events.length).toBeGreaterThan(3);
  }, 60000);
});
