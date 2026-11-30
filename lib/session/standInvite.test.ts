import { describe, it, expect } from "vitest";
import { StandInvite, PostureWatch, SIT_ACCEPT_MS, LINES, type PostureFrame } from "./standInvite";

const seated: PostureFrame = { legs: "seated", hipY: 0.9, torso: 0.3 };
const standing: PostureFrame = { legs: "standing", hipY: 0.6, torso: 0.3 };
const hipsOnly = (hipY: number): PostureFrame => ({ legs: "unknown", hipY, torso: 0.3 });

function run(inv: StandInvite, from: number, to: number, f: PostureFrame, ready = true, tapAt?: number) {
  const out = [];
  for (let t = from; t <= to; t += 33) out.push({ t, ...inv.update(t, f, ready, tapAt !== undefined && t >= tapAt && t < tapAt + 33) });
  return out;
}

describe("StandInvite", () => {
  it("asks once placed, then praises standing up", () => {
    const inv = new StandInvite("soft");
    expect(inv.update(0, seated, false).pending).toBe(false); // not placed yet: not asked
    const a = run(inv, 33, 3000, seated);
    expect(a[0].pending).toBe(true);
    expect(a[0].event).toBe("asked");
    const b = run(inv, 3033, 6000, standing);
    const said = b.find((s) => s.say);
    expect(said?.say?.text).toBe(LINES.stood);
    expect(inv.choice).toBe("standing");
    expect(b[b.length - 1].pending).toBe(false);
  });

  it("the I'll sit tap is accepted kindly", () => {
    const inv = new StandInvite("firm");
    const a = run(inv, 0, 4000, seated, true, 2000);
    const said = a.find((s) => s.say);
    expect(said?.say?.text).toBe(LINES.sit);
    expect(inv.choice).toBe("seated");
  });

  it("staying seated is taken as choosing to sit", () => {
    const inv = new StandInvite("soft");
    const a = run(inv, 0, SIT_ACCEPT_MS.soft + 500, seated);
    expect(a.find((s) => s.say)?.say?.text).toBe(LINES.sit);
    expect(a[a.length - 1].pending).toBe(false);
  });

  it("asks only once a session, and never enforces after", () => {
    const inv = new StandInvite("soft");
    run(inv, 0, 4000, seated, true, 1000);
    expect(inv.state).toBe("done");
    // Later exercises: never pending again, whatever the posture.
    expect(run(inv, 5000, 20000, seated).every((s) => !s.pending)).toBe(true);
  });

  it("standing up mid-session is praised; sitting down again is not remarked on", () => {
    const inv = new StandInvite("soft");
    run(inv, 0, 2000, seated, true, 500);
    const up = run(inv, 3000, 8000, standing);
    expect(up.find((s) => s.say)?.say?.text).toBe(LINES.stoodLater);
    const down = run(inv, 9000, 14000, seated);
    expect(down.some((s) => s.say)).toBe(false);
    expect(down.some((s) => s.event === "sat down mid-session")).toBe(true);
  });

  it("someone already standing when asked is praised at once", () => {
    const inv = new StandInvite("firm");
    const a = run(inv, 0, 500, standing);
    expect(a[0].say?.text).toBe(LINES.stood);
    expect(a.every((s) => !s.pending)).toBe(true);
  });
});

describe("PostureWatch", () => {
  it("reads standing up from the hips when the knees are out of the picture", () => {
    const w = new PostureWatch(1500);
    for (let t = 0; t <= 1500; t += 33) w.update(t, hipsOnly(0.85));
    expect(w.get()).toBe("seated"); // assumed with no leg reading
    for (let t = 1500; t <= 4000; t += 33) w.update(t, hipsOnly(0.85 - 0.3 * 0.6)); // hips up 0.6 torso lengths
    expect(w.get()).toBe("standing");
  });

  it("a small hip movement (leaning, shifting) is not standing up", () => {
    const w = new PostureWatch(1500);
    for (let t = 0; t <= 1500; t += 33) w.update(t, hipsOnly(0.85));
    for (let t = 1500; t <= 6000; t += 33) w.update(t, hipsOnly(0.85 - 0.3 * 0.25));
    expect(w.get()).toBe("seated");
  });
});
