import { describe, it, expect } from "vitest";
import { StandInvite, PostureWatch, SIT_ACCEPT_MS, ASK_AFTER_MS, LINES, CLOSE_CLEAR_MS, HAND_LOOK_MS, type PostureFrame } from "./standInvite";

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

  it("v0.96.0: standing up after choosing to sit is a new choice, and re-places them; sitting down again too", () => {
    const inv = new StandInvite("soft");
    run(inv, 0, S + 1500, seated, true, S + 500);
    const up = run(inv, S + 3000, S + 8000, standing);
    expect(up.find((s) => s.say)?.say?.text).toBe(LINES.stoodLater);
    expect(up.some((s) => s.replace)).toBe(true);
    expect(inv.choice).toBe("standing");
    const down = run(inv, S + 9000, S + 14000, seated);
    expect(down.some((s) => s.replace)).toBe(true);
    expect(inv.choice).toBe("seated");
  });

  it("v0.96.0: decide() settles the invite with the set-up's choice, then watches for a change", () => {
    const inv = new StandInvite("soft");
    inv.decide("standing", 0);
    expect(inv.state).toBe("done");
    expect(inv.choice).toBe("standing");
    expect(run(inv, 0, 2000, standing).some((s) => s.say || s.replace)).toBe(false);
    const down = run(inv, 2100, 8000, seated);
    expect(down.filter((s) => s.say).map((s) => s.say!.text)).toEqual([LINES.satLater]);
    expect(inv.choice).toBe("seated");
  });

  it("chose to stand, then sat down: carries on seated, said once (run A-E3B09505)", () => {
    const inv = new StandInvite("soft");
    run(inv, 0, S + 4000, standing);
    expect(inv.choice).toBe("standing");
    const down = run(inv, S + 5000, S + 10000, seated);
    expect(down.filter((s) => s.say).map((s) => s.say!.text)).toEqual([LINES.satLater]);
    expect(inv.choice).toBe("seated");
    // Up again, then down again within a minute: each a new choice that re-places them, the words at most every 45 s.
    const up = run(inv, S + 11000, S + 16000, standing);
    expect(up.some((s) => s.event?.startsWith("stood up mid-session") && s.replace)).toBe(true);
    expect(inv.choice).toBe("standing");
    const again = run(inv, S + 17000, S + 22000, seated);
    expect(again.some((s) => s.say)).toBe(false);
    expect(again.some((s) => s.replace)).toBe(true);
  });

  it("a brief dip under 3 s while standing changes nothing", () => {
    const inv = new StandInvite("soft");
    run(inv, 0, S + 4000, standing);
    run(inv, S + 4033, S + 6000, seated);
    run(inv, S + 6033, S + 9000, standing);
    expect(inv.choice).toBe("standing");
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

// v0.53.5 (run A-D6252B9C): standing 1.5 m from a laptop, the knees at or just past the bottom edge.
import { existsSync, readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { decodeFrames } from "@/lib/testing/recording";
import { extractMovementFeatures } from "@/lib/biomechanics/extractMovementFeatures";
import { tooCloseIn } from "./firstLook";
import { standingFromKnees, legsOf } from "./standInvite";

describe("standing from knees at the bottom edge", () => {
  const lm = (y: number, s = 0.95) => ({ x: 0.5, y, score: s });
  const body = (hip: number, knee: number, kneeScore = 0.6) => ({ landmarks: {
    left_shoulder: lm(0.36), right_shoulder: lm(0.36), left_hip: lm(hip), right_hip: lm(hip),
    left_knee: lm(knee, kneeScore), right_knee: lm(knee, kneeScore) } });
  it("reads a standing thigh, even with the knees just past the edge; never a seated one", () => {
    expect(standingFromKnees(body(0.73, 0.96, 0.9))).toBe(true); // standing, knees just inside the bottom
    expect(standingFromKnees(body(0.88, 1.12, 0.9))).toBe(false); // knees guessed past the edge (seated runs did this)
    expect(standingFromKnees(body(0.7, 0.75))).toBe(false);   // seated, thighs toward the camera
    expect(standingFromKnees(body(0.65, 0.43))).toBe(false);  // seated close, knees above the hips
    expect(standingFromKnees(body(0.73, 0.96, 0.3))).toBe(false); // knees barely seen
    expect(legsOf("seated", body(0.73, 0.96, 0.9))).toBe("seated"); // the features' own reading wins
  });

  const REC = "lib/testing/recordings/A-D6252B9C-0-shoulder_abduction_left.json.gz";
  it.skipIf(!existsSync(REC))("the run's frames: asked to step back while too close, then standing is seen", () => {
    const rec = JSON.parse(gunzipSync(readFileSync(REC)).toString());
    const frames = decodeFrames(rec);
    const t0 = frames[0].frame.timestamp;
    const inv = new StandInvite("soft");
    inv.settled();
    const events: { t: number; e: string }[] = [];
    let closeSeen = false;
    for (const { frame } of frames) {
      const t = frame.timestamp - t0;
      const f = extractMovementFeatures(frame as never);
      const legs = legsOf(f.posture, frame as never);
      const s = inv.update(t, { legs, hipY: f.hipCenterY, torso: f.torsoLength }, !!frame.personDetected, false, tooCloseIn(frame as never));
      if (inv.close) closeSeen = true;
      if (s.event) events.push({ t, e: s.event });
      if (inv.state === "done") break;
    }
    expect(closeSeen).toBe(true);
    const done = events.find((x) => x.e === "stood up");
    expect(done).toBeDefined();
    expect(done!.t).toBeLessThan(112000); // knees in the picture from about 92 s (he stood back from ~80 s)
    expect(events.some((x) => x.e === "stayed seated")).toBe(false);
  });
});

// v0.63.1 (run A-C6F01AAD, resumed): "too close" flickered on and off for 45 s, and she said "step back" and "please
// stand up" in turn. Once she asks them to step back, she keeps that until they have been seen properly CLOSE_CLEAR_MS.
describe("StandInvite: step back is steady", () => {
  const unseenLegs: PostureFrame = { legs: "unknown", hipY: null, torso: null };
  it("a flickering 'too close' doesn't flip back to the stand question", () => {
    const inv = new StandInvite("soft");
    for (let t = 0; t <= S; t += 33) inv.update(t, seated, true, false, false);
    let flips = 0; let was = inv.close;
    for (let t = S + 33; t <= S + 30000; t += 33) {
      const close = Math.floor(t / 2000) % 2 === 0; // on 2 s, off 2 s (under CLOSE_CLEAR_MS)
      inv.update(t, unseenLegs, true, false, close);
      if (inv.close !== was) { flips++; was = inv.close; }
    }
    expect(flips).toBe(1); // asked to step back once, and kept
  });
  it("seen properly for CLOSE_CLEAR_MS: back to the stand question", () => {
    const inv = new StandInvite("soft");
    for (let t = 0; t <= S; t += 33) inv.update(t, seated, true, false, false);
    for (let t = S + 33; t <= S + 5000; t += 33) inv.update(t, unseenLegs, true, false, true);
    expect(inv.close).toBe(true);
    let t = S + 5033;
    for (; t <= S + 5000 + CLOSE_CLEAR_MS - 200; t += 33) inv.update(t, seated, true, false, false);
    expect(inv.close).toBe(true);
    for (; t <= S + 5000 + CLOSE_CLEAR_MS + 300; t += 33) inv.update(t, seated, true, false, false);
    expect(inv.close).toBe(false);
  });

  const REC = "lib/testing/recordings/A-C6F01AAD-0b-shoulder_abduction_left.json.gz";
  it.skipIf(!existsSync(REC))("the run's frames: far fewer switches between 'step back' and the stand question", () => {
    const rec = JSON.parse(gunzipSync(readFileSync(REC)).toString());
    const frames = decodeFrames(rec);
    const t0 = frames[0].frame.timestamp;
    const inv = new StandInvite("soft");
    inv.settled();
    let flips = 0; let was = false;
    for (const { frame } of frames) {
      const t = frame.timestamp - t0;
      const f = extractMovementFeatures(frame as never);
      const legs = legsOf(f.posture, frame as never);
      inv.update(t, { legs, hipY: f.hipCenterY, torso: f.torsoLength }, !!frame.personDetected, false, tooCloseIn(frame as never));
      if (inv.close !== was) { flips++; was = inv.close; }
      if (inv.state === "done") break;
    }
    // The run really came close and moved back four times (0-14 s, 25-51 s, 63-68 s); live it switched 11 times in 45 s.
    expect(flips).toBeLessThanOrEqual(8);
  });
});

// v0.93.1, run A-635414C9: the patient stood up and stepped back with the knees below the picture (hips in view at
// 0.83-0.91), so the legs never said standing. The stand question assumed "seated" from the hips a second after they
// first showed, the hips never rose after that, and a raised hand then made it "we'll do them seated".
describe("StandInvite: standing with the legs out of the picture (run A-635414C9)", () => {
  const standingHips = hipsOnly(0.86);

  it("never assumes seated from the hips: asks without claiming either, and wants Leena's look", () => {
    const inv = new StandInvite("soft");
    const a = run(inv, 0, 3 * ASK_AFTER_MS + 500, standingHips);
    expect(inv.watch.get()).toBeNull();
    expect(inv.state).toBe("asking");
    expect(inv.ask).not.toContain("sitting");
    expect(a.filter((s) => s.wantLook)).toHaveLength(1);
  });

  it("the look sees standing: done, standing, told so (not praised for standing up)", () => {
    const inv = new StandInvite("soft");
    run(inv, 0, 3 * ASK_AFTER_MS + 500, standingHips);
    inv.hint("standing");
    const b = run(inv, 3 * ASK_AFTER_MS + 533, 3 * ASK_AFTER_MS + 1000, standingHips);
    expect(b.find((s) => s.say)?.say?.text).toBe(LINES.seenStanding);
    expect(inv.choice).toBe("standing");
  });

  it("a raised hand with the posture unknown waits for the look; seen standing, it isn't taken as seated", () => {
    const inv = new StandInvite("soft");
    const T = 3 * ASK_AFTER_MS + 500;
    run(inv, 0, T, standingHips);
    const h = run(inv, T + 33, T + 3000, standingHips, true, T + 33);
    expect(h.every((s) => s.pending)).toBe(true);
    expect(h.some((s) => s.event?.includes("waiting for Leena's look"))).toBe(true);
    inv.hint("standing");
    const b = run(inv, T + 3033, T + 3500, standingHips);
    expect(inv.choice).toBe("standing");
    expect(b.find((s) => s.event)?.event).toMatch(/seen standing.*not taken as seated/);
  });

  it("the look can't tell, or never comes: the raised hand means seated, as before", () => {
    const a = new StandInvite("soft");
    const T = 3 * ASK_AFTER_MS + 500;
    run(a, 0, T, standingHips);
    run(a, T + 33, T + 1000, standingHips, true, T + 33);
    a.hint(null);
    run(a, T + 1033, T + 1100, standingHips);
    expect(a.choice).toBe("seated");

    const b = new StandInvite("soft");
    run(b, 0, T, standingHips);
    const w = run(b, T + 33, T + HAND_LOOK_MS + 200, standingHips, true, T + 33);
    expect(b.choice).toBe("seated");
    expect(w.find((s) => s.event?.startsWith("chose to stay seated"))!.t).toBeGreaterThanOrEqual(T + HAND_LOOK_MS);
  });

  it("seen seated by the legs, a raised hand is taken at once (no look)", () => {
    const inv = new StandInvite("soft");
    const a = run(inv, 0, S + 1500, seated, true, S + 500);
    expect(a.some((s) => s.wantLook)).toBe(false);
    expect(inv.choice).toBe("seated");
  });

  it("the legs win over the look", () => {
    const inv = new StandInvite("soft");
    run(inv, 0, S + 500, seated);
    inv.hint("standing");
    expect(inv.watch.get()).toBe("seated");
  });

  it("after the look says standing, the hips dropping is sitting down (the watch tracks from there)", () => {
    const inv = new StandInvite("soft");
    const T = 3 * ASK_AFTER_MS + 500;
    run(inv, 0, T, standingHips);
    inv.hint("standing");
    run(inv, T + 33, T + 500, standingHips);
    const down = run(inv, T + 600, T + 5000, hipsOnly(0.86 + 0.3 * 0.6));
    expect(down.find((s) => s.say)?.say?.text).toBe(LINES.satLater);
    expect(inv.choice).toBe("seated");
  });
});

describe("PostureWatch: assume", () => {
  it("the first look's and the stand question's watches never assume; the default one still does", () => {
    const legs = new PostureWatch(1500, true), ask = new PostureWatch(1500, false, false), old = new PostureWatch(1500);
    for (let t = 0; t <= 2000; t += 33) { legs.update(t, hipsOnly(0.8)); ask.update(t, hipsOnly(0.8)); old.update(t, hipsOnly(0.8)); }
    expect(legs.get()).toBeNull();
    expect(ask.get()).toBeNull();
    expect(old.get()).toBe("seated");
  });
});
