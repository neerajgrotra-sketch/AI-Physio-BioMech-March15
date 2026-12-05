import { describe, expect, it } from "vitest";
import type { PoseFrame } from "@/lib/types/pose";
import { DOWN_MS, HandRaise, RAISE_MS, TwoChoiceRaise, handsUp } from "./handRaise";

// A person facing the camera, shoulders at y 0.4, nose at 0.3. `l`/`r`: where each hand is.
type Hand = "down" | "up" | "face" | "chest" | "clasp" | "heart" | "chin" | "cheek";
function frame(l: Hand = "down", r: Hand = "down", present = true): PoseFrame {
  const p = (x: number, y: number) => ({ x, y, score: 0.9 });
  const arm = (side: "left" | "right", h: Hand) => {
    const x = side === "left" ? 0.58 : 0.42;
    if (h === "up") return { e: p(x, 0.3), w: p(x, 0.18) };
    if (h === "face") return { e: p(x, 0.5), w: p(0.5, 0.31) }; // hand at the chin: elbow below the shoulder
    // v0.45.1 (run A-F5D18BAB): a chin resting on a hand, elbow on the table; a hand against the cheek.
    if (h === "chin") return { e: p(side === "left" ? 0.55 : 0.45, 0.56), w: p(side === "left" ? 0.52 : 0.48, 0.39) };
    if (h === "cheek") return { e: p(x, 0.52), w: p(side === "left" ? 0.555 : 0.445, 0.33) };
    if (h === "chest") return { e: p(x, 0.55), w: p(x, 0.42) }; // a natural raise: hand up in front of the chest
    if (h === "clasp") return { e: p(x, 0.58), w: p(side === "left" ? 0.51 : 0.49, 0.47) }; // hands together
    if (h === "heart") return { e: p(x, 0.6), w: p(side === "left" ? 0.44 : 0.56, 0.45) }; // hand across the chest
    return { e: p(x, 0.55), w: p(x, 0.7) };
  };
  const L = arm("left", l), R = arm("right", r);
  return {
    timestamp: 0, personDetected: present, sourceWidth: 1280, sourceHeight: 720,
    landmarks: {
      nose: p(0.5, 0.3), left_shoulder: p(0.58, 0.4), right_shoulder: p(0.42, 0.4),
      left_elbow: L.e, right_elbow: R.e, left_wrist: L.w, right_wrist: R.w,
    } as PoseFrame["landmarks"],
  };
}

describe("hand raise (v0.35.0)", () => {
  it("a chin or cheek resting on a hand isn't a raise (v0.45.1, run A-F5D18BAB)", () => {
    expect(handsUp(frame("chin"))).toBe(0);
    expect(handsUp(frame("down", "chin"))).toBe(0);
    expect(handsUp(frame("cheek"))).toBe(0);
    expect(handsUp(frame("chest"))).toBe(1);
  });

  it("with needDown, a hand already up must come down first; nothing fills until the question is heard (v0.45.1)", () => {
    const h = new HandRaise(true);
    let raised = false;
    // A hand held up from before the question: never counts.
    for (let t = 0; t <= 3 * RAISE_MS; t += 50) raised ||= h.update(t, frame("up"), t > 500).raised;
    expect(raised).toBe(false);
    // Down for a moment, then up again: counts.
    for (let t = 3 * RAISE_MS + 50; t <= 3 * RAISE_MS + 500; t += 50) h.update(t, frame(), true);
    for (let t = 3 * RAISE_MS + 550; t <= 5 * RAISE_MS; t += 50) raised ||= h.update(t, frame("up"), true).raised;
    expect(raised).toBe(true);
    // Not listening yet: the ring stays empty.
    const g = new HandRaise(true);
    for (let t = 0; t <= 400; t += 50) g.update(t, frame(), false);
    expect(g.update(450, frame("up"), false).progress).toBe(0);
  });

  it("counts hands clearly above the head, not a hand at the face", () => {
    expect(handsUp(frame())).toBe(0);
    expect(handsUp(frame("up"))).toBe(1);
    expect(handsUp(frame("up", "up"))).toBe(2);
    expect(handsUp(frame("face"))).toBe(0);
    expect(handsUp(frame("up", "down", false))).toBe(0);
  });

  it("counts a natural raise in front of the chest, not clasped hands or a hand on the heart (v0.44.5)", () => {
    expect(handsUp(frame("chest"))).toBe(1);
    expect(handsUp(frame("chest", "chest"))).toBe(2);
    expect(handsUp(frame("down", "chest"))).toBe(1);
    expect(handsUp(frame("clasp", "clasp"))).toBe(0);
    expect(handsUp(frame("heart"))).toBe(0);
    expect(handsUp(frame("down", "heart"))).toBe(0);
    const low = frame("chest");
    low.landmarks.left_wrist = { x: 0.58, y: 0.53, score: 0.9 }; // only at the belly: not raised
    low.landmarks.left_elbow = { x: 0.58, y: 0.65, score: 0.9 };
    expect(handsUp(low)).toBe(0);
  });

  it("counts a raised arm whose hand is off the top of the picture (elbow well above the shoulder)", () => {
    const f = frame("up");
    f.landmarks.left_wrist = { x: 0.58, y: -0.02, score: 0.1 }; // not seen
    f.landmarks.left_elbow = { x: 0.58, y: 0.22, score: 0.9 };
    expect(handsUp(f)).toBe(1);
    const g = frame();
    g.landmarks.left_elbow = { x: 0.62, y: 0.36, score: 0.9 }; // just above the shoulder, hand down: no
    expect(handsUp(g)).toBe(0);
  });

  it("needs the hand held up for RAISE_MS, once", () => {
    const h = new HandRaise();
    let raisedAt: number | null = null;
    for (let t = 0; t <= RAISE_MS + 500; t += 50) if (h.update(t, frame("up")).raised) raisedAt ??= t;
    expect(raisedAt).toBeGreaterThanOrEqual(RAISE_MS);
    expect(raisedAt).toBeLessThan(RAISE_MS + 100);
    let again = false;
    for (let t = RAISE_MS + 600; t < 2 * RAISE_MS + 800; t += 50) again ||= h.update(t, frame("up")).raised;
    expect(again).toBe(false);
  });

  it("a quick wave doesn't count, and a short blip doesn't restart it", () => {
    const h = new HandRaise();
    let raised = false;
    for (let t = 0; t < 800; t += 50) raised ||= h.update(t, frame("up")).raised;
    for (let t = 800; t < 1500; t += 50) raised ||= h.update(t, frame()).raised;
    expect(raised).toBe(false);
    const g = new HandRaise();
    let done = false;
    for (let t = 0; t <= RAISE_MS + 200; t += 50) done ||= g.update(t, t === 700 ? frame() : frame("up")).raised;
    expect(done).toBe(true);
  });
});

describe("two-choice question (good / hard)", () => {
  it("a hand raised in front of the chest answers good", () => {
    const q = new TwoChoiceRaise();
    let picked = null;
    for (let t = 0; t < 500; t += 50) q.update(t, frame(), false); // hands down while the question is asked
    for (let t = 500; t <= RAISE_MS + 700; t += 50) picked ??= q.update(t, frame("down", "chest"), true).picked;
    expect(picked).toBe("good");
  });

  it("a raised hand answers good", () => {
    const q = new TwoChoiceRaise();
    let picked = null;
    for (let t = 0; t < 500; t += 50) q.update(t, frame(), false); // hands down while the question is asked
    for (let t = 500; t <= RAISE_MS + 700; t += 50) picked ??= q.update(t, frame("up"), true).picked;
    expect(picked).toBe("good");
  });

  it("hands kept down in view answer hard after DOWN_MS", () => {
    const q = new TwoChoiceRaise();
    let picked = null, at = 0;
    for (let t = 0; t <= DOWN_MS + 500 && !picked; t += 100) { picked = q.update(t, frame(), true).picked; at = t; }
    expect(picked).toBe("hard");
    expect(at).toBeGreaterThanOrEqual(DOWN_MS);
  });

  it("nothing counts before the question is asked, or while nobody is in view", () => {
    const q = new TwoChoiceRaise();
    for (let t = 0; t <= DOWN_MS + 2000; t += 100) expect(q.update(t, frame(), false).picked).toBeNull();
    const r = new TwoChoiceRaise();
    for (let t = 0; t <= DOWN_MS + 2000; t += 100) expect(r.update(t, frame("down", "down", false), true).picked).toBeNull();
  });
});
