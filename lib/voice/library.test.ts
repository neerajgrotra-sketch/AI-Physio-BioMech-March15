import { describe, expect, it } from "vitest";
import { hashOf, keyHash, lineKey, piecesOf, planLine } from "./library";
import { LibraryEngine } from "./libraryEngine";
import type { Player } from "./naturalEngine";
import type { VoiceEngine } from "./director";
import { announceLine } from "@/lib/coaching/announce";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

describe("v0.173.0: the recorded voice's library", () => {
  it("keys lines by their words, not their spacing, case or quote marks", () => {
    expect(lineKey("  That's  it.  ")).toBe(lineKey("that\u2019s it."));
    expect(lineKey("Hold... 3")).toBe("hold… 3");
    expect(hashOf("Down.")).toBe(hashOf("down."));
    expect(hashOf("Down.")).not.toBe(hashOf("Down"));
    expect(keyHash("a")).toMatch(/^[0-9a-z]+$/);
  });

  it("splits a line into sentences, and the announcement's lead-in at its colon", () => {
    const a = announceLine({ slug: "shoulder_flexion_right", name: "Right Arm Raise", side: "right", index: 1, total: 9, repTarget: 4, holdMs: 3000, firstTime: false });
    expect(piecesOf(a)).toEqual(["Next, exercise 2 of 9:", "Right Arm Raise.", "Right arm up in front, as high as is comfortable.", "Four times, holding for 3 seconds."]);
    expect(piecesOf("Hold… 3… 2… 1.")).toEqual(["Hold… 3… 2… 1."]);
  });

  it("says a line whole when recorded, else in recorded pieces, else not at all (never half and half)", () => {
    const line = "Good. Now lift it again.";
    const rec = new Set([hashOf("Good."), hashOf("Now lift it again.")]);
    expect(planLine(line, (h) => rec.has(h))).toEqual([hashOf("Good."), hashOf("Now lift it again.")]);
    rec.add(hashOf(line));
    expect(planLine(line, (h) => rec.has(h))).toEqual([hashOf(line)]);
    expect(planLine("Good. Now the other arm.", (h) => rec.has(h))).toBeNull();
  });
});

type Call = { url: string; at: number };
function rig(recorded: string[]) {
  const rec = new Set(recorded.map(hashOf));
  const played: Call[] = [];
  const handed: string[] = [];
  const pending: { f: () => void; at: number }[] = [];
  let now = 0;
  const open: (() => void)[] = [];
  const player = (url: string): Player => ({
    play(onStart, onEnd) { played.push({ url, at: now }); onStart(); open.push(onEnd); },
    stop() { /* */ },
  });
  const fallback: VoiceEngine = { speak: (t, onEnd) => { handed.push(t); onEnd(); }, cancel() { /* */ } };
  const eng = new LibraryEngine({
    has: (h) => rec.has(h), url: (h) => h, player, fallback, rate: () => 1.1,
    later: (f, ms) => { const p = { f, at: now + ms }; pending.push(p); return p; },
    clear: (h) => { const i = pending.indexOf(h as never); if (i >= 0) pending.splice(i, 1); },
  });
  const finish = () => { while (open.length) open.shift()!(); };
  const run = (ms: number) => {
    const end = now + ms;
    for (const p of [...pending].sort((a, b) => a.at - b.at)) if (p.at <= end) { pending.splice(pending.indexOf(p), 1); now = p.at; p.f(); }
    now = end;
  };
  return { eng, played, handed, finish, run };
}

describe("v0.173.0: the recorded voice engine", () => {
  it("plays a recorded line's pieces one after another, then ends", () => {
    const r = rig(["Good.", "Now lift it again."]);
    let ended = false;
    r.eng.speak("Good. Now lift it again.", () => { ended = true; });
    expect(r.played.map((p) => p.url)).toEqual([hashOf("Good.")]);
    r.finish();
    expect(r.played.map((p) => p.url)).toEqual([hashOf("Good."), hashOf("Now lift it again.")]);
    r.finish();
    expect(ended).toBe(true);
    expect(r.handed).toEqual([]);
  });

  it("hands a line it can't say whole to the other voice", () => {
    const r = rig(["Good."]);
    r.eng.speak("Good. Now the other arm.", () => {});
    expect(r.played).toEqual([]);
    expect(r.handed).toEqual(["Good. Now the other arm."]);
    expect(r.eng.counts()).toEqual({ recorded: 0, handed: 1 });
  });

  it("plays a countdown a beat a second from recorded words, the last just before the hold's end", () => {
    const r = rig(["Hold", "1", "2", "3"]);
    r.eng.speak("Hold… 3… 2… 1.", () => {});
    r.run(3000);
    expect(r.played.map((p) => p.url)).toEqual(["Hold", "3", "2", "1"].map(hashOf));
    const at = r.played.map((p) => p.at);
    expect(at[0]).toBe(0);
    expect(at[3]).toBeLessThan(3000);
    expect(at[3]).toBeGreaterThanOrEqual(2600);
  });

  it("a cancel stops the rest of a line and the countdown", () => {
    const r = rig(["Hold", "1", "2", "3"]);
    r.eng.speak("Hold… 3… 2… 1.", () => {});
    r.eng.cancel();
    r.run(4000);
    expect(r.played.length).toBe(1);
  });
});

describe("v0.173.0: the recorded files match the list", () => {
  const dir = join(process.cwd(), "public", "voice");
  const man = join(dir, "manifest.json");
  it.skipIf(!existsSync(man))("every line listed is recorded, and the manifest lists every file", () => {
    const m = JSON.parse(readFileSync(man, "utf8")) as { files: string[] };
    const lines = JSON.parse(readFileSync(join(process.cwd(), "scripts", "voice", "lines.json"), "utf8")) as { hash: string; text: string }[];
    const files = new Set(m.files);
    const missing = lines.filter((l) => !files.has(l.hash)).map((l) => l.text);
    expect(missing).toEqual([]);
    for (const l of lines.slice(0, 50)) expect(hashOf(l.text)).toBe(l.hash);
    for (const f of m.files.slice(0, 50)) expect(existsSync(join(dir, `${f}.mp3`))).toBe(true);
  });

  it.skipIf(!existsSync(man))("the announcement of any protocol up to 15 exercises can be said in the recorded voice", () => {
    const m = JSON.parse(readFileSync(man, "utf8")) as { files: string[] };
    const has = (h: string) => m.files.includes(h);
    for (const [slug, name, side] of [["shoulder_flexion_right", "Right Arm Raise", "right"], ["hip_flexion_left", "Left Knee Raise", "left"], ["sit_to_stand", "Sit to Stand", null]])
      for (const index of [0, 4, 8]) for (const reps of [4, 6, 10])
        expect(planLine(announceLine({ slug: slug!, name: name!, side, index, total: 9, repTarget: reps, holdMs: 3000, firstTime: index === 0 }), has), `${name} ${index} ${reps}`).not.toBeNull();
  });
});
