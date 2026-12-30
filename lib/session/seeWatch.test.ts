import { describe, it, expect } from "vitest";
import { existsSync } from "fs";
import { SeeWatch, neededFor, neededForSlug, seeSpecFor, TIP_LINES, BETTER_LINE, skipLine, retryLine, type SeeFrame, type Pt } from "./seeWatch";
import { loadRecording } from "../testing/loadRecording";
import { REC_LANDMARKS, FLAG } from "../testing/recording";

// A patient facing the camera: shoulders at y .3, hips at y .6 (torso .3), arms down.
const body = (o: { shift?: number; torso?: number; score?: number; armsAt?: number } = {}): Record<string, Pt> => {
  const dx = o.shift ?? 0, tor = o.torso ?? 0.3, sc = o.score ?? 0.95, ax = o.armsAt ?? 0;
  return {
    left_shoulder: { x: 0.58 + dx, y: 0.3, score: 0.99 }, right_shoulder: { x: 0.42 + dx, y: 0.3, score: 0.99 },
    left_hip: { x: 0.55 + dx, y: 0.3 + tor, score: 0.99 }, right_hip: { x: 0.45 + dx, y: 0.3 + tor, score: 0.99 },
    left_elbow: { x: 0.62 + dx + ax, y: 0.45, score: sc }, right_elbow: { x: 0.38 + dx - ax, y: 0.45, score: sc },
    left_wrist: { x: 0.63 + dx + ax, y: 0.58, score: sc }, right_wrist: { x: 0.37 + dx - ax, y: 0.58, score: sc },
  };
};
const need = neededFor("upper", ["left", "right"]);
/** Feeds frames at 30 a second from t0 for ms; `lm(t)` gives each frame's points. */
function feed(w: SeeWatch, t0: number, ms: number, lm: (t: number) => Record<string, Pt> | null, extra: Partial<SeeFrame> = {}) {
  const evs: { t: number; e: ReturnType<SeeWatch["update"]>[number] }[] = [];
  for (let t = t0; t < t0 + ms; t += 33) for (const e of w.update({ t, active: true, lm: lm(t), needed: need, ...extra })) evs.push({ t, e });
  return evs;
}

describe("SeeWatch (v0.136.0: when Leena can't see the patient)", () => {
  it("stays quiet for a clear picture", () => {
    const w = new SeeWatch();
    expect(feed(w, 0, 120000, () => body())).toEqual([]);
    expect(w.lost).toBe(0);
  });

  it("gives one tip for points slipping off to one side, then 'That's better' once it clears", () => {
    const w = new SeeWatch();
    feed(w, 0, 5000, () => body());
    // The patient's right arm (the picture's left) is lost against furniture: faint and far out to the left.
    const slipping = () => ({ ...body(), right_elbow: { x: 0.1, y: 0.5, score: 0.2 }, right_wrist: { x: 0.05, y: 0.62, score: 0.2 } });
    const evs = feed(w, 5000, 20000, slipping);
    const tips = evs.filter((x) => x.e.kind === "tip");
    expect(tips.length).toBe(1);
    expect(tips[0].e).toMatchObject({ cause: "side_right", line: TIP_LINES.side_right, n: 1 });
    // About 8 s after the trouble began (it needs a quarter of a 10 s window bad first).
    expect(tips[0].t).toBeGreaterThan(5000 + 8000);
    expect(tips[0].t).toBeLessThan(5000 + 12000);
    const after = feed(w, 25000, 15000, () => body());
    expect(after.map((x) => x.e)).toEqual([{ kind: "better", line: BETTER_LINE }]);
  });

  it("the other side, and a dark picture, give their own tips; at most two", () => {
    const w = new SeeWatch();
    feed(w, 0, 5000, () => body(), { brightness: 40 });
    const slipping = () => ({ ...body(), left_elbow: { x: 0.92, y: 0.5, score: 0.2 }, left_wrist: { x: 0.95, y: 0.62, score: 0.2 } });
    const tips = feed(w, 5000, 40000, slipping, { brightness: 40 }).filter((x) => x.e.kind === "tip").map((x) => x.e);
    expect(tips.map((e) => (e as { cause: string }).cause)).toEqual(["side_left", "dark"]);
  });

  it("asks a small patient to step closer, else for more light", () => {
    const small = new SeeWatch();
    feed(small, 0, 5000, () => body({ torso: 0.12 }));
    const faint = (t: number) => ({ ...body({ torso: 0.12 }), left_wrist: { x: 0.63, y: 0.42, score: 0.2 }, right_wrist: { x: 0.37, y: 0.42, score: 0.2 } });
    const a = feed(small, 5000, 15000, faint).find((x) => x.e.kind === "tip")!.e;
    expect(a).toMatchObject({ cause: "closer" });
    const w = new SeeWatch();
    feed(w, 0, 5000, () => body());
    const faint2 = () => ({ ...body(), left_wrist: { x: 0.63, y: 0.58, score: 0.2 }, right_wrist: { x: 0.37, y: 0.58, score: 0.2 } });
    expect(feed(w, 5000, 15000, faint2).find((x) => x.e.kind === "tip")!.e).toMatchObject({ cause: "light" });
  });

  it("skips after 45 s it couldn't see them, once", () => {
    const w = new SeeWatch();
    feed(w, 0, 5000, () => body());
    const evs = feed(w, 5000, 90000, () => ({ ...body(), left_wrist: { x: 0.63, y: 0.58, score: 0.1 }, right_wrist: { x: 0.37, y: 0.58, score: 0.1 } }));
    const skips = evs.filter((x) => x.e.kind === "skip");
    expect(skips.length).toBe(1);
    expect((skips[0].e as { lostMs: number }).lostMs).toBeGreaterThanOrEqual(45000);
    expect(evs.filter((x) => x.e.kind === "tip").length).toBe(2);
  });

  it("follows the settings", () => {
    const w = new SeeWatch({ tipAfterMs: 3000, maxTips: 1, skipAfterMs: 20000 });
    feed(w, 0, 5000, () => body());
    const evs = feed(w, 5000, 40000, () => ({ ...body(), left_wrist: { x: 0.63, y: 0.58, score: 0.1 }, right_wrist: { x: 0.37, y: 0.58, score: 0.1 } }));
    expect(evs.filter((x) => x.e.kind === "tip").length).toBe(1);
    expect(evs.find((x) => x.e.kind === "skip")!.t).toBeLessThan(5000 + 30000);
  });

  it("counts a slip from the person check, and a torso that jumps", () => {
    const w = new SeeWatch();
    feed(w, 0, 5000, () => body());
    expect(feed(w, 5000, 15000, () => body(), { slip: true }).some((x) => x.e.kind === "tip")).toBe(true);
    const j = new SeeWatch();
    feed(j, 0, 5000, () => body());
    expect(j.judge({ t: 6000, active: true, needed: need, lm: body({ torso: 0.15 }) }).bad).toBe(true);
  });

  it("is not fooled by stepping back, a resting arm, points off the picture or a tilted shoulder line", () => {
    const w = new SeeWatch();
    feed(w, 0, 5000, () => body());
    // Stepped back: everything smaller together.
    const back: Record<string, Pt> = {};
    for (const [k, p] of Object.entries(body())) back[k] = { x: 0.5 + (p.x - 0.5) * 0.6, y: 0.3 + (p.y - 0.3) * 0.6, score: p.score };
    expect(w.judge({ t: 6000, active: true, needed: need, lm: back }).bad).toBe(false);
    // A one-arm raise: the resting right arm is faint, and isn't needed.
    const oneArm = neededFor("upper", ["left"]);
    expect(w.judge({ t: 6000, active: true, needed: oneArm, lm: { ...body(), right_elbow: { x: 0.38, y: 0.45, score: 0.1 }, right_wrist: { x: 0.37, y: 0.58, score: 0.1 } } }).bad).toBe(false);
    // Hands past the top of the picture: framing, not a lost body.
    expect(w.judge({ t: 6000, active: true, needed: need, lm: { ...body(), left_wrist: { x: 0.63, y: -0.05, score: 0.1 }, right_wrist: { x: 0.37, y: -0.05, score: 0.1 } } }).bad).toBe(false);
    // A side bend: the shoulder line tilts 40 degrees.
    const tilt = { ...body(), left_shoulder: { x: 0.56, y: 0.25, score: 0.99 }, right_shoulder: { x: 0.44, y: 0.35, score: 0.99 } };
    expect(w.judge({ t: 6000, active: true, needed: need, lm: tilt }).bad).toBe(false);
  });

  it("side on, one of the two legs is enough", () => {
    const legs = neededFor("lower", ["left", "right"]);
    const w = new SeeWatch();
    const lm = { left_hip: { x: 0.5, y: 0.5, score: 0.9 }, left_knee: { x: 0.6, y: 0.5, score: 0.9 }, left_ankle: { x: 0.6, y: 0.8, score: 0.9 },
      right_hip: { x: 0.5, y: 0.5, score: 0.2 }, right_knee: { x: 0.6, y: 0.5, score: 0.1 }, right_ankle: { x: 0.6, y: 0.8, score: 0.1 } };
    expect(w.judge({ t: 0, active: true, needed: legs, lm }).bad).toBe(false);
    expect(w.judge({ t: 0, active: true, needed: legs, lm: { ...lm, left_knee: { x: 0.6, y: 0.5, score: 0.1 }, left_ankle: { x: 0.6, y: 0.8, score: 0.1 } } }).bad).toBe(true);
  });

  it("doesn't watch outside an exercise under way, and starts afresh after a pause", () => {
    const w = new SeeWatch();
    feed(w, 0, 5000, () => body());
    const faint = () => ({ ...body(), left_wrist: { x: 0.63, y: 0.58, score: 0.1 }, right_wrist: { x: 0.37, y: 0.58, score: 0.1 } });
    expect(feed(w, 5000, 30000, faint, { active: false })).toEqual([]);
    // 7 s of trouble, a 10 s pause (the placement check), 7 s more: never 8 s in a row, so no tip.
    feed(w, 35000, 7000, faint);
    feed(w, 42000, 10000, faint, { active: false });
    expect(feed(w, 52000, 7000, faint).filter((x) => x.e.kind === "tip")).toEqual([]);
  });

  it("needs each exercise's own points: the working arm, a side bend's reaching arm, the measured leg", () => {
    expect(neededForSlug("shoulder_flexion_left")).toEqual(neededFor("upper", ["left"]));
    expect(neededForSlug("standing_side_bend_right")).toEqual(neededFor("upper", ["left"]));
    expect(neededForSlug("standing_side_bend_left")).toEqual(neededFor("upper", ["right"]));
    expect(neededForSlug("knee_extension_right")).toEqual(["right_hip", "right_knee", "right_ankle"]);
    expect(neededForSlug("knee_extension_bilateral")).toHaveLength(6);
    expect(neededForSlug("shoulder_abduction_bilateral")).toEqual(neededFor("upper", ["left", "right"]));
  });

  it("says sorry when it skips, and names the exercise for the retry", () => {
    expect(skipLine("Side Bend Right", true)).toMatch(/sorry.*Side Bend Right.*once more at the end/);
    expect(skipLine("Side Bend Right", false)).toMatch(/physio/);
    expect(retryLine("Side Bend Right")).toMatch(/Before we finish.*Side Bend Right/);
  });

  // The session that asked for this: Side Bend Right in run A-A80A615E (recordings stay off git; runs when present).
  const REC = "lib/testing/recordings/A-A80A615E-6-standing_side_bend_right.json.gz";
  it.runIf(existsSync(REC))("in run A-A80A615E's side bend, asks the patient to step away from what's on their right", () => {
    const rec = loadRecording(REC) as unknown as { frames: number[][] };
    const w = new SeeWatch();
    const evs: { t: number; kind: string; cause?: string }[] = [];
    for (const fr of rec.frames) {
      const flags = fr[1];
      const lm: Record<string, Pt> = {};
      if (flags & FLAG.person) REC_LANDMARKS.forEach((k, i) => { const s = fr[6 + i * 3]; if (s >= 0) lm[k] = { x: fr[4 + i * 3] / 1e4, y: fr[5 + i * 3] / 1e4, score: s / 100 }; });
      const active = !!(flags & FLAG.positioned) && !(flags & FLAG.frozen) && !(flags & FLAG.repHold);
      for (const e of w.update({ t: fr[0], active, lm: flags & FLAG.person ? lm : null, needed: neededFor("upper", ["left"]), slip: !!(flags & FLAG.people) }))
        evs.push({ t: fr[0], kind: e.kind, cause: "cause" in e ? e.cause : undefined });
    }
    const tip = evs.find((e) => e.kind === "tip")!;
    expect(tip).toMatchObject({ cause: "side_right" });
    // Within about 15 s of the tracker first leaving her body (66 s in).
    expect(tip.t).toBeLessThan(85000);
  });
});

// v0.165.1 (run A-38ECBED2): the alternating side bend skipped twice for "can't see you" with tracking 96% sure: both
// arms were required, and the arm hanging by the side reads faintly. Side on, curls gave false "more light" tips.
describe("what the watch looks at (v0.165.1)", () => {
  it("alternating side bend: either arm is enough; one-sided: the reaching arm, as before", () => {
    expect(seeSpecFor("standing_side_bend_alternating")).toMatchObject({ facing: true, eitherArm: true });
    expect(seeSpecFor("standing_side_bend_right")).toMatchObject({ needed: neededFor("upper", ["left"]), facing: true, eitherArm: false });
    expect(seeSpecFor("shoulder_abduction_bilateral")).toMatchObject({ needed: neededFor("upper", ["left", "right"]), eitherArm: false });
  });
  it("a faint hanging arm is no trouble in the alternating side bend, but both arms faint still are", () => {
    const spec = seeSpecFor("standing_side_bend_alternating");
    const hang = () => { const b = body(); b.left_elbow.score = 0.2; b.left_wrist.score = 0.2; return b; };
    const w = new SeeWatch();
    expect(feed(w, 0, 90000, hang, spec)).toEqual([]);
    const v = new SeeWatch();
    const kinds = feed(v, 0, 90000, () => body({ score: 0.2 }), spec).map((x) => x.e.kind);
    expect(kinds).toContain("tip");
    expect(kinds).toContain("skip");
  });
  it("curls are watched side on: the near arm's points, the better-seen side enough", () => {
    expect(seeSpecFor("elbow_flexion_right")).toEqual({ needed: ["right_shoulder", "right_hip", "right_elbow", "right_wrist"], facing: false, eitherArm: false });
    const both = seeSpecFor("elbow_flexion_bilateral");
    expect(both.facing).toBe(false);
    // Side on, the far arm hidden behind the body: no trouble.
    const w = new SeeWatch();
    const far = () => { const b = body(); b.left_elbow.score = 0.1; b.left_wrist.score = 0.1; return b; };
    expect(feed(w, 0, 90000, far, both)).toEqual([]);
  });
  const rec = "lib/testing/recordings/A-38ECBED2-10-standing_side_bend_alternating.json.gz";
  it.runIf(existsSync(rec))("the run's last side bend: no tips or skip now", () => {
    const r = loadRecording(rec);
    const w = new SeeWatch(); const kinds: string[] = [];
    const N = REC_LANDMARKS.length;
    for (const row of r.frames) {
      const lm: Record<string, Pt> = {};
      REC_LANDMARKS.forEach((k, i) => { const sc = row[4 + i * 3 + 2]; if (sc >= 0) lm[k] = { x: row[4 + i * 3] / 1e4, y: row[4 + i * 3 + 1] / 1e4, score: sc / 100 }; });
      const active = (row[1] & FLAG.positioned) !== 0 && (row[1] & FLAG.repHold) === 0;
      for (const e of w.update({ t: row[0], active, lm, ...seeSpecFor(r.slug) })) kinds.push(e.kind);
      void N;
    }
    expect(kinds).toEqual([]);
  });
});

