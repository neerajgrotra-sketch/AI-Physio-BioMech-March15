import { describe, expect, it } from "vitest";
import { GuideTrack, GUIDE_EVERY_MS, tracksFor, unfold, VoiceTrack, type GuideState } from "./sessionTrack";

const st = (o: Partial<GuideState> = {}): GuideState => ({
  arm: 10, movement: "forward", target: 90, seated: true, side: "right", yaw: 40, caption: "Watch me first", shown: true, ...o,
});

describe("VoiceTrack", () => {
  it("keeps when each line started, when its sound began and when it ended or was cut", () => {
    const v = new VoiceTrack();
    v.said(1000, "intro", "Lift your right arm.");
    v.sound(1600);
    v.end(4000);
    v.said(4400, "coach", "And again.");
    v.end(4500, true);
    expect(v.all()).toEqual([
      { t: 1000, s: 1600, e: 4000, src: "intro", text: "Lift your right arm." },
      { t: 4400, e: 4500, src: "coach", text: "And again.", cut: true },
    ]);
  });
  it("a sound or an end with no line in progress is ignored; a new line closes a lost one", () => {
    const v = new VoiceTrack();
    v.sound(10); v.end(20);
    v.said(100, "rep", "Good."); v.said(900, "rep", "Lovely.");
    expect(v.all()[0].e).toBe(900);
    expect(v.all()).toHaveLength(2);
  });
});

describe("GuideTrack", () => {
  it("samples at most every 100 ms and stores strings only when they change", () => {
    const g = new GuideTrack();
    g.sample(0, st());
    g.sample(50, st({ arm: 20 }));                       // too soon
    g.sample(GUIDE_EVERY_MS, st({ arm: 30 }));
    g.sample(2 * GUIDE_EVERY_MS, st({ arm: 40, caption: "Higher…" }));
    const s = g.allSamples();
    expect(s).toHaveLength(3);
    expect(s[0]).toMatchObject({ t: 0, a: 10, caption: "Watch me first", movement: "forward", shown: true });
    expect(s[1]).toEqual({ t: 100, a: 30, y: 40 });
    expect(s[2]).toEqual({ t: 200, a: 40, y: 40, caption: "Higher…" });
    expect(unfold(s)[1]).toMatchObject({ arm: 30, caption: "Watch me first", seated: true });
  });
  it("gestures are kept once per start", () => {
    const g = new GuideTrack();
    g.gesture(500, "no"); g.gesture(500, "no"); g.gesture(3000, "cheer");
    expect(g.allGestures()).toEqual([{ t: 500, g: "no" }, { t: 3000, g: "cheer" }]);
  });
});

describe("tracksFor (one exercise's window, relative to its recording)", () => {
  it("keeps lines overlapping the window and restates the guide's state at its start", () => {
    const v = new VoiceTrack();
    v.said(9000, "greeting", "Hello."); v.end(9500);                  // before: gone
    v.said(9800, "intro", "Now your left arm."); v.sound(9900); v.end(10400); // overlaps the start
    v.said(12000, "rep", "Good."); v.end(12500);
    v.said(30000, "intro", "Next one."); v.end(30500);                // after: gone
    const g = new GuideTrack();
    g.sample(5000, st({ caption: "Earlier" }));
    g.sample(11000, st({ arm: 80, caption: "Earlier" }));
    g.gesture(13000, "no");
    const t = tracksFor(v.all(), g.allSamples(), g.allGestures(), 10000, 20000);
    expect(t.voice.map((l) => l.text)).toEqual(["Now your left arm.", "Good."]);
    expect(t.voice[0]).toMatchObject({ t: -200, s: -100, e: 400 });
    expect(t.guide[0]).toMatchObject({ t: 0, a: 10, caption: "Earlier", movement: "forward" });
    expect(unfold(t.guide)[1]).toMatchObject({ t: 1000, arm: 80, caption: "Earlier" });
    expect(t.gestures).toEqual([{ t: 3000, g: "no" }]);
  });
});
