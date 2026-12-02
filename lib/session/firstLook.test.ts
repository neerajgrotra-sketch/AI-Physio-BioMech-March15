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
});
