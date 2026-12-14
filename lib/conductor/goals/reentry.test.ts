import { describe, expect, it } from "vitest";
import { SpeechDirector, type VoiceEngine } from "@/lib/voice/director";
import { ISSUE_STEADY_MS, NOBODY_LINE, ReentryGoal, RETRY_MS, SAT_PREFIX, STOOD_PREFIX, type ReentryInput, type ReentryIssue } from "./reentry";
import { RESUME_LINE } from "@/lib/session/resumeGate";
import type { SessionState } from "../state";
import { EMPTY_SAMPLE } from "../state";

const CPS = 15;
class Pretend implements VoiceEngine {
  timers: { at: number; fn: () => void }[] = [];
  constructor(private clock: () => number) {}
  speak(text: string, onEnd: () => void, onStart?: () => void) {
    const t = this.clock();
    this.timers.push({ at: t + 150, fn: () => onStart?.() }, { at: t + 150 + (text.length / CPS) * 1000, fn: onEnd });
  }
  cancel() { this.timers = []; }
  run(t: number) {
    const due = this.timers.filter((x) => x.at <= t);
    this.timers = this.timers.filter((x) => x.at > t);
    due.sort((a, b) => a.at - b.at).forEach((x) => x.fn());
  }
}

const I = (id: string, message = `msg ${id}`, retry: string | null = `retry ${id}`): ReentryIssue => ({ id, message, retry });
const TOO_CLOSE = I("too_close", "You're a little close. Move back a little.", "A little further back, please.");
const TILT_UP = I("tilt_up", "Move back a little, or tilt the camera up.", "Tilt the camera up a little.");
const HOLD = I("hold_still", "That's it. Hold still for a moment.");
const HANDS = I("tilt_up", "Your hands are going out of the top of the picture. Please move back a little.", "Move back a little.");

type Script = (t: number) => ReentryInput;

function run(goal: ReentryGoal, script: Script, ms: number) {
  let now = 0;
  const eng = new Pretend(() => now);
  const voice = new SpeechDirector(eng, () => now);
  const heard: { t: number; text: string; end?: number }[] = [];
  voice.setLogger((ev, _src, text) => {
    if (ev === "said") heard.push({ t: now, text });
    if ((ev === "ended" || ev === "cut") && heard.length && heard[heard.length - 1].text === text) heard[heard.length - 1].end ??= now;
  });
  const held: boolean[] = [];
  const events: { t: number; kind: string }[] = [];
  let openedAt: number | null = null;
  for (now = 0; now <= ms; now += 33) {
    const r = script(now);
    voice.setStage(r.placed ? "exercise" : "positioning");
    eng.run(now);
    voice.tick();
    if (goal.done()) { held.push(false); continue; }
    const s: SessionState = { t: now, voice: { busy: voice.busy() }, arm: { metric: null, sample: EMPTY_SAMPLE }, held: false, reentry: r };
    const m = goal.step(s);
    held.push(!!m.holdReps);
    for (const e of m.events ?? []) { events.push({ t: now, kind: e.kind }); if (e.kind === "reentry_open") openedAt = now; }
    if (m.say) {
      const line = m.say;
      voice.say({ source: line.source, text: line.text, key: line.key, interrupt: line.urgent,
        stillWanted: () => !line.validWhile || line.validWhile({ ...s, t: now, reentry: script(now) }) });
    }
  }
  return { heard, openedAt, events, said: heard.map((h) => h.text) };
}

describe("ReentryGoal (placement lost after the reps opened)", () => {
  it("round 5: flickering problems give one steady instruction, posture said once, then That's better and the reps open", () => {
    // 0-2 s hands cut / tilt_up, then the tracker flips between too_close, tilt_up, hold_still and nobody every 300 ms
    // while they stand up and move back (the log of run A-84145236 round 5), placed at 30 s.
    const flick = [TOO_CLOSE, TILT_UP, HOLD, null];
    const script: Script = (t) => t >= 30000 ? { placed: true, issue: null, seen: true, posture: "seated" }
      : t < 2000 ? { placed: false, issue: TILT_UP, seen: true, posture: "seated" }
      : t < 12000 ? { placed: false, issue: flick[Math.floor(t / 300) % 4], seen: Math.floor(t / 300) % 4 !== 3, posture: "standing" }
      : { placed: false, issue: TILT_UP, seen: true, posture: "standing" };
    const g = new ReentryGoal(0, "hands_cut", HANDS);
    const r = run(g, script, 45000);
    expect(r.said[0]).toBe(HANDS.message);
    // never "hold still", never "I can't see you" for a 300 ms blink
    expect(r.said.some((x) => x.includes("Hold still"))).toBe(false);
    expect(r.said.some((x) => x.includes(NOBODY_LINE))).toBe(false);
    // the posture change once, inside an instruction
    expect(r.said.filter((x) => x.startsWith(STOOD_PREFIX)).length).toBe(1);
    expect(r.said.some((x) => x === STOOD_PREFIX)).toBe(false);
    // lines never overlap, and there is a breath between them
    for (let i = 1; i < r.heard.length; i++) expect(r.heard[i].t).toBeGreaterThanOrEqual(r.heard[i - 1].end ?? Infinity);
    // few lines in 30 s: the first, a change or two, repeats every 8 s at most
    expect(r.said.length).toBeLessThanOrEqual(7);
    // That's better once, after placement, and the reps open after it was heard
    expect(r.said.filter((x) => x === RESUME_LINE).length).toBe(1);
    const resume = r.heard.find((h) => h.text === RESUME_LINE)!;
    expect(resume.t).toBeGreaterThanOrEqual(30000);
    expect(r.openedAt).not.toBeNull();
    expect(r.openedAt!).toBeGreaterThanOrEqual(resume.end!);
    expect(g.done()).toBe(true);
  });

  it("a brief loss with nothing to say opens the reps again silently", () => {
    const g = new ReentryGoal(0, "lost");
    const r = run(g, (t) => (t < 600 ? { placed: false, issue: HOLD, seen: true, posture: "seated" } : { placed: true, issue: null, seen: true, posture: "seated" }), 3000);
    expect(r.said).toEqual([]);
    expect(r.openedAt).not.toBeNull();
    expect(r.openedAt!).toBeLessThan(1000);
  });

  it("a problem must last before it replaces the current instruction", () => {
    const g = new ReentryGoal(0, "lost");
    // too close, then tilt_up for 800 ms (under the steady time), then too close again
    const r = run(g, (t) => ({ placed: false, issue: t > 6000 && t < 6800 ? TILT_UP : TOO_CLOSE, seen: true, posture: "seated" }), 12000);
    expect(r.said.some((x) => x === TILT_UP.message)).toBe(false);
    expect(ISSUE_STEADY_MS).toBeGreaterThan(800);
  });

  it("repeats the same problem's short line only after the retry time", () => {
    const g = new ReentryGoal(0, "lost");
    const r = run(g, () => ({ placed: false, issue: TOO_CLOSE, seen: true, posture: "seated" }), 20000);
    expect(r.said[0]).toBe(TOO_CLOSE.message);
    expect(r.said.slice(1).every((x) => x === TOO_CLOSE.retry)).toBe(true);
    for (let i = 1; i < r.heard.length; i++) expect(r.heard[i].t - r.heard[i - 1].t).toBeGreaterThanOrEqual(RETRY_MS);
  });

  it("someone out of view for longer is asked to come back; sitting down is said once with the next instruction", () => {
    const g = new ReentryGoal(0, "lost");
    const r = run(g, (t) => t < 4000 ? { placed: false, issue: null, seen: false, posture: "standing" }
      : t < 25000 ? { placed: false, issue: TOO_CLOSE, seen: true, posture: "seated" }
      : { placed: true, issue: null, seen: true, posture: "seated" }, 35000);
    expect(r.said[0]).toBe(NOBODY_LINE);
    expect(r.said.filter((x) => x.startsWith(SAT_PREFIX)).length).toBe(1);
    expect(r.said[r.said.length - 1]).toBe(RESUME_LINE);
  });

  it("placement lost again before the reps open goes back to placing", () => {
    const g = new ReentryGoal(0, "lost");
    const r = run(g, (t) => t < 3000 ? { placed: false, issue: TOO_CLOSE, seen: true, posture: "seated" }
      : t < 3400 ? { placed: true, issue: null, seen: true, posture: "seated" }
      : t < 9000 ? { placed: false, issue: TOO_CLOSE, seen: true, posture: "seated" }
      : { placed: true, issue: null, seen: true, posture: "seated" }, 20000);
    expect(r.openedAt).not.toBeNull();
    expect(r.openedAt!).toBeGreaterThan(9000);
  });
});
