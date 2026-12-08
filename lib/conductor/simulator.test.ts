import { describe, expect, it } from "vitest";
import { ReachCheck, REACH_DONE_LINE, REACH_DONE_LOWER_LINE, DOWN_MS } from "@/lib/session/reachCheck";
import { CalibrateGoal, DOWN_FITS_ABOVE } from "./goals/calibrate";
import { COOPERATIVE, simulate, type PatientScript, type SimResult } from "./simulator";

// The whole quick check, played with the real conductor and voice against patients who behave differently.
const START = 50, TARGET = 110;
const goal = () => new CalibrateGoal(new ReachCheck({ side: "right", kind: "forward", start: START, target: TARGET, nowMs: 0, rest: false }));

const started = (r: SimResult, kind: string) => r.events.filter((e) => e.event === "started" && e.kind === kind);
const firstAbove = (r: SimResult, v: number) => r.arm.find((a) => a.v >= v)?.t ?? Infinity;

/** What must hold for every patient: no line is heard at the wrong moment. */
function noLineOutOfStep(r: SimResult) {
  for (const e of started(r, "down")) expect(e.arm, `"slowly down" at ${e.t} ms`).toBeGreaterThanOrEqual(START + DOWN_FITS_ABOVE);
  for (const e of started(r, "hold")) expect(e.arm, `"hold it there" at ${e.t} ms`).toBeGreaterThanOrEqual(START);
  const lifted = firstAbove(r, START);
  for (const k of ["watch", "invite", "remind"]) {
    for (const e of started(r, k)) expect(e.t, `"${k}" heard after the arm went up`).toBeLessThan(lifted);
  }
  for (const e of started(r, "done")) {
    const chosen = r.events.find((x) => x.event === "chosen" && x.kind === "done")!;
    // The thanks once the arm is down (or the check stopped waiting for it, DOWN_MS).
    if (e.arm >= START) expect(e.t - chosen.t).toBeLessThan(DOWN_MS + 7000);
    else expect(e.arm).toBeLessThan(START);
  }
  expect(started(r, "explain").length).toBe(1);
}

const patient = (p: Partial<PatientScript>): PatientScript => ({ ...COOPERATIVE, ...p });

describe("calibration on the conductor (the session simulator)", () => {
  it("a cooperative patient: explain, watch, now you, hold, slowly down, thanks, in that order", () => {
    const r = simulate([goal()], COOPERATIVE);
    expect(r.heard).toEqual(["explain", "watch", "invite", "hold", "down", "done"]);
    noLineOutOfStep(r);
    const thanks = started(r, "done")[0];
    expect(thanks.text).toBe(REACH_DONE_LINE);
    expect(thanks.arm).toBeLessThan(START);
    expect(r.log.some((l) => l.includes("goal calibrate reached: peak 135°, target reached"))).toBe(true);
  });

  it("an eager patient who lifts during the explanation: no 'watch me' or 'now you' once they are up", () => {
    const r = simulate([goal()], patient({ liftOn: { kind: "explain" }, reactMs: 2500 }));
    noLineOutOfStep(r);
    expect(r.heard).toContain("hold");
    expect(r.heard).not.toContain("invite");
    expect(r.heard[r.heard.length - 1]).toBe("done");
  });

  it("a patient who lowers by themselves after a second: never told 'slowly down' with the arm coming down", () => {
    const r = simulate([goal()], patient({ lowerOn: undefined, holdMaxMs: 1000 }));
    noLineOutOfStep(r);
    expect(r.heard).not.toContain("down");
    expect(r.heard[r.heard.length - 1]).toBe("done");
  });

  it("a patient who holds a little longer, then lowers just as 'slowly down' is due", () => {
    for (const holdMaxMs of [2000, 2400, 2700, 3000, 3400]) {
      const r = simulate([goal()], patient({ lowerOn: undefined, holdMaxMs }));
      noLineOutOfStep(r);
      expect(r.heard[r.heard.length - 1]).toBe("done");
    }
  });

  it("a patient who only gets part of the way up hears the gentler thanks", () => {
    const r = simulate([goal()], patient({ peak: 90 }));
    noLineOutOfStep(r);
    expect(started(r, "done")[0].text).toBe(REACH_DONE_LOWER_LINE);
  });

  it("a patient who never lifts: one reminder, then Leena carries on without it", () => {
    const r = simulate([goal()], patient({ liftOn: "never" }));
    noLineOutOfStep(r);
    expect(r.heard).toEqual(["explain", "watch", "invite", "remind", "giveup"]);
    expect(r.log.some((l) => l.includes("skipped (no_lift)"))).toBe(true);
  });

  it("a slow responder, 3 s after 'now you'", () => {
    const r = simulate([goal()], patient({ reactMs: 3000, liftMs: 2500, lowerMs: 2500 }));
    noLineOutOfStep(r);
    expect(r.heard).toEqual(["explain", "watch", "invite", "hold", "down", "done"]);
  });

  it("'slowly down' held up behind another line is dropped once the arm is down, not said late", () => {
    let topAt: number | null = null, injected = false;
    const g = goal();
    const r = simulate([g], patient({ lowerOn: undefined, holdMaxMs: 3200 }), {
      onTick: (t, voice) => {
        if (g.check.stage === "hold" && topAt === null) topAt = t;
        // Something more important takes the voice just as the hold ends (here a 4 s system line).
        if (topAt !== null && !injected && t - topAt >= 1300) {
          injected = true;
          voice.say({ source: "system", text: "A system line that keeps the voice busy for about four seconds." });
        }
      },
    });
    noLineOutOfStep(r);
    expect(r.events.some((e) => e.kind === "down" && e.event === "chosen")).toBe(true);
    expect(r.heard).not.toContain("down");
    // Dropped (no longer fits, or the thanks took its place once the arm was down), never said late.
    expect(r.events.some((e) => e.kind === "down" && e.event === "dropped")).toBe(true);
    expect(r.heard[r.heard.length - 1]).toBe("done");
  });

  it("while a reflex has the floor (the wrong arm), the check waits and then carries on", () => {
    const r = simulate([goal()], COOPERATIVE, { held: (t) => t > 3000 && t < 9000 });
    noLineOutOfStep(r);
    expect(r.heard).toEqual(["explain", "watch", "invite", "hold", "down", "done"]);
    const watch = started(r, "watch")[0];
    expect(watch.t).toBeGreaterThanOrEqual(9000);
  });
});
