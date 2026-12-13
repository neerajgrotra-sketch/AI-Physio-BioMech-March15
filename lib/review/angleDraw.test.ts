import { describe, it, expect } from "vitest";
import { panelSide, torsoX, SIDE_SWITCH, type Pt } from "@/lib/review/angleDraw";

const box = { x: 0, w: 1000 };
const body = (cx: number, handX: number) => new Map<string, Pt>([
  ["left_shoulder", { x: cx - 80, y: 300, ok: true }], ["right_shoulder", { x: cx + 80, y: 300, ok: true }],
  ["left_hip", { x: cx - 60, y: 600, ok: true }], ["right_hip", { x: cx + 60, y: 600, ok: true }],
  ["left_wrist", { x: handX, y: 100, ok: true }],
]);

describe("the live angle panel's side (v0.87.2, run A-25DE63B1)", () => {
  it("reads the torso only, not the raised hand", () => {
    expect(torsoX(body(480, 900))).toBe(480);
    expect(torsoX(new Map())).toBeNull();
  });

  it("stays put while a patient near the middle lifts one arm, then the other", () => {
    let side = panelSide(null, torsoX(body(470, 470)), box);
    expect(side).toBe("right");
    // Each lift sways the torso a little across the middle: the panel doesn't move.
    for (const cx of [520, 480, 540, 460, 510]) side = panelSide(side, torsoX(body(cx, cx + 300)), box);
    expect(side).toBe("right");
  });

  it("moves once the patient has clearly moved over, and keeps its side when nobody is seen", () => {
    let side = panelSide("right", 500 + box.w * (SIDE_SWITCH + 0.02), box);
    expect(side).toBe("left");
    side = panelSide(side, null, box);
    expect(side).toBe("left");
    expect(panelSide(null, null, box)).toBe("left");
  });
});
