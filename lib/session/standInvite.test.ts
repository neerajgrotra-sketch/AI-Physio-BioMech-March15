import { describe, it, expect } from "vitest";
import { StandInvite, PostureWatch, SIT_ACCEPT_MS, ASK_AFTER_MS, LINES, type PostureFrame } from "./standInvite";

const seated: PostureFrame = { legs: "seated", hipY: 0.9, torso: 0.3 };
const standing: PostureFrame = { legs: "standing", hipY: 0.6, torso: 0.3 };
const hipsOnly = (hipY: number): PostureFrame => ({ legs: "unknown", hipY, torso: 0.3 });
const S = ASK_AFTER_MS + 100; // the camera settles before the ask

function run(inv: StandInvite, from: number, to: number, f: PostureFrame, ready = true, tapAt?: number) {
  const out = [];
  for (let t = from; t <= to; t += 33) out.push({ t, ...inv.update(t, f, ready, tapAt !== undefined && t >= tapAt && t < tapAt + 33) });
  return out;
}

describe("StandInvite", () => {
  it("waits for the camera to settle, asks, then praises standing up", () => {
    const inv = new StandInvite("soft");
    expect(inv.update(0, seated, false).pending).toBe(false); // not seen yet: not asked
    const a = run(inv, 33, S + 500, seated);
    expect(a.find((s) => s.event === "asked")!.t).toBeGreaterThanOrEqual(ASK_AFTER_MS);
    expect(inv.ask).toContain("I can see you're sitting");
    const b = run(inv, S + 600, S + 4000, standing);
    expect(b.find((s) => s.say)?.say?.text).toBe(LINES.stood);
    expect(inv.choice).toBe("standing");
    expect(b[b.length - 1].pending).toBe(false);
  });

  it("doesn't claim to see sitting when the posture is unknown", () => {
    const inv = new StandInvite("soft");
    run(inv, 0, 3 * ASK_AFTER_MS, { legs: "unknown", hipY: null, torso: null });
    expect(inv.state).toBe("asking");
    expect(inv.ask).not.toContain("sitting");
  });

  it("the I'll sit press is accepted kindly", () => {
    const inv = new StandInvite("firm");
    const a = run(inv, 0, S + 4000, seated, true, S + 2000);
    expect(a.find((s) => s.say)?.say?.text).toBe(LINES.sit);
    expect(inv.choice).toBe("seated");
  });

  it("staying seated is taken as choosing to sit, but not while still settling in", () => {
    const inv = new StandInvite("soft");
    const early = run(inv, 0, S + 20000, seated);
    expect(early.some((s) => s.say)).toBe(false); // 20 s used to accept it while the patient moved back
    const a = run(inv, S + 20033, S + SIT_ACCEPT_MS.soft + 500, seated);
    expect(a.find((s) => s.say)?.say?.text).toBe(LINES.sit);
  });

  it("asks only once a session, and never enforces after", () => {
    const inv = new StandInvite("soft");
    run(inv, 0, S + 2000, seated, true, S + 1000);
    expect(inv.state).toBe("done");
    expect(run(inv, S + 3000, S + 20000, seated).every((s) => !s.pending)).toBe(true);
  });

  it("standing up mid-session is praised; sitting down again is not remarked on", () => {
    const inv = new StandInvite("soft");
    run(inv, 0, S + 1500, seated, true, S + 500);
    const up = run(inv, S + 3000, S + 8000, standing);
    expect(up.find((s) => s.say)?.say?.text).toBe(LINES.stoodLater);
    const down = run(inv, S + 9000, S + 14000, seated);
    expect(down.some((s) => s.say)).toBe(false);
    expect(down.some((s) => s.event === "sat down mid-session")).toBe(true);
  });

  it("someone already standing when asked is told it's perfect (not praised for standing up)", () => {
    const inv = new StandInvite("firm");
    const a = run(inv, 0, S + 500, standing);
    expect(a.find((s) => s.say)?.say?.text).toBe(LINES.alreadyStanding);
  });

  it("after the first look (settled) the ask starts at once, greeting what she sees", () => {
    const inv = new StandInvite("soft");
    inv.settled();
    const a = run(inv, 0, 200, seated);
    expect(a.some((s) => s.event === "asked")).toBe(true);
    expect(inv.ask.startsWith("There you are.")).toBe(true);
  });
});

describe("PostureWatch", () => {
  it("reads standing up from the hips when the knees are out of the picture", () => {
    const w = new PostureWatch(1500);
    for (let t = 0; t <= 1500; t += 33) w.update(t, hipsOnly(0.85));
    expect(w.get()).toBe("seated");
    for (let t = 1500; t <= 4000; t += 33) w.update(t, hipsOnly(0.85 - 0.3 * 0.6));
    expect(w.get()).toBe("standing");
  });

  it("a small hip movement (leaning, shifting) is not standing up", () => {
    const w = new PostureWatch(1500);
    for (let t = 0; t <= 1500; t += 33) w.update(t, hipsOnly(0.85));
    for (let t = 1500; t <= 6000; t += 33) w.update(t, hipsOnly(0.85 - 0.3 * 0.25));
    expect(w.get()).toBe("seated");
  });
});

// v0.53.4 (run A-D68334D1): asked to stand while sitting close to the laptop, the patient stood with the head out of
// the top of the picture and the hips never in view; after 35 s she said "That's fine, we'll do them seated".
describe("StandInvite: too close to see the posture", () => {
  const unseenLegs: PostureFrame = { legs: "unknown", hipY: null, torso: null };
  function runClose(inv: StandInvite, from: number, to: number, f: PostureFrame, close: boolean) {
    const out = [];
    for (let t = from; t <= to; t += 33) out.push({ t, ...inv.update(t, f, true, false, close) });
    return out;
  }
  it("never takes sitting from the clock while too close, and asks them to step back", () => {
    const inv = new StandInvite("soft");
    runClose(inv, 0, S, seated, false);
    expect(inv.state).toBe("asking");
    const a = runClose(inv, S + 33, S + SIT_ACCEPT_MS.soft + 20000, unseenLegs, true);
    expect(a.some((s) => s.say)).toBe(false);
    expect(inv.state).toBe("asking");
    expect(inv.close).toBe(true);
    expect(a.filter((s) => s.event === "too close to see the posture")).toHaveLength(1);
  });
  it("standing seen once they step back counts as standing up", () => {
    const inv = new StandInvite("soft");
    runClose(inv, 0, S, seated, false);
    runClose(inv, S + 33, S + 30000, unseenLegs, true);
    const b = runClose(inv, S + 30033, S + 33000, standing, false);
    expect(inv.close).toBe(false);
    expect(b.find((s) => s.say)?.say?.text).toBe(LINES.stood);
    expect(inv.choice).toBe("standing");
  });
  it("the time to accept sitting counts only while she can see them", () => {
    const inv = new StandInvite("soft");
    runClose(inv, 0, S, seated, false);
    runClose(inv, S + 33, S + 20000, seated, false);      // ~20 s seen
    runClose(inv, S + 20033, S + 40000, unseenLegs, true); // 20 s too close: not counted
    expect(inv.state).toBe("asking");
    const c = runClose(inv, S + 40033, S + 60000, seated, false);
    expect(c.find((s) => s.say)?.say?.text).toBe(LINES.sit);
    expect(c.find((s) => s.say)!.t).toBeGreaterThan(S + 40033 + 14000);
  });
});
