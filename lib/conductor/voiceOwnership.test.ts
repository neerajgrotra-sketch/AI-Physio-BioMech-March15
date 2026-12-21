// ============================================================
// Who may speak (v0.108.0, docs/OPENING.md "after step 4"): during a set only the conductor says coaching lines.
// Every other part PROPOSES them (lib/voice/setChannel.ts `sayInSet`), and lib/conductor/setVoice.ts picks.
// This reads the source: a part that calls the voice with a set source (a correction, a cue, a count, praise, a
// remark, the guide) fails here, and so does any new call to the voice or the browser's speech, until it is listed
// below with what it is for. Lines outside the set (the greeting, the session's own system lines, positioning before
// the reps, the session's end) still call the voice directly.
// ============================================================
import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "fs";
import { join } from "path";

const ROOTS = ["components", "lib", "app"];
function files(dir: string): string[] {
  return readdirSync(dir).flatMap(n => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return files(p);
    return /\.(ts|tsx)$/.test(n) && !/\.test\./.test(n) ? [p] : [];
  });
}
const all = ROOTS.flatMap(r => files(r)).map(p => ({ p, src: readFileSync(p, "utf8") }));
const count = (src: string, re: RegExp) => (src.match(re) ?? []).length;

/** The sources that belong to the set: only the conductor's carry-out (a dynamic source) may use them. */
const SET_SOURCES = ["correction", "hold", "count", "coach", "rep", "ai", "wrapup", "guide"];

/** Every direct call to the voice, by file, and why it isn't a set line. */
const VOICE_CALLS: Record<string, { n: number; why: string }> = {
  "components/session/SessionRunner.tsx": { n: 39, why: "(v0.131.0: 3 fewer, the old start and resume-gate lines gone with their switches; v0.136.0: 4 more, can't see you: a tip, \"That's better\", the retry at the end and the side bends' space ask) the greeting, system lines (away, turned away, camera, pause, end), the session's end, and carrying out the goals' moves and the set voice's pick" },
  "lib/framing/useFramingIntelligence.ts": { n: 4, why: "placement before the reps and the set-up goal's moves" },
  "lib/coaching/useCoachingBrain.ts": { n: 1, why: "the exercise intro (the opening asks for it) and the last rep's celebration" },
  "lib/voice/setChannel.ts": { n: 1, why: "the set voice switched off: the part's own request, as before v0.108.0" },
  "lib/voice/voice.ts": { n: 1, why: "a comment" },
  "lib/conductor/simulator.ts": { n: 1, why: "the session simulator (tests)" },
  "lib/testing/openingSession.ts": { n: 1, why: "the opening replay (tests)" },
  "lib/testing/startReplay.ts": { n: 1, why: "the whole-start replay (tests)" },
};
/** Only the voice itself, and the Coach Lab's samples in the admin, use the browser's speech. */
const SPEECH = new Set(["lib/voice/voice.ts", "app/admin/page.tsx"]);

describe("only the conductor speaks during a set", () => {
  it("no part calls the voice with a set source", () => {
    const bad: string[] = [];
    for (const { p, src } of all) {
      for (const m of src.matchAll(/voice\.say\(\s*\{[^}]*?source:\s*"([a-z]+)"/g)) if (SET_SOURCES.includes(m[1])) bad.push(`${p}: "${m[1]}"`);
    }
    expect(bad).toEqual([]);
  });

  it("every call to the voice is accounted for", () => {
    const found: Record<string, number> = {};
    for (const { p, src } of all) { const n = count(src, /voice\.say\(/g); if (n) found[p] = n; }
    expect(found).toEqual(Object.fromEntries(Object.entries(VOICE_CALLS).map(([k, v]) => [k, v.n])));
  });

  it("nothing else uses the browser's speech", () => {
    const users = all.filter(({ src }) => /speechSynthesis\.speak\(/.test(src)).map(({ p }) => p);
    expect(users.filter(p => !SPEECH.has(p))).toEqual([]);
  });

  it("the parts that coach during a set propose their lines", () => {
    const runner = all.find(f => f.p === "components/session/SessionRunner.tsx")!.src;
    const brain = all.find(f => f.p === "lib/coaching/useCoachingBrain.ts")!.src;
    expect(count(runner, /sayInSet\(/g)).toBeGreaterThanOrEqual(14);
    expect(count(brain, /sayInSet\(/g)).toBeGreaterThanOrEqual(5);
  });
});
