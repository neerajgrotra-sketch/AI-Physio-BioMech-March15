import { describe, expect, it } from "vitest";
import { Nudger, QUIET_MS, SHAKE_GAP_MS, AFTER_REP_MS } from "./nudge";

const m = (now: number, phase = "lifting", countedAt = -1e9) => ({ now, phase, countedAt });

describe("v0.129.0 (run A-E8A38423, the owner: \"felt mismatched … she does not have to speak all the time\"): head shakes", () => {
  it("the shake goes with the words: only when the correction is said", () => {
    const n = new Nudger();
    expect(n.decide("plane", m(0))).toBe("say");        // asked: no shake yet (the set voice may drop it)
    expect(n.shakeOnSaid("plane", m(400))).toBe(true);  // said: the shake starts with it
    expect(n.shakeOnSaid("again", m(500))).toBe(false); // not a wrong move
    expect(n.shakeOnSaid(undefined, m(500))).toBe(false);
  });

  it("the same fault again soon after: a head shake alone, at most every few seconds; the words come back later", () => {
    const n = new Nudger();
    n.shakeOnSaid("plane", m(0));
    expect(n.decide("plane", m(5000))).toBe("shake");
    expect(n.decide("plane", m(5000 + SHAKE_GAP_MS - 1))).toBe("none");
    expect(n.decide("plane", m(5000 + SHAKE_GAP_MS))).toBe("shake");
    expect(n.decide("wrongArm", m(6000))).toBe("say");   // a fault she hasn't named yet is said
    expect(n.decide("plane", m(QUIET_MS))).toBe("say");
  });

  it("never while the patient holds the rep right, nor just after a counted rep", () => {
    const n = new Nudger();
    // v0.149.0: the wrong movement itself is named even in a hold (a held wrong lift went unsaid for 11 s); finer points wait.
    expect(n.decide("straight", m(0, "holding"))).toBe("none");
    expect(n.decide("wrongArm", m(1000, "ready", 1000 - AFTER_REP_MS + 1))).toBe("none");
    expect(n.shakeOnSaid("plane", m(2000, "holding"))).toBe(false);
    expect(n.decide("plane", m(3000))).toBe("shake");    // it was still said: no words for a while
  });

  it("a joined line shakes for its wrong-move part; a new exercise names every fault again", () => {
    const n = new Nudger();
    expect(n.shakeOnSaid("rep+plane", m(0))).toBe(true);
    expect(n.decide("plane", m(2000))).toBe("none");     // a shake 2 s ago
    expect(n.decide("plane", m(SHAKE_GAP_MS))).toBe("shake");
    n.reset();
    expect(n.decide("plane", m(SHAKE_GAP_MS + 100))).toBe("say");
  });
});
