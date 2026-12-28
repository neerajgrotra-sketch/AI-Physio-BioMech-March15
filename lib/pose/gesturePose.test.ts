// docs/LEENA_SKELETON.md, PR D: Leena's gestures from the move library.
import { describe, expect, it } from "vitest";
import { GESTURES, gesturePose } from "./gesturePose";
import { getAngle } from "./moves";
import { SEATED, STANDING, pointsOf } from "./skeleton";
import { cheerAt, gestureAt, noAt, waveAt, WAVE_MS } from "@/lib/coach/leena";

const key = (m: { keys: { pose: object }[] }, i: number) => m.keys[i].pose as Parameters<typeof getAngle>[0];

describe("Leena's gestures from moves", () => {
  it("each gesture's move loads and starts and ends at rest", () => {
    for (const g of Object.values(GESTURES)) {
      const m = g.move;
      expect(m.keys.length).toBeGreaterThanOrEqual(3);
      expect(getAngle(m.keys[0].pose, "r.elbowFlex")).toBe(getAngle(m.keys[m.keys.length - 1].pose, "r.elbowFlex"));
    }
  });

  it("nothing on: the body rests, standing or seated", () => {
    expect(gesturePose({ seated: false })).toEqual({ ...STANDING, r: { ...STANDING.r }, l: { ...STANDING.l } });
    expect(gesturePose({ seated: true }).r).toEqual(SEATED.r);
  });

  it("the wave: hand up on the right, the forearm rocking between the move's two keys", () => {
    const w = GESTURES.wave;
    const a = gesturePose({ seated: false, wave: { lift: 1, swing: -1 } });
    const b = gesturePose({ seated: false, wave: { lift: 1, swing: 1 } });
    expect(getAngle(a, "r.elbowFlex")).toBeCloseTo(getAngle(key(w.move, w.a), "r.elbowFlex"), 6);
    expect(getAngle(b, "r.elbowFlex")).toBeCloseTo(getAngle(key(w.move, w.b), "r.elbowFlex"), 6);
    expect(getAngle(a, "l.shoulderAbd")).toBe(STANDING.l?.shoulderAbd ?? 0);
    const up = pointsOf(gesturePose({ seated: false, wave: waveAt(WAVE_MS / 2) }));
    expect(up.wr.r.y).toBeLessThan(up.sh.r.y);   // the hand above the shoulder
    expect(up.wr.r.x).toBeGreaterThan(up.sh.r.x); // out on her right
  });

  it("no, no: the wag on the left arm is the mirror image of the right-handed wave", () => {
    const n = noAt(600);
    const l = pointsOf(gesturePose({ seated: false, wave: { lift: n.lift, swing: n.swing }, waveArm: "l", headShake: n.shake }));
    const r = pointsOf(gesturePose({ seated: false, wave: { lift: n.lift, swing: n.swing } }));
    expect(l.wr.l.x).toBeCloseTo(-r.wr.r.x, 6);
    expect(l.wr.l.y).toBeCloseTo(r.wr.r.y, 6);
  });

  it("the point: the right arm out level toward the picture; the talking hands give way", () => {
    const b = pointsOf(gesturePose({ seated: false, point: 1, gesture: gestureAt(0, 1) }));
    expect(Math.abs(b.wr.r.y - b.sh.r.y)).toBeLessThan(0.15);
    expect(b.wr.r.x - b.sh.r.x).toBeGreaterThan(0.9);
  });

  it("the cheer: hands meet for a clap, then both arms up", () => {
    const clap = pointsOf(gesturePose({ seated: false, cheer: cheerAt(0) }));
    expect(Math.abs(clap.wr.r.x - clap.wr.l.x)).toBeLessThan(0.25);
    const up = pointsOf(gesturePose({ seated: false, cheer: cheerAt(2400) }));
    for (const k of ["r", "l"] as const) expect(up.wr[k].y).toBeLessThan(up.head.y);
  });

  it("talking hands: both forearms up in front while she speaks, at rest when quiet", () => {
    const t = pointsOf(gesturePose({ seated: false, gesture: { r: 1, l: 1, t: 500 } }));
    for (const k of ["r", "l"] as const) { expect(t.wr[k].y).toBeLessThan(t.el[k].y); expect(t.wr[k].z).toBeGreaterThan(0.2); }
    const q = gesturePose({ seated: false, gesture: { r: 0, l: 0, t: 500 } });
    for (const j of ["shoulderFlex", "shoulderAbd", "shoulderER", "elbowFlex"] as const) expect(q.r?.[j] ?? 0).toBeCloseTo(STANDING.r?.[j] ?? 0, 6);
  });
});
