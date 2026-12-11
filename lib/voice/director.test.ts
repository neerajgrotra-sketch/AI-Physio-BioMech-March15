import { describe, expect, it } from "vitest";
import { SpeechDirector, GAP_MS, FETCH_GRACE_MS, START_BY, type StartLimit, type VoiceEngine } from "./director";
import { LineVariety, LINE_VARIANTS, allVariantLines } from "./lineVariants";

function rig(stage: Parameters<SpeechDirector["setStage"]>[0] = "exercise") {
  let t = 0;
  const said: string[] = [];
  const log: string[] = [];
  let end: (() => void) | null = null;
  const engine: VoiceEngine = {
    speak: (text, onEnd) => { said.push(text); end = onEnd; },
    cancel: () => { end = null; },
  };
  const d = new SpeechDirector(engine, () => t, (e, s, text, why) => log.push(`${e} ${s} ${text}${why ? ` (${why})` : ""}`));
  d.setStage(stage);
  const advance = (ms: number) => { for (let i = 0; i < ms; i += 50) { t += 50; d.tick(); } };
  const finish = () => { const f = end; end = null; f?.(); };
  return { d, said, log, advance, finish, get t() { return t; } };
}

describe("SpeechDirector", () => {
  it("says one line at a time, the next after a short gap", () => {
    const r = rig();
    r.d.say({ source: "rep", text: "Great, that's one." });
    r.d.say({ source: "coach", text: "And again." });
    expect(r.said).toEqual(["Great, that's one."]);
    r.finish();
    expect(r.said).toHaveLength(1); // the gap
    r.advance(GAP_MS + 50);
    expect(r.said).toEqual(["Great, that's one.", "And again."]);
  });

  it("drops a waiting line that has gone stale", () => {
    const r = rig();
    r.d.say({ source: "intro", text: "Now the right arm raise. Lift your arm forward." });
    r.d.say({ source: "guide", text: "Watch me first." });
    r.advance(3000);
    r.finish();
    r.advance(1000);
    expect(r.said).toEqual(["Now the right arm raise. Lift your arm forward."]);
    expect(r.log.some((l) => l.includes("Watch me first") && l.includes("waited too long"))).toBe(true);
  });

  it("lets a correction cut a lower line, but nothing cuts a correction from below", () => {
    const r = rig();
    r.d.say({ source: "guide", text: "Watch me first." });
    r.d.say({ source: "correction", text: "That's your left arm." });
    expect(r.said).toEqual(["Watch me first.", "That's your left arm."]);
    r.d.say({ source: "rep", text: "Rep failed." });
    expect(r.said).toHaveLength(2);
    expect(r.log).toContain("cut guide Watch me first. (by correction)");
  });

  it("keeps only lines that belong to the stage", () => {
    const r = rig("positioning");
    expect(r.d.say({ source: "coach", text: "A little higher." })).toBe(false);
    expect(r.d.say({ source: "position", text: "Step back a little." })).toBe(true);
    r.d.setStage("done");
    expect(r.log).toContain("cut position Step back a little. (stage done)");
    expect(r.d.say({ source: "correction", text: "That's your left arm." })).toBe(false); // silence after the session
    expect(r.d.busy()).toBe(false);
  });

  it("does not repeat the same line from the same part within a few seconds", () => {
    const r = rig("positioning");
    r.d.say({ source: "position", text: "Step back a little." });
    r.finish();
    r.advance(1000);
    expect(r.d.say({ source: "position", text: "Step back a little." })).toBe(false);
    r.advance(6000);
    expect(r.d.say({ source: "position", text: "Step back a little." })).toBe(true);
  });

  it("keeps one waiting line per part: the newest", () => {
    const r = rig();
    r.d.say({ source: "rep", text: "That's one." });
    r.d.say({ source: "coach", text: "A little higher." });
    r.d.say({ source: "coach", text: "Keep your arm straight." });
    r.finish();
    r.advance(GAP_MS + 50);
    expect(r.said).toEqual(["That's one.", "Keep your arm straight."]);
  });

  it("muted: only the sound test speaks", () => {
    const r = rig();
    r.d.setMuted(true);
    expect(r.d.say({ source: "rep", text: "That's one." })).toBe(false);
    expect(r.d.say({ source: "test", text: "Voice is muted." })).toBe(true);
  });

  it("asks stillWanted before speaking, and reports the outcome", () => {
    const r = rig("positioning");
    let wanted = true;
    const outcome: boolean[] = [];
    r.d.say({ source: "system", text: "Perfect, let's begin." });
    r.d.say({ source: "position", text: "Sit down.", stillWanted: () => wanted, onDone: (s) => outcome.push(s) });
    wanted = false;
    r.finish();
    r.advance(1000);
    expect(r.said).toEqual(["Perfect, let's begin."]);
    expect(outcome).toEqual([false]);
  });

  it("carries on if the browser never says a line ended", () => {
    const r = rig();
    const done: boolean[] = [];
    r.d.say({ source: "rep", text: "That's one.", onDone: (s) => done.push(s) });
    r.d.say({ source: "intro", text: "Next exercise.", maxWaitMs: 30000 });
    r.advance(FETCH_GRACE_MS + 6000); // no sound ever started either, so it waits the fetch grace first (v0.42.4)
    expect(done).toEqual([true]);
    expect(r.said).toEqual(["That's one.", "Next exercise."]);
  });

  // The owner's run A-A8452F67 (v0.14.0).
  it("a hold cuts a long intro the patient has already acted on", () => {
    const r = rig();
    r.d.say({ source: "intro", text: "First up: right arm raise. Lift your arm, hold two seconds, six repetitions." });
    r.d.say({ source: "hold", text: "Hold it there." });
    expect(r.said).toEqual(["First up: right arm raise. Lift your arm, hold two seconds, six repetitions.", "Hold it there."]);
  });

  it("v0.45.0: a part can cut its own earlier line when it asks to (cutOwn), and interrupt alone doesn't", () => {
    const r = rig("reach");
    r.d.say({ source: "reach", text: "Before we start the exercises, a quick calibration." });
    r.d.say({ source: "reach", text: "Hold it there. I'm taking a scan.", interrupt: true, cutOwn: true });
    expect(r.said).toEqual(["Before we start the exercises, a quick calibration.", "Hold it there. I'm taking a scan."]);
    expect(r.log.some((l) => l.startsWith("cut reach Before") && l.includes("by reach"))).toBe(true);
    const q = rig("reach");
    q.d.say({ source: "reach", text: "Before we start the exercises, a quick calibration." });
    q.d.say({ source: "reach", text: "Watch me first.", interrupt: true });
    expect(q.said).toEqual(["Before we start the exercises, a quick calibration."]);
  });

  it("the last rep's praise and the finale are still said when the session ends", () => {
    const r = rig();
    r.d.say({ source: "celebrate", text: "That's all of them. Well done." });
    r.d.setStage("done");
    r.d.say({ source: "celebrate", text: "And that's your whole session done!" });
    expect(r.log.some((l) => l.startsWith("cut"))).toBe(false);
    r.finish();
    r.advance(GAP_MS + 50);
    expect(r.said).toEqual(["That's all of them. Well done.", "And that's your whole session done!"]);
  });

  it("the range check's last line finishes as the exercise begins", () => {
    const r = rig("reach");
    r.d.say({ source: "reach", text: "Thank you. Now the exercise." });
    r.d.setStage("exercise");
    expect(r.log.some((l) => l.startsWith("cut"))).toBe(false);
  });

  it("a reserved intro keeps the guide waiting until it is said", () => {
    const r = rig();
    r.d.reserve("intro", 5000);
    expect(r.d.busy()).toBe(true);
    r.d.say({ source: "intro", text: "Next up: left arm raise." });
    r.finish();
    r.advance(GAP_MS + 50);
    expect(r.d.busy()).toBe(false);
    r.d.reserve("intro", 1000);
    r.advance(1100);
    expect(r.d.busy()).toBe(false); // it gave up waiting
  });

  it("v0.42.4: a slow engine isn't cut off by the watchdog before its sound starts", () => {
    const r = rig();
    r.d.say({ source: "position", text: "Turn to face the screen." });
    r.d.say({ source: "coach", text: "And again." });
    r.advance(6000); // the old watchdog (4.3 s for this line) would have moved on
    expect(r.said).toEqual(["Turn to face the screen."]);
    r.advance(FETCH_GRACE_MS);
    expect(r.d.speaking()).toBe(false);
  });

  it("v0.42.4: a line said again uses the next wording", () => {
    const r = rig("positioning");
    const v = new LineVariety();
    r.d.setVariety((t) => v.next(t));
    const line = "I can't see you yet. Step in front of the camera.";
    for (let i = 0; i < 3; i++) { r.d.say({ source: "position", text: line, key: "no_person" }); r.finish(); r.advance(7000); }
    expect(r.said).toEqual([line, ...LINE_VARIANTS[line].slice(0, 2)]);
    expect(r.log.filter((l) => l.startsWith("said")).map((l) => l.slice("said position ".length))).toEqual(r.said);
  });
});

describe("LineVariety", () => {
  it("cycles back to the original, and leaves other lines alone", () => {
    const v = new LineVariety();
    const line = "Turn to face the screen.";
    const all = [line, ...LINE_VARIANTS[line]];
    expect([...all, line].map(() => v.next(line))).toEqual([...all, line]);
    expect(v.next("Hold it there.")).toBe("Hold it there.");
  });
  it("every wording is short enough to make ahead, and differs from the line it replaces", () => {
    const lines = allVariantLines();
    expect(lines.length).toBeGreaterThan(20);
    for (const l of lines) expect(l.length).toBeLessThan(120);
    for (const [k, alts] of Object.entries(LINE_VARIANTS)) expect(alts).not.toContain(k);
  });

describe("start deadlines (v0.76.1)", () => {
  function lateRig() {
    let t = 0;
    const log: string[] = [];
    const limits: Array<{ text: string; limit?: StartLimit }> = [];
    const engine: VoiceEngine = { speak: (text, _end, _start, limit) => { limits.push({ text, limit }); }, cancel: () => {} };
    const d = new SpeechDirector(engine, () => t, (e, s, text, why) => log.push(`${e} ${s} ${text}${why ? ` (${why})` : ""}`));
    d.setStage("exercise");
    return { d, log, limits, set: (ms: number) => { t = ms; } };
  }

  it("gives the engine what is left of a timed line's deadline, counted from when it was asked", () => {
    const r = lateRig();
    r.d.say({ source: "correction", text: "That's out to the side." });
    expect(r.limits[0].limit?.withinMs).toBe(START_BY.correction);
  });

  it("gives no deadline to lines that are better late than never", () => {
    const r = lateRig();
    r.d.say({ source: "intro", text: "Now the right arm raise." });
    expect(r.limits[0].limit).toBeUndefined();
  });

  it("a line skipped as too late is logged as cut, not said, and the next line goes", () => {
    const r = lateRig();
    let done: boolean | null = null;
    r.d.say({ source: "coach", text: "A little higher.", onDone: (s) => { done = s; } });
    r.d.say({ source: "ai", text: "Nice and steady." });
    r.set(START_BY.coach + 10);
    r.limits[0].limit!.onLate(START_BY.coach);
    expect(done).toBe(false);
    expect(r.log.some((l) => l.startsWith("cut coach A little higher. (too late to start"))).toBe(true);
    r.d.tick();
    expect(r.limits.map((x) => x.text)).toContain("Nice and steady.");
  });

  it("a line that waited in the queue has less time left", () => {
    const r = lateRig();
    let end!: () => void;
    const engine: VoiceEngine = { speak: (text, e, _s, limit) => { r.limits.push({ text, limit }); end = e; }, cancel: () => {} };
    let t = 0;
    const d = new SpeechDirector(engine, () => t, () => {});
    d.setStage("exercise");
    d.say({ source: "intro", text: "Now the right arm raise." });
    t = 1000;
    d.say({ source: "coach", text: "And again." });
    t = 1200; end(); t = 1200 + GAP_MS + 1; d.tick();
    const coach = r.limits.find((x) => x.text === "And again.")!;
    expect(coach.limit!.withinMs).toBe(START_BY.coach - (1200 + GAP_MS + 1 - 1000));
  });
});
});
