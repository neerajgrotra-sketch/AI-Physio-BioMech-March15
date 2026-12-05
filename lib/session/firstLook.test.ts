import { describe, expect, it } from "vitest";
import type { PostureFrame } from "./standInvite";
import { FirstLook, LOOK_LINES, LOOK_MAX_MS, LOOK_MS, NAG_MS, NOBODY_MS, seenLine } from "./firstLook";

const seated: PostureFrame = { legs: "seated", hipY: 0.8, torso: 0.3 };
const standing: PostureFrame = { legs: "standing", hipY: 0.5, torso: 0.3 };
const noLegs: PostureFrame = { legs: "unknown", hipY: null, torso: 0.3 };

function run(look: FirstLook, from: number, to: number, f: PostureFrame, seen: boolean) {
  const said: string[] = [];
  let last = { pending: true } as ReturnType<FirstLook["update"]>;
  for (let t = from; t <= to; t += 100) { last = look.update(t, f, seen); if (last.say) said.push(last.say.text); }
  return { said, last };
}

describe("FirstLook (Leena looks before anything is asked)", () => {
  it("waits while nobody is in view, and says so after NOBODY_MS, not before", () => {
    const look = new FirstLook();
    expect(run(look, 0, NOBODY_MS - 100, seated, false).said).toEqual([]);
    const r = run(look, NOBODY_MS, NOBODY_MS + NAG_MS + 100, seated, false);
    expect(r.said).toEqual([LOOK_LINES.nobody, LOOK_LINES.nobody]);
    expect(r.last.pending).toBe(true);
    expect(look.state).toBe("looking");
  });

  it("sees a seated patient, and finishes only after the posture has settled", () => {
    const look = new FirstLook();
    const early = run(look, 0, LOOK_MS - 200, seated, true);
    expect(early.last.pending).toBe(true);
    const r = run(look, LOOK_MS, LOOK_MS + 1500, seated, true);
    expect(r.last.pending).toBe(false);
    expect(look.state).toBe("done");
    expect(look.posture).toBe("seated");
  });

  it("sees a standing patient", () => {
    const look = new FirstLook();
    run(look, 0, 4000, standing, true);
    expect(look.posture).toBe("standing");
  });

  it("gives up waiting for a posture after LOOK_MAX_MS (no hips or knees in the picture)", () => {
    const look = new FirstLook();
    run(look, 0, LOOK_MAX_MS - 300, noLegs, true);
    expect(look.state).toBe("seeing");
    run(look, LOOK_MAX_MS - 200, LOOK_MAX_MS + 300, noLegs, true);
    expect(look.state).toBe("done");
    expect(look.posture).toBeNull();
  });

  it("starts the wait again when the patient leaves the view", () => {
    const look = new FirstLook();
    run(look, 0, 1000, seated, true);
    run(look, 1100, 1300, seated, false);
    expect(look.state).toBe("looking");
    run(look, 1400, 1400 + LOOK_MS - 300, seated, true);
    expect(look.state).toBe("seeing");
  });

  it("says what it saw in plain words", () => {
    expect(seenLine("seated", "either")).toMatch(/sitting. I.ll grab a chair/);
    expect(seenLine("standing", "either")).toMatch(/see you standing/);
    expect(seenLine("seated", "standing")).toMatch(/stand up/);
    expect(seenLine(null, "either")).toMatch(/There you are/);
  });

  // v0.42.3 (the owner's run A-36EC4E55: framed to the hips, she showed a seated outline and sat down without seeing him sit).
  it("never takes hips alone for seated", () => {
    const look = new FirstLook();
    const hipsOnly: PostureFrame = { legs: "unknown", hipY: 0.85, torso: 0.3 };
    const r = run(look, 0, LOOK_MAX_MS + 1000, hipsOnly, true);
    expect(r.last.pending).toBe(false);
    expect(look.posture).toBeNull();
  });

  it("when it can't tell, says what the session needs, then the outline; it never claims to have seen it", () => {
    const sit = seenLine(null, "seated");
    expect(sit).toMatch(/done sitting down/);
    expect(sit).toMatch(/sit on a chair, if it's safe/);
    expect(sit).toMatch(/fit inside the outline/);
    expect(sit).not.toMatch(/I can see/);
    expect(seenLine("standing", "seated")).toMatch(/grab a chair and sit down/);
    expect(seenLine("seated", "seated")).toMatch(/I can see you're sitting/);
    expect(seenLine(null, "standing")).toMatch(/done standing.*stand up, if it's safe/);
    expect(seenLine("seated", "standing")).toMatch(/please stand up, with a chair or support beside you/);
  });
});

import { tooCloseIn, CLOSE_MS } from "./firstLook";
describe("too close to the camera (v0.36.0)", () => {
  const fr = (shY: number, half: number, noseY: number) => ({ sourceWidth: 1280, sourceHeight: 720, landmarks: {
    nose: { x: 0.5, y: noseY, score: 0.9 }, left_shoulder: { x: 0.5 + half, y: shY, score: 0.9 }, right_shoulder: { x: 0.5 - half, y: shY, score: 0.9 } } });
  it("reads head-and-shoulders close-ups as too close, a seated patient a couple of metres back as fine", () => {
    expect(tooCloseIn(fr(0.75, 0.17, 0.4))).toBe(true);   // the owner's run: shoulders low, wide
    expect(tooCloseIn(fr(0.35, 0.06, 0.12))).toBe(true);  // head at the very top
    expect(tooCloseIn(fr(0.45, 0.075, 0.3))).toBe(false); // well placed
  });
  // v0.53.4 (run A-D68334D1).
  it("reads sitting close to a laptop (head and upper chest only) and standing up close (head out of the top) as too close", () => {
    expect(tooCloseIn(fr(0.8, 0.14, 0.6))).toBe(true);    // seated close: shoulders 28% of the width, hips far below
    expect(tooCloseIn(fr(0.16, 0.12, -0.27))).toBe(true); // stood up: the head out of the top
    const hips = (f: ReturnType<typeof fr>, y: number) => ({ ...f, landmarks: { ...f.landmarks,
      left_hip: { x: 0.55, y, score: 0.9 }, right_hip: { x: 0.45, y, score: 0.9 } } });
    expect(tooCloseIn(fr(0.6, 0.06, 0.45))).toBe(false);  // framed to the hips, a couple of metres back
    expect(tooCloseIn(hips(fr(0.75, 0.075, 0.55), 0.97))).toBe(false); // hips in the picture
    expect(tooCloseIn(fr(0.75, 0.075, 0.55))).toBe(true); // the same, hips unseen: they'd be below the picture
  });
  it("asks them to move back before anything else, and waits for the posture once they have", () => {
    const look = new FirstLook();
    const said: string[] = [];
    for (let t = 0; t <= CLOSE_MS + 3000; t += 100) { const s = look.update(t, seated, true, true); if (s.say) said.push(s.say.key); }
    expect(said).toEqual(["look_close"]);
    expect(look.state).toBe("seeing");
    let done = false;
    for (let t = CLOSE_MS + 3100; t <= CLOSE_MS + 3100 + LOOK_MS + 1500; t += 100) done ||= !look.update(t, seated, true, false).pending;
    expect(done).toBe(true);
    expect(look.posture).toBe("seated");
  });
});
