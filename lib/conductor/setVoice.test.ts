import { describe, expect, it } from "vitest";
import { SetVoice, HOLD_FINISH_MS, repCueOf, REMARK_AFTER_MS, REMARK_PAUSE_MS, type SetMoment, type RepPhase } from "./setVoice";

const m = (now: number, phase: RepPhase, o: Partial<SetMoment> = {}): SetMoment =>
  ({ now, inSet: true, phase, held: false, voiceBusy: false, exercise: 0, ...o });

describe("SetVoice: the conductor's say during a set", () => {
  it("says a cue only in its moment, and drops it when the moment passed", () => {
    const v = new SetVoice();
    v.propose({ kind: "cue", text: "A little higher.", phases: ["lifting"] }, 0);
    expect(v.step(m(0, "lifting", { voiceBusy: true }))).toBeNull(); // waits for quiet
    expect(v.step(m(400, "ready"))).toBeNull();                        // arm down: not now
    expect(v.step(m(2000, "ready"))).toBeNull();                       // and gone
    expect(v.has("cue")).toBe(false);
    expect(v.takeEvents().at(-1)).toMatchObject({ what: "dropped", why: "its moment passed" });
  });

  it("asks again right before playing: a line handed over is dropped if the patient moved on", () => {
    const v = new SetVoice();
    v.propose({ kind: "cue", text: "A little higher.", phases: ["lifting"] }, 0);
    const out = v.step(m(0, "lifting"))!;
    expect(out.line.text).toBe("A little higher.");
    expect(out.stillWanted()).toBe(true);
    v.step(m(300, "ready"));
    expect(out.stillWanted()).toBe(false);
  });

  it("picks the highest rank: a correction before praise before a remark", () => {
    const v = new SetVoice();
    v.propose({ kind: "remark", text: "Nice and steady." }, 0);
    v.propose({ kind: "praise", text: "Good, that's 3." }, 0);
    v.propose({ kind: "correction", text: "That's your left arm." }, 0);
    expect(v.step(m(0, "ready"))!.line.kind).toBe("correction");
    expect(v.step(m(100, "ready"))!.line.kind).toBe("praise");
  });

  it("corrections, the hold and praise may cut; a cue waits for quiet", () => {
    const v = new SetVoice();
    v.propose({ kind: "cue", text: "Keep your arm straight." }, 0);
    expect(v.step(m(0, "lifting", { voiceBusy: true }))).toBeNull();
    v.propose({ kind: "correction", text: "That's out to the side." }, 10);
    expect(v.step(m(10, "lifting", { voiceBusy: true }))!.line.kind).toBe("correction");
  });

  it("while the reps are held by something else, only a line about the hold is said", () => {
    const v = new SetVoice();
    v.propose({ kind: "again", text: "And again." }, 0);
    v.propose({ kind: "correction", text: "Please sit back down.", whileHeld: true }, 0);
    expect(v.step(m(0, "ready", { held: true }))!.line.text).toBe("Please sit back down.");
    expect(v.step(m(100, "ready", { held: true }))).toBeNull();
    expect(v.step(m(200, "ready"))!.line.text).toBe("And again.");
  });

  it("a rep counted ends the attempt's hold count and cues", () => {
    const v = new SetVoice();
    v.propose({ kind: "hold", text: "Hold… 3… 2… 1." }, 0);
    v.propose({ kind: "cue", text: "A little higher." }, 0);
    v.attemptEnded(10, true);
    expect(v.has("hold") || v.has("cue")).toBe(false);
    expect(v.countedAt()).toBe(10);
  });

  it("a remark waits for a pause, and not just after a correction (no saying the same fault twice)", () => {
    const v = new SetVoice();
    v.propose({ kind: "correction", text: "That's out to the side." }, 0);
    v.step(m(0, "lifting"));
    v.propose({ kind: "remark", text: "Try keeping the arm in front.", maxWaitMs: 15000 }, 500);
    expect(v.step(m(500, "lowering"))).toBeNull();
    expect(v.step(m(1000, "ready"))).toBeNull();              // just at rest
    expect(v.step(m(1000 + REMARK_PAUSE_MS, "ready"))).toBeNull(); // too soon after the correction
    expect(v.step(m(REMARK_AFTER_MS + 10, "ready"))!.line.kind).toBe("remark");
  });

  it("praise from the last rep is late once the next lift starts (not said during the next hold)", () => {
    const v = new SetVoice();
    v.propose({ kind: "praise", text: "Keep it up." }, 0);
    expect(v.step(m(0, "lowering", { voiceBusy: true }))!.line.kind).toBe("praise"); // praise may cut
    v.propose({ kind: "praise", text: "Halfway there." }, 100);
    v.step(m(100, "lifting"));
    expect(v.step(m(600, "holding"))).toBeNull();
    expect(v.takeEvents().some(e => e.why === "the next lift started")).toBe(true);
  });

  it("praise joins: a personal best rides on the rep's praise", () => {
    const v = new SetVoice();
    v.propose({ kind: "praise", text: "Good, that's 3.", tag: "rep" }, 0);
    v.propose({ kind: "praise", text: "That's your best yet!", tag: "pb", join: true }, 0);
    expect(v.step(m(0, "lowering"))!.line.text).toBe("Good, that's 3. That's your best yet!");
  });

  it("the guide narrates only when nothing else from the set is waiting or just said", () => {
    const v = new SetVoice();
    v.propose({ kind: "again", text: "And again." }, 0);
    v.step(m(0, "ready"));
    v.propose({ kind: "guide", text: "Watch me first." }, 100);
    expect(v.step(m(100, "ready"))).toBeNull();
    v.propose({ kind: "guide", text: "Watch me first." }, 3100);
    expect(v.step(m(3100, "ready"))!.line.kind).toBe("guide");
  });

  it("a new exercise drops the last one's lines but its wrap-up", () => {
    const v = new SetVoice();
    v.step(m(0, "ready"));
    v.propose({ kind: "again", text: "And again." }, 0);
    v.propose({ kind: "wrapup", text: "Let's move on." }, 0);
    v.step(m(10, "ready", { exercise: 1, voiceBusy: true }));
    expect(v.has("again")).toBe(false);
    expect(v.has("wrapup")).toBe(true);
  });

  it("nothing outside a set", () => {
    const v = new SetVoice();
    v.propose({ kind: "correction", text: "That's your left arm." }, 0);
    expect(v.step(m(0, "ready", { inSet: false }))).toBeNull();
    expect(v.has("correction")).toBe(false);
  });
});

// With the real voice director: what is heard during a set.
import { SpeechDirector, type VoiceEngine } from "@/lib/voice/director";
import { DEFAULT_SOURCE } from "./setVoice";

class Pretend implements VoiceEngine {
  timers: { at: number; fn: () => void }[] = [];
  constructor(private clock: () => number) {}
  speak(text: string, onEnd: () => void, onStart?: () => void) {
    const t = this.clock();
    this.timers.push({ at: t + 150, fn: () => onStart?.() }, { at: t + 150 + (text.length / 15) * 1000, fn: onEnd });
  }
  cancel() { this.timers = []; }
  run(t: number) {
    const due = this.timers.filter((x) => x.at <= t);
    this.timers = this.timers.filter((x) => x.at > t);
    due.sort((a, b) => a.at - b.at).forEach((x) => x.fn());
  }
}

/** A set: each frame the phase from `phaseAt`, proposals from `at`, and the rep counted at `countAt`. */
function play(o: { phaseAt: (t: number) => RepPhase; at: Record<number, Parameters<SetVoice["propose"]>[0][]>; countAt?: number; system?: { t: number; text: string }; ms: number }) {
  let now = 0;
  const eng = new Pretend(() => now);
  const voice = new SpeechDirector(eng, () => now);
  voice.setStage("exercise");
  const heard: string[] = [];
  voice.setLogger((ev, _s, text) => { if (ev === "said") heard.push(text); });
  const v = new SetVoice();
  for (now = 0; now <= o.ms; now += 33) {
    eng.run(now); voice.tick();
    if (o.system && now >= o.system.t && now < o.system.t + 33) voice.say({ source: "system", text: o.system.text });
    for (const [t, lines] of Object.entries(o.at)) if (now >= Number(t) && now < Number(t) + 33) lines.forEach(l => v.propose(l, now));
    if (o.countAt !== undefined && now >= o.countAt && now < o.countAt + 33) { v.attemptEnded(now, true); voice.stopOwn(["hold", "count"], "rep counted", false); }
    const out = v.step({ now, inSet: true, phase: o.phaseAt(now), held: false, voiceBusy: voice.busy(), exercise: 0 });
    if (out) voice.say({ source: out.line.source ?? DEFAULT_SOURCE[out.line.kind], text: out.line.text, interrupt: ["correction", "hold", "praise"].includes(out.line.kind), stillWanted: out.stillWanted });
  }
  return heard;
}

describe("SetVoice with the voice: what the patient hears", () => {
  it("round 5 at 149 s: a hold count queued behind a long line is never heard after the rep counted", () => {
    const heard = play({
      system: { t: 0, text: "You've sat down. That's fine, we'll carry on seated. Let me fit the outline to you." },
      phaseAt: t => t < 1000 ? "holding" : t < 3000 ? "lowering" : "ready",
      at: { 900: [{ kind: "hold", text: "Hold… 2… 1." }], 1000: [{ kind: "praise", text: "That is it." }] },
      countAt: 1000, ms: 9000,
    });
    expect(heard).not.toContain("Hold… 2… 1.");
  });

  it("\"a little higher\" waiting behind a line is dropped once the arm is down", () => {
    const heard = play({
      system: { t: 0, text: "That's better. Carry on when you're ready." },
      phaseAt: t => t < 1500 ? "lifting" : "ready",
      at: { 300: [{ kind: "cue", text: "A little higher.", phases: ["lifting", "top"] }] },
      ms: 6000,
    });
    expect(heard).not.toContain("A little higher.");
  });

  it("a correction is heard at once, over a cue", () => {
    const heard = play({
      phaseAt: () => "lifting",
      at: { 0: [{ kind: "cue", text: "Keep your arm straight." }], 200: [{ kind: "correction", text: "That's out to the side." }] },
      ms: 4000,
    });
    expect(heard).toEqual(["Keep your arm straight.", "That's out to the side."]);
  });
});

describe("round 6 (v0.108.1)", () => {
  it("the next attempt's hold count stops a correction about the last attempt still playing", () => {
    let now = 0;
    const eng = new Pretend(() => now);
    const voice = new SpeechDirector(eng, () => now);
    voice.setStage("exercise");
    const heard: string[] = []; const cut: string[] = [];
    voice.setLogger((ev, _s, text) => { if (ev === "said") heard.push(text); if (ev === "cut") cut.push(text); });
    const v = new SetVoice();
    const CORR = "That's out to the side. Lower your arm, and lift it forward, in front of you.";
    const phaseAt = (t: number): RepPhase => t < 1600 ? "lifting" : t < 2500 ? "lowering" : t < 3400 ? "lifting" : "holding";
    for (now = 0; now <= 7000; now += 33) {
      eng.run(now); voice.tick();
      if (now === 0) v.propose({ kind: "correction", text: CORR }, now);
      if (now >= 1584 && now < 1617) v.attemptEnded(now, false);
      if (now >= 3399 && now < 3432) v.propose({ kind: "hold", text: "Hold… 2… 1." }, now);
      const out = v.step({ now, inSet: true, phase: phaseAt(now), held: false, voiceBusy: voice.busy(), exercise: 0 });
      if (out) {
        if (out.stop) voice.stopOwn(out.stop, "the next attempt's hold");
        voice.say({ source: out.line.source ?? DEFAULT_SOURCE[out.line.kind], text: out.line.text, interrupt: ["correction", "hold", "praise"].includes(out.line.kind), stillWanted: out.stillWanted });
      }
    }
    expect(heard).toEqual([CORR, "Hold… 2… 1."]);
    expect(cut).toContain(CORR);
  });

  it("v0.152.0: a wrong movement still held (whileHeld) is not stopped by the next hold", () => {
    let now = 0;
    const eng = new Pretend(() => now);
    const voice = new SpeechDirector(eng, () => now);
    voice.setStage("exercise");
    const cut: string[] = [], heard: string[] = [], stops: string[][] = [];
    voice.setLogger((ev, _s, text) => { if (ev === "cut") cut.push(text); if (ev === "said") heard.push(text); });
    const v = new SetVoice();
    const CORR = "Just your left arm. Rest your right arm down, and keep it down while you lift the left one.";
    const phaseAt = (t: number): RepPhase => t < 1600 ? "lifting" : t < 2500 ? "lowering" : t < 3400 ? "lifting" : "holding";
    for (now = 0; now <= 7000; now += 33) {
      eng.run(now); voice.tick();
      if (now === 0) v.propose({ ...repCueOf("otherUp"), text: CORR, whileHeld: true }, now);
      if (now >= 1584 && now < 1617) v.attemptEnded(now, false);
      if (now >= 3399 && now < 3432) v.propose({ kind: "hold", text: "Hold." }, now);
      const out = v.step({ now, inSet: true, phase: phaseAt(now), held: false, voiceBusy: voice.busy(), exercise: 0 });
      if (out) {
        if (out.stop) { stops.push(out.stop); voice.stopOwn(out.stop, "the next attempt's hold"); }
        voice.say({ source: out.line.source ?? DEFAULT_SOURCE[out.line.kind], text: out.line.text, interrupt: false, stillWanted: out.stillWanted });
      }
    }
    expect(heard[0]).toBe(CORR);
    expect(stops).toEqual([]);
    expect(cut).not.toContain(CORR);
  });

  it("v0.152.0: one limb in a both-sides exercise is a correction, said in any phase", () => {
    expect(repCueOf("both")).toEqual({ kind: "correction" });
  });

  it("a form correction waits while the hold is still running, and goes if the rep counts", () => {
    const v = new SetVoice();
    v.propose({ ...repCueOf("plane"), text: "Bring your arm in front of you." }, 0);
    expect(v.step(m(0, "holding"))).toBeNull();
    v.attemptEnded(900, true);
    expect(v.has("correction")).toBe(false);
  });

  it("…and is said once the hold pauses for it (phase top)", () => {
    const v = new SetVoice();
    v.propose({ ...repCueOf("plane"), text: "Bring your arm in front of you." }, 0);
    expect(v.step(m(0, "holding"))).toBeNull();
    expect(v.step(m(500, "top"))!.line.kind).toBe("correction");
  });

  it("a wrong-arm call is about now, in any phase", () => {
    expect(repCueOf("wrongArm").phases).toBeUndefined();
  });
});

describe("round 7 (v0.108.3): a correction stops once it's no longer true", () => {
  // Run A-66952209: "That's your right arm. Rest it down and lift your left arm." went on 5 s after the patient had
  // switched arms; the good lift's "Hold… 3… 2… 1." waited behind it and expired, three times.
  const WRONG = "That's your right arm. Rest it down and lift your left arm.";
  function run(o: { wrongUntil: number; phaseAt: (t: number) => RepPhase; holdAt?: number; ms: number }) {
    let now = 0;
    const eng = new Pretend(() => now);
    const voice = new SpeechDirector(eng, () => now);
    voice.setStage("exercise");
    const heard: string[] = []; const cut: string[] = [];
    voice.setLogger((ev, _s, text) => { if (ev === "said") heard.push(text); if (ev === "cut") cut.push(text); });
    const v = new SetVoice();
    let cutAt: number | null = null;
    for (now = 0; now <= o.ms; now += 33) {
      eng.run(now); voice.tick();
      if (now === 0) v.propose({ ...repCueOf("wrongArm"), text: WRONG, over: (s) => s.wrongLimb === false }, now);
      if (o.holdAt !== undefined && now >= o.holdAt && now < o.holdAt + 33) v.propose({ kind: "hold", text: "Hold… 3… 2… 1." }, now);
      const moment: SetMoment = { now, inSet: true, phase: o.phaseAt(now), held: false, voiceBusy: voice.busy(), exercise: 0, wrongLimb: now < o.wrongUntil };
      const c = v.stale(moment);
      if (c) { voice.stopOwn([c.source], c.why); cutAt ??= now; }
      const out = v.step(moment);
      if (out) voice.say({ source: out.line.source ?? DEFAULT_SOURCE[out.line.kind], text: out.line.text, interrupt: ["correction", "hold", "praise"].includes(out.line.kind), stillWanted: out.stillWanted });
    }
    return { heard, cut, cutAt };
  }

  it("the wrong arm comes down: the correction is cut soon after, not played to the end", () => {
    const r = run({ wrongUntil: 1200, phaseAt: () => "ready", ms: 6000 });
    expect(r.heard).toEqual([WRONG]);
    expect(r.cut).toContain(WRONG);
    expect(r.cutAt).toBeGreaterThanOrEqual(1200 + 400);
    expect(r.cutAt).toBeLessThan(1200 + 600);
  });

  it("they switch arms and hold: the hold count is heard, the correction cut", () => {
    const phaseAt = (t: number): RepPhase => t < 1200 ? "ready" : t < 2400 ? "lifting" : "holding";
    const r = run({ wrongUntil: 1200, phaseAt, holdAt: 2400, ms: 7000 });
    expect(r.heard).toEqual([WRONG, "Hold… 3… 2… 1."]);
    expect(r.cut).toContain(WRONG);
  });

  it("a flicker of the reading doesn't cut it: the wrong arm still up, it plays on", () => {
    const r = run({ wrongUntil: 99999, phaseAt: () => "ready", ms: 6000 });
    expect(r.cut).toEqual([]);
  });

  it("a correction about the hold itself (whileHeld) isn't cut by a hold", () => {
    const v = new SetVoice();
    v.propose({ kind: "correction", text: "It's okay, bring it down and take a breather.", whileHeld: true }, 0);
    expect(v.step(m(0, "ready", { held: true }))).not.toBeNull();
    expect(v.stale(m(500, "holding", { voiceBusy: true }))).toBeNull();
  });

  it("a plane correction is cut once the hold starts (they brought the arm in front)", () => {
    const v = new SetVoice();
    v.propose({ ...repCueOf("plane"), text: "Bring your arm in front of you." }, 0);
    expect(v.step(m(0, "top"))).not.toBeNull();
    expect(v.stale(m(300, "top", { voiceBusy: true }))).toBeNull();
    expect(v.stale(m(600, "holding", { voiceBusy: true }))?.source).toBe("correction");
  });
});

describe("v0.120.0 (run A-635414C9): the praise isn't lost behind a slow hold count", () => {
  // The browser's voice took 4.2 s for "Hold… 2… 1." (a 2 s hold); the praise waited behind it and expired, six times.
  const SLOW = "Hold it there… two… and one… that's it, nice and steady, keep it there.";  // ~4.8 s in Pretend
  it("the rep counts mid-count: the count stops and the praise is heard", () => {
    let now = 0;
    const eng = new Pretend(() => now);
    const voice = new SpeechDirector(eng, () => now);
    voice.setStage("exercise");
    const heard: string[] = []; const cut: string[] = [];
    voice.setLogger((ev, _s, text) => { if (ev === "said") heard.push(text); if (ev === "cut") cut.push(text); });
    const v = new SetVoice();
    for (now = 0; now <= 8000; now += 33) {
      eng.run(now); voice.tick();
      if (now === 0) v.propose({ kind: "hold", text: SLOW }, now);
      if (now >= 2000 && now < 2033) { v.attemptEnded(now, true); v.propose({ kind: "praise", text: "That's your best yet! Brilliant." }, now); }
      const moment: SetMoment = { now, inSet: true, phase: now < 2000 ? "holding" : now < 3500 ? "lowering" : "ready", held: false, voiceBusy: voice.busy(), exercise: 0 };
      const c = v.stale(moment);
      if (c) voice.stopOwn([c.source], c.why);
      const out = v.step(moment);
      if (out) voice.say({ source: out.line.source ?? DEFAULT_SOURCE[out.line.kind], text: out.line.text, interrupt: ["correction", "hold", "praise"].includes(out.line.kind), stillWanted: out.stillWanted });
    }
    expect(heard).toEqual([SLOW, "That's your best yet! Brilliant."]);
    expect(cut).toContain(SLOW);
  });
  it("a count still being said for the current attempt is not cut", () => {
    const v = new SetVoice();
    v.propose({ kind: "hold", text: "Hold… 2… 1." }, 0);
    expect(v.step(m(0, "holding"))).not.toBeNull();
    expect(v.stale(m(500, "holding", { voiceBusy: true }))).toBeNull();
    v.attemptEnded(1000, true);
    // v0.128.0: a counted rep's count may finish its last number first (HOLD_FINISH_MS), then it is cut.
    expect(v.stale(m(1033, "lowering", { voiceBusy: true }))).toBeNull();
    expect(v.stale(m(1000 + HOLD_FINISH_MS, "lowering", { voiceBusy: true }))?.source).toBe("hold");
  });
});

describe("v0.128.0 (run A-E8A38423, the owner: \"still said 3, 2 but one was missing\"): the count's last number is heard", () => {
  it("the rep counts as the browser starts \"1\": the count finishes, then the praise", () => {
    const v = new SetVoice();
    v.propose({ kind: "hold", text: "Hold… 3… 2… 1." }, 0);
    expect(v.step(m(0, "holding"))).not.toBeNull();
    v.attemptEnded(3000, true);
    v.propose({ kind: "praise", text: "Well done." }, 3000);
    expect(v.stale(m(3033, "lowering", { voiceBusy: true }))).toBeNull();
    expect(v.step(m(3033, "lowering", { voiceBusy: true }))).toBeNull();   // the praise waits for the "1"
    expect(v.stale(m(3600, "lowering", { voiceBusy: false }))).toBeNull(); // "1" said, the voice quiet
    expect(v.step(m(3633, "lowering", { voiceBusy: false }))?.line.text).toBe("Well done.");
  });
  it("v0.147.0: the rep's line is stopped when the next lift starts", () => {
    const v = new SetVoice();
    v.attemptEnded(3000, true);
    v.propose({ kind: "praise", text: "Down." }, 3000);
    expect(v.step(m(3033, "lowering", { voiceBusy: false }))?.line.text).toBe("Down.");
    expect(v.stale(m(3500, "lowering", { voiceBusy: true }))).toBeNull();
    expect(v.stale(m(3600, "ready", { voiceBusy: true }))).toBeNull();
    expect(v.stale(m(4800, "lifting", { voiceBusy: true }))?.why).toBe("the next lift started");
  });
  it("a missed rep's count is still cut at once", () => {
    const v = new SetVoice();
    v.propose({ kind: "hold", text: "Hold… 3… 2… 1." }, 0);
    v.step(m(0, "holding"));
    v.attemptEnded(2000, false);
    expect(v.stale(m(2033, "lowering", { voiceBusy: true }))?.why).toBe("the hold is over: the rep ended");
  });
});

// v0.165.1 (run A-38ECBED2): "Now lean to your left" was replaced by "Let's go again", and "Let's leave that side for
// now. Now lean to your left." dropped as the next lean started: the patient never heard the side change.
describe("a line that must be said (keep)", () => {
  const sw = "Now lean to your left.";
  it("isn't replaced by a newer line of its kind; a word or two goes in front of it", () => {
    const v = new SetVoice();
    v.propose({ kind: "praise", text: sw, keep: true }, 0);
    v.propose({ kind: "praise", text: "Down." }, 10);
    v.propose({ kind: "praise", text: "Reach your right arm up and over your head as you lean." }, 20);
    expect(v.step(m(30, "ready"))!.line.text).toBe(`Down. ${sw}`);
  });
  it("survives the next lift and the attempt ending, and isn't cut as the patient lifts", () => {
    const v = new SetVoice();
    v.propose({ kind: "praise", text: sw, keep: true, phases: ["ready", "lifting", "top", "lowering", "complete"], maxWaitMs: 8000 }, 0);
    v.attemptEnded(10, false);
    expect(v.step(m(20, "lifting", { voiceBusy: true }))!.line.text).toBe(sw); // praise may cut what's playing
    expect(v.stale(m(500, "lifting", { voiceBusy: true }))).toBeNull();
  });
  it("without keep, as before: the newer line replaces it", () => {
    const v = new SetVoice();
    v.propose({ kind: "again", text: sw }, 0);
    v.propose({ kind: "again", text: "And again." }, 10);
    expect(v.step(m(20, "ready"))!.line.text).toBe("And again.");
  });
});

