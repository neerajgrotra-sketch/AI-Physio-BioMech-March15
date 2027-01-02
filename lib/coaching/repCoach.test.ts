import { describe, expect, it } from "vitest";
import { RepCoach, SWITCH_GRACE_MS, WRONG_WAY_PERSIST_MS, wrongWayLines, type RepCoachInput } from "@/lib/coaching/repCoach";

const base: Omit<RepCoachInput, "nowMs" | "phase" | "metric"> = {
  target: 110, repCount: 0, repTarget: 6, elbowBent: false, wrongPlane: false,
};

/** Runs frames every 100 ms; returns what was said, with times. */
function run(c: RepCoach, frames: Array<Partial<RepCoachInput> & { phase: string; metric: number | null }>, start = 0) {
  const said: Array<[number, string]> = [];
  frames.forEach((f, k) => {
    const t = start + k * 100;
    const out = c.update({ ...base, ...f, nowMs: t });
    if (out) said.push([t, out]);
  });
  return said;
}
const repeat = <T,>(x: T, n: number) => Array.from({ length: n }, () => x);

describe("RepCoach", () => {
  it("side bend leaning the other way: called out like the wrong arm, and again on a new try (v0.55.1, run A-80B599BE)", () => {
    const bend = { side: "right" as const, movement: "bend" as const, startThreshold: 7.5, target: 15 };
    const c = new RepCoach();
    // run A-80B599BE: -14° for 9 s in Side Bend Right, nothing said
    const said = run(c, [...repeat({ ...bend, phase: "ready", metric: 0 }, 5), ...repeat({ ...bend, phase: "ready", metric: -14 }, 20)]);
    expect(said).toHaveLength(1);
    expect(said[0][1]).toBe("That's leaning to your left. Come back to the middle, then lean to your right.");
    expect(said[0][0]).toBeGreaterThanOrEqual(500 + WRONG_WAY_PERSIST_MS);
    expect(c.wrongWayNow).toBe(true);
    // back to the middle, then the wrong way again: said again, in another wording
    const again = run(c, [...repeat({ ...bend, phase: "ready", metric: 0 }, 30), ...repeat({ ...bend, phase: "ready", metric: -12 }, 12)], 2500);
    expect(again.map((s) => s[1])).toEqual([wrongWayLines("right")[1]]);
    // a small sway the other way, or leaning the right way, says nothing
    expect(run(new RepCoach(), repeat({ ...bend, phase: "ready", metric: -5 }, 30))).toEqual([]);
    expect(run(new RepCoach(), repeat({ ...bend, side: "left" as const, phase: "lifting", metric: 14 }, 10)).map((s) => s[1])).not.toContain(wrongWayLines("left")[0]);
  });

  it("v0.162.1: just after an alternating exercise switches side, no wrong-way call for a moment (run A-38ECBED2)", () => {
    const left = { side: "left" as const, movement: "bend" as const, startThreshold: 7.5, target: 15 };
    const right = { ...left, side: "right" as const };
    const c = new RepCoach();
    run(c, repeat({ ...left, phase: "ready", metric: 0 }, 10));
    // Switched to the right; still leaning left (still coming back, or trying the left again) for 2.5 s: nothing.
    const early = run(c, repeat({ ...right, phase: "ready", metric: -14 }, 25), 1000);
    expect(early).toEqual([]);
    // Still leaning left after the grace: said.
    const later = run(c, repeat({ ...right, phase: "ready", metric: -14 }, 20), 3500);
    expect(later.map((s) => s[1])).toEqual([wrongWayLines("right")[0]]);
    expect(later[0][0]).toBeGreaterThanOrEqual(1000 + SWITCH_GRACE_MS);
  });

  it("both legs: one knee straight and the other down says 'Straighten both legs together.' (v0.55.1)", () => {
    const said = run(new RepCoach(), repeat({ phase: "lifting", metric: 160, movement: "knee" as const, side: "both" as const, target: 150, oneArmOnly: true }, 12));
    expect(said.map((s) => s[1])).toContain("Straighten both legs together.");
  });

  it("leg extension: 'Straighten it a little more'; sit to stand: no push while seated (v0.19.0)", () => {
    const knee = run(new RepCoach(), [{ phase: "lifting", metric: 120, movement: "knee", target: 165 }, ...repeat({ phase: "lifting", metric: 135, movement: "knee" as const, target: 165 }, 30)]);
    expect(knee.map((s) => s[1])).toContain("Straighten it a little more.");
    const sts = run(new RepCoach(), repeat({ phase: "lifting", metric: 95, movement: "stand" as const, target: 170 }, 60));
    expect(sts).toEqual([]);
  });

  it("a smooth rep up to the target says nothing extra", () => {
    const c = new RepCoach();
    const up = Array.from({ length: 10 }, (_, k) => ({ phase: "lifting", metric: 40 + k * 8 }));
    expect(run(c, [...up, ...repeat({ phase: "holding", metric: 115 }, 20)])).toEqual([]);
  });

  it("stalling below the target: 'A little higher', not over and over", () => {
    const c = new RepCoach();
    const said = run(c, [{ phase: "lifting", metric: 60 }, ...repeat({ phase: "lifting", metric: 85 }, 60)]);
    expect(said.map((s) => s[1])).toContain("A little higher.");
    expect(said.length).toBeLessThanOrEqual(2); // 6 s of stalling: at most twice
  });

  it("no 'higher' when already near the target", () => {
    const c = new RepCoach();
    expect(run(c, repeat({ phase: "lifting", metric: 107 }, 40))).toEqual([]);
  });

  it("a bent elbow while raising: 'Keep your arm straight'", () => {
    const c = new RepCoach();
    const said = run(c, repeat({ phase: "lifting", metric: 70, elbowBent: true }, 12));
    expect(said[0][1]).toBe("Keep your arm straight.");
  });

  it("a lift that went up out to the side: says so, asks for a fresh forward lift; held there, a short reminder (v0.149.0)", () => {
    const c = new RepCoach();
    const said = run(c, [
      ...repeat({ phase: "lifting", metric: 90, wrongPath: true, wrongPlane: true }, 10),
      ...repeat({ phase: "top", metric: 120, wrongPath: true, wrongPlane: false }, 60),
    ]);
    expect(said.map((s) => s[1])).toEqual(["That's out to the side. Lower your arm, and lift it forward, in front of you.",
      "In front of you, please. Lower your arm and start again."]);
    // The next lift, forward: nothing about the side.
    const next = run(c, [...repeat({ phase: "ready", metric: 20 }, 5), ...repeat({ phase: "lifting", metric: 80 }, 10)], 7000);
    expect(next.some((s) => s[1].includes("side"))).toBe(false);
  });

  it("v0.120.0 (run A-635414C9): side lifts in a row: said once, then another way, then not repeated until a lift goes forward", () => {
    const c = new RepCoach();
    const side = [
      ...repeat({ phase: "ready", metric: 20 }, 20),
      ...repeat({ phase: "lifting", metric: 90, wrongPath: true, wrongPlane: true }, 10),
      ...repeat({ phase: "top", metric: 120, wrongPath: true, wrongPlane: false }, 30),
    ];
    const forward = [
      ...repeat({ phase: "ready", metric: 20 }, 20),
      ...repeat({ phase: "lifting", metric: 90, wrongPath: false }, 10),
      ...repeat({ phase: "holding", metric: 120, wrongPath: false }, 20),
    ];
    const said = run(c, [...side, ...side, ...side, ...forward, ...side]).map((s) => s[1]).filter((t) => /side|screen/.test(t));
    expect(said).toEqual([
      "That's out to the side. Lower your arm, and lift it forward, in front of you.",
      "Still out to the side. Reach straight towards the screen, as if pointing at me.",
      // (the third side lift: nothing)
      "That's out to the side. Lower your arm, and lift it forward, in front of you.", // after a forward lift, it starts over
    ]);
  });

  it("a moment of 'sideways' early in a lift that settles on forward: nothing said", () => {
    const c = new RepCoach();
    const said = run(c, [
      ...repeat({ phase: "lifting", metric: 70, wrongPath: true }, 3),
      ...repeat({ phase: "lifting", metric: 95, wrongPath: false }, 5),
      ...repeat({ phase: "holding", metric: 120, wrongPath: false }, 20),
    ]);
    expect(said.some((s) => s[1].includes("side"))).toBe(false);
  });

  it("going out to the side: 'Bring your arm in front of you' (before anything else)", () => {
    const c = new RepCoach();
    const said = run(c, repeat({ phase: "lifting", metric: 70, elbowBent: true, wrongPlane: true }, 12));
    expect(said[0][1]).toBe("Bring your arm in front of you.");
  });

  it("a bent elbow at rest is not coached (hands on the lap)", () => {
    const c = new RepCoach();
    expect(run(c, repeat({ phase: "ready", metric: 40, elbowBent: true }, 30))).toEqual([]);
  });

  it("back at rest after a rep: 'And again', once", () => {
    const c = new RepCoach();
    const said = run(c, repeat({ phase: "ready", metric: 40, repCount: 2 }, 50));
    expect(said.map((s) => s[1])).toEqual(["And again."]);
  });

  it("no 'And again' after the last rep", () => {
    const c = new RepCoach();
    expect(run(c, repeat({ phase: "ready", metric: 40, repCount: 6 }, 50))).toEqual([]);
  });
});

describe("RepCoach: correcting the direction", () => {
  it("out to the side, then brought in front on the way up: 'That's better'", () => {
    const c = new RepCoach();
    const said = run(c, [
      ...repeat({ phase: "lifting", metric: 70, wrongPlane: true }, 10),
      ...repeat({ phase: "lifting", metric: 80, wrongPlane: false }, 5),
    ]);
    expect(said.map((s) => s[1])).toEqual(["Bring your arm in front of you.", "That's better."]);
  });
});

describe("RepCoach: the wrong leg (v0.45.1, run A-F5D18BAB)", () => {
  const leftLeg = { side: "left" as const, startThreshold: 110, movement: "knee" as const, target: 165 };
  it("straightening the right knee in a left-leg extension: told which leg", () => {
    const c = new RepCoach();
    const said = run(c, [
      ...repeat({ phase: "ready", metric: 90, oppositeMetric: 92, ...leftLeg }, 20), // both knees bent, seated
      ...repeat({ phase: "ready", metric: 90, oppositeMetric: 165, ...leftLeg }, 12), // right knee straight
    ]);
    expect(said.map((s) => s[1])).toEqual(["That's your right leg. Rest it down and straighten your left leg."]);
    expect(c.wrongArmNow).toBe(true);
  });

  it("a noisy far knee (a short jump, or not past the start line) isn't called", () => {
    const c = new RepCoach();
    const said = run(c, [
      ...repeat({ phase: "ready", metric: 90, oppositeMetric: 92, ...leftLeg }, 20),
      ...repeat({ phase: "ready", metric: 90, oppositeMetric: 160, ...leftLeg }, 5), // 0.5 s: a tracking blip
      ...repeat({ phase: "ready", metric: 90, oppositeMetric: 92, ...leftLeg }, 5),
      ...repeat({ phase: "ready", metric: 70, oppositeMetric: 108, ...leftLeg }, 20), // shifted, still bent
    ]);
    expect(said).toEqual([]);
  });
});

describe("RepCoach: the wrong arm", () => {
  const right = { side: "right" as const, startThreshold: 50 };
  it("lifting the left arm in a right-arm exercise: told which arm, and highlighted", () => {
    const c = new RepCoach();
    const said = run(c, [
      ...repeat({ phase: "ready", metric: 20, oppositeMetric: 20, ...right }, 20), // both resting
      ...repeat({ phase: "ready", metric: 20, oppositeMetric: 100, ...right }, 12), // left arm up
    ]);
    expect(said.map((s) => s[1])).toEqual(["That's your left arm. Rest it down and lift your right arm."]);
    expect(c.wrongArmNow).toBe(true);
  });

  it("v0.120.0 (run A-635414C9): a half-second flicker of the other arm isn't called", () => {
    const c = new RepCoach();
    const said = run(c, [
      ...repeat({ phase: "ready", metric: 20, oppositeMetric: 20, ...right }, 20),
      ...repeat({ phase: "ready", metric: 20, oppositeMetric: 100, ...right }, 5), // 0.5 s
      ...repeat({ phase: "ready", metric: 20, oppositeMetric: 20, ...right }, 20),
    ]);
    expect(said).toEqual([]);
  });

  it("v0.120.0 (run A-635414C9): the wrong arm again in the same set: which arm, as seen in the mirror", () => {
    const c = new RepCoach();
    const said = run(c, [
      ...repeat({ phase: "ready", metric: 20, oppositeMetric: 20, ...right }, 20),
      ...repeat({ phase: "ready", metric: 20, oppositeMetric: 100, ...right }, 12),
      ...repeat({ phase: "ready", metric: 20, oppositeMetric: 20, ...right }, 40),
      ...repeat({ phase: "ready", metric: 20, oppositeMetric: 100, ...right }, 12),
    ]);
    expect(said.map((s) => s[1])).toEqual([
      "That's your left arm. Rest it down and lift your right arm.",
      "Your right arm is the one on the right of the screen, like a mirror. Lift that one.",
    ]);
  });

  it("the other arm resting on the lap (already 50°) is not 'wrong'", () => {
    const c = new RepCoach();
    expect(run(c, repeat({ phase: "ready", metric: 45, oppositeMetric: 52, ...right }, 40))).toEqual([]);
  });

  it("both arms up is not called the wrong arm; v0.149.0: it is named as both up (\"Just your right arm\")", () => {
    const c = new RepCoach();
    const said = run(c, [
      ...repeat({ phase: "ready", metric: 20, oppositeMetric: 20, ...right }, 20),
      ...repeat({ phase: "lifting", metric: 100, oppositeMetric: 100, ...right }, 12),
    ]);
    expect(said.map((s) => s[1]).some((t) => t.includes("That's your left arm"))).toBe(false);
    expect(said.map((s) => s[1])).toContain("Just your right arm. Rest your left arm down.");
  });

  it("v0.155.0 (the run on 2026-12-27): side on, the hidden far knee follows the near one; no \"Just your left leg\" from it", () => {
    const leg = { side: "left" as const, startThreshold: 105, movement: "knee" as const };
    const frames = (hidden: boolean) => [
      ...repeat({ phase: "ready", metric: 80, oppositeMetric: 80, oppositeHidden: hidden, ...leg }, 20),
      ...repeat({ phase: "lifting", metric: 140, oppositeMetric: 130, oppositeHidden: hidden, ...leg }, 30),
    ];
    expect(run(new RepCoach(), frames(false)).map((s) => s[1])).toContain("Just your left leg. Rest your right leg down.");
    expect(run(new RepCoach(), frames(true)).map((s) => s[1]).some((t) => t.includes("Just your left leg"))).toBe(false);
  });
});

describe("RepCoach: the wrong arm, tried again and again", () => {
  const right = { side: "right" as const, startThreshold: 50 };
  // v0.120.0: from the second call the line says which arm as seen in the mirror.
  const wrongCall = (t: string) => t.includes("left arm") || t.includes("like a mirror");
  it("each new wrong lift is called out (not just the first)", () => {
    const c = new RepCoach();
    const lift = [
      ...repeat({ phase: "ready", metric: 20, oppositeMetric: 100, ...right }, 8),  // up 0.8 s
      ...repeat({ phase: "ready", metric: 20, oppositeMetric: 20, ...right }, 17),  // down 1.7 s
    ];
    const said = run(c, [...repeat({ phase: "ready", metric: 20, oppositeMetric: 20, ...right }, 20), ...lift, ...lift, ...lift]);
    expect(said.filter((s) => wrongCall(s[1])).length).toBe(3);
  });

  it("held up, the call repeats", () => {
    const c = new RepCoach();
    const said = run(c, [...repeat({ phase: "ready", metric: 20, oppositeMetric: 20, ...right }, 20), ...repeat({ phase: "ready", metric: 20, oppositeMetric: 100, ...right }, 100)]);
    expect(said.filter((s) => wrongCall(s[1])).length).toBeGreaterThanOrEqual(3);
  });

  it("backs off after three calls with no lift of the right arm, then calls again after 20 s (owner's run: every 2-4 s for minutes)", () => {
    const c = new RepCoach();
    const lift = [
      ...repeat({ phase: "ready", metric: 20, oppositeMetric: 100, ...right }, 8),
      ...repeat({ phase: "ready", metric: 20, oppositeMetric: 20, ...right }, 17),
    ];
    const lifts = Array.from({ length: 8 }, () => lift).flat(); // 8 wrong lifts in 20 s
    const said = run(c, [...repeat({ phase: "ready", metric: 20, oppositeMetric: 20, ...right }, 20), ...lifts]);
    expect(said.filter((s) => wrongCall(s[1])).length).toBe(3);
    const later = run(c, [...repeat({ phase: "ready", metric: 20, oppositeMetric: 20, ...right }, 20), ...lift], 2000 + 20 * 100 + lifts.length * 100 + 20000);
    expect(later.filter((s) => wrongCall(s[1])).length).toBe(1);
  });

  it("marks its line as a correction", () => {
    const c = new RepCoach();
    run(c, repeat({ phase: "ready", metric: 20, oppositeMetric: 20, ...right }, 20));
    let kind: string | null = null;
    for (let k = 0; k < 10; k++) { if (c.update({ ...base, ...right, phase: "ready", metric: 20, oppositeMetric: 100, nowMs: 2000 + k * 100 })) kind = c.lastKind; }
    expect(kind).toBe("wrongArm");
  });
});

describe("RepCoach: the wrong arm lifted at normal speed (owner's v0.6.0 run)", () => {
  const right = { side: "right" as const, startThreshold: 68.8 };
  it("the other arm rising smoothly from 55 to 116 over a second, at 30 frames a second, is called out", () => {
    const c = new RepCoach();
    const said: string[] = [];
    let t = 0;
    const step = (opp: number) => { const out = c.update({ ...base, ...right, phase: "ready", metric: 55, oppositeMetric: opp, nowMs: t }); t += 33; if (out) said.push(out); };
    for (let k = 0; k < 90; k++) step(55);                 // 3 s resting on the lap
    for (let k = 0; k <= 30; k++) step(55 + (61 * k) / 30); // up over 1 s
    for (let k = 0; k < 30; k++) step(116);                // held 1 s
    expect(said.filter((x) => x.includes("left arm")).length).toBeGreaterThanOrEqual(1);
  });

  it("a slow lift over three seconds is called out too", () => {
    const c = new RepCoach();
    const said: string[] = [];
    let t = 0;
    const step = (opp: number) => { const out = c.update({ ...base, ...right, phase: "ready", metric: 55, oppositeMetric: opp, nowMs: t }); t += 33; if (out) said.push(out); };
    for (let k = 0; k < 90; k++) step(55);
    for (let k = 0; k <= 90; k++) step(55 + (60 * k) / 90);
    for (let k = 0; k < 20; k++) step(115);
    expect(said.some((x) => x.includes("left arm"))).toBe(true);
  });

  it("small shifts of the resting arm (a few degrees) are not called out", () => {
    const c = new RepCoach();
    const said: string[] = [];
    let t = 0;
    for (let k = 0; k < 600; k++) {
      const opp = 55 + 6 * Math.sin(k / 20) + (k > 300 ? 8 : 0); // fidgeting, then settles 8° higher
      const out = c.update({ ...base, ...right, phase: "ready", metric: 55, oppositeMetric: opp, nowMs: t }); t += 33;
      if (out) said.push(out);
    }
    expect(said.some((x) => x.includes("left arm"))).toBe(false);
  });
});

describe("RepCoach: a camera dip in the resting arm (owner's v0.8.0 run A-A4D8281D)", () => {
  const right = { side: "right" as const, startThreshold: 75.5 };
  it("the left arm read ~10° for a second, then ~27°; back at its usual 48° it is not 'your left arm'", () => {
    const c = new RepCoach();
    const said: string[] = [];
    let t = 0;
    const step = (opp: number) => { const out = c.update({ ...base, ...right, phase: "ready", metric: 50, oppositeMetric: opp, nowMs: t }); t += 33; if (out) said.push(out); };
    for (let k = 0; k < 150; k++) step(45 + (k % 7) - 3);  // resting 42-48° for 5 s
    for (let k = 0; k < 30; k++) step(10 + (k % 4));        // the glitch: ~10° for 1 s
    for (let k = 0; k < 45; k++) step(27);                  // then ~27° for 1.5 s
    for (let k = 0; k < 150; k++) step(48 + (k % 5));       // back to 48-52°
    expect(said.some((x) => x.includes("left arm"))).toBe(false);
    expect(c.wrongArmNow).toBe(false);
  });

  // v0.16.1, run A-30156354: the patient lowers on their own; the coach only
  // speaks about lowering when there is something to say.
  it("arm lowered straight after the rep: nothing about lowering", () => {
    const c = new RepCoach();
    const said = run(c, [
      ...repeat({ phase: "holding", metric: 130, repCount: 0 }, 5),
      ...Array.from({ length: 10 }, (_, k) => ({ phase: "lowering", metric: 130 - k * 10, repCount: 1, startThreshold: 60 })),
      ...repeat({ phase: "ready", metric: 30, repCount: 1, startThreshold: 60 }, 10),
    ]);
    expect(said.map((x) => x[1])).toEqual([]);
  });

  it("arm still up after the rep counted: 'And down, slowly', once", () => {
    const c = new RepCoach();
    const said = run(c, [
      ...repeat({ phase: "holding", metric: 130, repCount: 0 }, 5),
      ...repeat({ phase: "lowering", metric: 128, repCount: 1, startThreshold: 60 }, 30),
    ]);
    expect(said.map((x) => x[1])).toEqual(["And down, slowly."]);
  });

  it("dropping the arm very fast twice running: ask for a slower lowering", () => {
    const c = new RepCoach();
    const drop = (n: number) => [
      ...repeat({ phase: "holding", metric: 130, repCount: n - 1, startThreshold: 60 }, 10),
      { phase: "lowering", metric: 90, repCount: n, startThreshold: 60 },
      ...repeat({ phase: "ready", metric: 20, repCount: n, startThreshold: 60 }, 10),
    ];
    const said = run(c, [...drop(1), ...drop(2)]);
    expect(said.map((x) => x[1])).toContain("Good. Try lowering it a little more slowly.");
  });

  it("abduction drifting in front: 'out to the side, not in front'", () => {
    const c = new RepCoach();
    const said = run(c, repeat({ phase: "lifting", metric: 80, wrongPlane: true, movement: "side", side: "right" } as any, 20));
    expect(said.map((x) => x[1])).toContain("Take your arm out to the side, not in front.");
  });
});

describe("v0.174.0: the mini squat's chest up", () => {
  it("leaning far forward at the bottom says the squat's own line, not the arm raise's", () => {
    const c = new RepCoach();
    const said = run(c, [...repeat({ phase: "lifting", metric: 30 }, 5), ...repeat({ phase: "holding", metric: 50, notUpright: true }, 40)]
      .map((f) => ({ ...f, movement: "squat" as const, side: "both" as const, target: 45, elbowBent: null, wrongPlane: null })));
    expect(said.map((s) => s[1])).toContain("Keep your chest up, and sit back rather than leaning forward.");
  });
});

describe("v0.175.0: Elbow to Knee", () => {
  it("the other knee coming up to the other elbow is called out by name", () => {
    const c = new RepCoach();
    const f = (opp: number) => ({ phase: "ready", metric: 3, oppositeMetric: opp, movement: "cross" as const, side: "right" as const, target: 60, startThreshold: 27, elbowBent: null, wrongPlane: null });
    const said = run(c, [...repeat(f(3), 30), ...repeat(f(70), 40)]);
    expect(said.map((s) => s[1])).toContain("That's your left knee. Lower it, and bring your right knee up to your left elbow.");
  });
  it("a hand dropped from behind the head: hands behind the head, said with the movement's own words", () => {
    const c = new RepCoach();
    const said = run(c, [...repeat({ phase: "lifting", metric: 30 }, 5), ...repeat({ phase: "holding", metric: 70, notUpright: true }, 40)]
      .map((x) => ({ ...x, movement: "cross" as const, side: "right" as const, target: 60, elbowBent: null, wrongPlane: null })));
    expect(said.map((s) => s[1])).toContain("Keep your hands behind your head, elbows out wide.");
  });
});
