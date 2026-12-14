import { describe, it, expect } from "vitest";
import { ResumeGate, RESUME_MAX_MS } from "./resumeGate";

describe("ResumeGate", () => {
  it("placed again: says the line and holds the reps until it has been said", () => {
    const g = new ResumeGate();
    expect(g.update(0, "reposition", true, false)).toEqual({ hold: false, say: false });
    expect(g.update(100, null, true, false)).toEqual({ hold: true, say: true });
    expect(g.update(200, null, true, true).hold).toBe(true);
    expect(g.update(2500, null, true, true).hold).toBe(true);
    expect(g.update(2600, null, true, false)).toEqual({ hold: false, say: false, opened: "said" });
    expect(g.update(2700, null, true, false).hold).toBe(false);
  });
  it("opens after the limit even if the line never ends", () => {
    const g = new ResumeGate();
    g.update(0, "reposition", true, false); g.update(10, null, true, true);
    expect(g.update(10 + RESUME_MAX_MS, null, true, true).opened).toBe("time");
  });
  it("not after a scan or being away, and not when the first placement opens the reps", () => {
    const g = new ResumeGate();
    g.update(0, "scan", true, false);
    expect(g.update(100, null, true, false).say).toBe(false);
    g.update(200, "away", true, false);
    expect(g.update(300, null, true, false).say).toBe(false);
  });
  it("moving out of place again while it holds starts over", () => {
    const g = new ResumeGate();
    g.update(0, "reposition", true, false); g.update(10, null, true, true);
    expect(g.update(500, "reposition", true, true).hold).toBe(false);
    expect(g.update(900, null, true, false).say).toBe(true);
  });
});
