import { describe, expect, it } from "vitest";
import { SpeechDirector, GAP_MS, type VoiceEngine } from "./director";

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
    r.d.say({ source: "intro", text: "Next exercise.", maxWaitMs: 20000 });
    r.advance(6000);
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
});
